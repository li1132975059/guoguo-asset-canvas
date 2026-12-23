// 果果资产画布 · 本地应用桥接层
// 在 Tauri 窗口里把画布模板的三处浏览器行为接文件系统：
// 1) 状态自动保存：localStorage 状态同步写到应用数据目录 state.json，启动时读回
// 2) 保存分类结构/导出：直接弹系统保存对话框写文件，不走浏览器下载
// 3) 拖文件进窗口：assets.json / 分类结构 JSON 自动识别导入
// 不在 Tauri 环境（普通浏览器打开）时本文件不做任何事，模板原行为不变。
(function () {
  "use strict";
  var tauri = window.__TAURI__;
  if (!tauri || !tauri.core || !tauri.core.invoke) return;
  var invoke = tauri.core.invoke;

  // ---- 纯逻辑（可单测）----
  function classifyImport(text) {
    var d;
    try { d = JSON.parse(text); } catch (e) { return { kind: "invalid" }; }
    if (d && d.kind === "guoguo-asset-update-package" && d.structure && d.structure.kind === "guoguo-asset-structure")
      return { kind: "update-package", data: d };
    if (d && d.kind === "guoguo-asset-structure") return { kind: "structure", data: d };
    if (d && Array.isArray(d.assets) && d.assets.length) return { kind: "assets", data: d };
    return { kind: "invalid" };
  }
  function stateKeys(storage) {
    var keys = [];
    for (var i = 0; i < storage.length; i++) {
      var k = storage.key(i);
      if (k && /^guoguo-(canvas-v\d+:|classified-cache)/.test(k)) keys.push(k);
    }
    return keys;
  }
  function dumpStorage(storage) {
    var out = {};
    stateKeys(storage).forEach(function (k) { out[k] = storage.getItem(k); });
    return out;
  }
  // 文件状态与浏览器状态合并：文件为准（应用版的家），浏览器里更新的键不丢
  function mergeStorage(fileDump, browserDump) {
    var out = {};
    Object.keys(browserDump || {}).forEach(function (k) { out[k] = browserDump[k]; });
    Object.keys(fileDump || {}).forEach(function (k) { out[k] = fileDump[k]; });
    return out;
  }
  function normPlatform(v) {
    var t = String(v || "未知平台").trim();
    if (/支付宝|蚂蚁/.test(t)) return "支付宝";
    if (/微信|理财通/.test(t)) return "微信理财通";
    if (/同花顺/.test(t)) return "同花顺";
    return t || "未知平台";
  }
  function identity(a) {
    return normPlatform(a.platform) + "|" + (a.code || ("name:" + String(a.name || "").replace(/\s+/g, "")));
  }
  // 更新包：结构（手动分类/位置/标签）+ 当前资产清单，一份文件发给 Agent 即可更新。
  // previous_market_value_cents 只是上次快照，AI 更新时金额必须以新资产证明为准。
  function buildUpdatePackage(structure, state, now) {
    var assets = ((state && state.assets) || []).map(function (a) {
      return { identity: identity(a), name: a.name || "", code: a.code || "", platform: a.platform || "",
        bucket: a.bucket || "", linked_to: a.linked_to || "",
        tags: JSON.parse(JSON.stringify(a.tags || {})),
        previous_market_value_cents: a.market_value_cents || 0 };
    });
    return { kind: "guoguo-asset-update-package", version: 1,
      created_at: (now || new Date()).toISOString(),
      instruction: "这是我的果果资产更新包，里面有我手动调整好的分类结构和上次资产清单。请结合我新发的资产证明更新：手动分类优先保留，金额以新证明为准，新增资产按规则分类，同平台消失资产视为清仓删除，交付时说明保留了哪些手动分类、新增和清仓了哪些。",
      structure: structure, assets: assets,
      sources: JSON.parse(JSON.stringify((state && state.sources) || [])),
      snapshot_date: (state && state.snapshot_date) || "" };
  }
  // 两边格式一致性校验：清单每项都应在结构 assignments 里有归类记录
  function validateUpdatePackage(pkg) {
    var errors = [];
    if (!pkg || pkg.kind !== "guoguo-asset-update-package") errors.push("kind 不是 guoguo-asset-update-package");
    var st = pkg && pkg.structure;
    if (!st || st.kind !== "guoguo-asset-structure") errors.push("缺少分类结构");
    var assigns = (st && st.assignments) || {};
    ((pkg && pkg.assets) || []).forEach(function (a) {
      if (!assigns[a.identity]) errors.push("资产清单与结构不一致：" + a.identity);
      else if (assigns[a.identity].bucket !== a.bucket) errors.push("归类不一致：" + a.identity);
    });
    return { ok: errors.length === 0, errors: errors };
  }
  window.__GUOGUO_BRIDGE__ = { classifyImport: classifyImport, dumpStorage: dumpStorage, mergeStorage: mergeStorage,
    buildUpdatePackage: buildUpdatePackage, validateUpdatePackage: validateUpdatePackage, identity: identity };

  // ---- 1) 状态文件同步 ----
  var lastDump = "";
  function syncToFile() {
    try {
      var dump = dumpStorage(localStorage);
      var text = JSON.stringify(dump);
      if (text === lastDump || !Object.keys(dump).length) return;
      lastDump = text;
      invoke("save_state", { text: text }).catch(function () { lastDump = ""; });
    } catch (e) { /* 存储不可用时静默，模板自身有兜底 */ }
  }
  // 启动读回：文件状态灌进 localStorage 后刷新一次，让模板 restoreSaved 走文件状态
  invoke("load_state").then(function (text) {
    if (!text) return;
    var fileDump;
    try { fileDump = JSON.parse(text); } catch (e) { return; }
    var merged = mergeStorage(fileDump, dumpStorage(localStorage));
    var changed = false;
    Object.keys(merged).forEach(function (k) {
      if (localStorage.getItem(k) !== merged[k]) { localStorage.setItem(k, merged[k]); changed = true; }
    });
    lastDump = JSON.stringify(dumpStorage(localStorage));
    if (changed) {
      // 直接套用文件状态，不刷新页面：找资产重合最多的画布状态
      var best = null;
      Object.keys(fileDump).forEach(function (k) {
        if (!/^guoguo-canvas-v\d+:/.test(k)) return;
        try {
          var d = JSON.parse(fileDump[k]);
          if (d && d.state && Array.isArray(d.state.assets) &&
              (!best || d.state.assets.length > best.state.assets.length)) best = d;
        } catch (e) {}
      });
      if (best && typeof applySaved === "function") {
        applySaved(best);
        if (typeof layout === "function") layout(false);
        if (typeof render === "function") render();
        if (typeof toast === "function") toast("已恢复本地保存的分类状态");
      }
    }
  }).catch(function () {});
  setInterval(syncToFile, 1000);
  addEventListener("beforeunload", syncToFile);

  // ---- 2) 保存/导出直接写文件 ----
  // 模板的 download(name,text,type) 是全局函数声明，可重赋值覆盖
  window.download = function (name, text) {
    invoke("save_text_file", { name: name, text: text }).then(function (path) {
      if (path && typeof toast === "function") toast("已保存到 " + path);
    }).catch(function (e) {
      if (typeof toast === "function") toast("保存失败：" + e);
    });
  };

  // ---- 3) 拖文件导入 ----
  function feedFile(inputId, name, text) {
    var input = document.getElementById(inputId);
    if (!input) return false;
    var dt = new DataTransfer();
    dt.items.add(new File([text], name, { type: "application/json" }));
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }
  function importText(name, text) {
    var r = classifyImport(text);
    if (r.kind === "assets") return feedFile("importFile", name, text);
    if (r.kind === "structure") return feedFile("importStructFile", name, text);
    if (r.kind === "update-package") {
      var v = validateUpdatePackage(r.data);
      if (!v.ok) { if (typeof toast === "function") toast("更新包校验失败：" + v.errors[0]); return false; }
      // 先导入资产清单（金额为上次快照），再应用结构，保证手动分类最终生效
      var assetsText = JSON.stringify({ assets: r.data.assets.map(function (a) {
          return { name: a.name, code: a.code, platform: a.platform, bucket: a.bucket,
            linked_to: a.linked_to || null, tags: a.tags || {},
            market_value_cents: a.previous_market_value_cents || 0 }; }),
        sources: r.data.sources || [], snapshot_date: r.data.snapshot_date || "" });
      var ok = feedFile("importFile", name, assetsText);
      setTimeout(function () {
        feedFile("importStructFile", name, JSON.stringify(r.data.structure));
        if (typeof toast === "function") toast("更新包已导入：手动分类已恢复。下次更新把更新包和新资产证明一起发给 Agent。");
      }, 80);
      return ok;
    }
    if (typeof toast === "function") toast("导入失败：不是 assets.json、分类结构或更新包文件");
    return false;
  }
  // 多文件一起拖入：先资产数据、再结构/更新包，顺序处理避免结构被数据覆盖
  function importMany(items) {
    var order = { assets: 0, structure: 1, "update-package": 1, invalid: 2 };
    items.sort(function (a, b) { return order[classifyImport(a.text).kind] - order[classifyImport(b.text).kind]; });
    items.forEach(function (it, i) { setTimeout(function () { importText(it.name, it.text); }, i * 120); });
  }
  window.__GUOGUO_BRIDGE__.importText = importText;
  window.__GUOGUO_BRIDGE__.importMany = importMany;

  // HTML5 拖放（窗口内拖入）
  addEventListener("dragover", function (e) { e.preventDefault(); });
  addEventListener("drop", function (e) {
    e.preventDefault();
    var files = e.dataTransfer && e.dataTransfer.files;
    if (!files) return;
    var jsons = Array.prototype.filter.call(files, function (f) { return /\.json$/i.test(f.name); });
    Promise.all(jsons.map(function (f) { return f.text().then(function (t) { return { name: f.name, text: t }; }); }))
      .then(importMany);
  });
  // Tauri 原生拖放（从访达/资源管理器拖入，拿到真实路径）
  if (tauri.event && tauri.event.listen) {
    tauri.event.listen("tauri://drag-drop", function (ev) {
      var paths = (ev.payload && ev.payload.paths) || [];
      Promise.all(paths.filter(function (p) { return /\.json$/i.test(p); }).map(function (p) {
        return invoke("read_text_file", { path: p })
          .then(function (text) { return { name: p.split(/[\\/]/).pop(), text: text }; })
          .catch(function () { return null; });
      })).then(function (items) { importMany(items.filter(Boolean)); });
    });
  }

  // ---- 空状态引导 ----
  addEventListener("DOMContentLoaded", function () {
    try {
      var tools = document.querySelector(".tools");
      if (tools && !document.getElementById("exportUpdatePkg")) {
        var b = document.createElement("button");
        b.id = "exportUpdatePkg"; b.textContent = "导出更新包";
        b.title = "把分类结构和当前资产清单打包成一个文件，下次和新资产证明一起发给 Agent 更新";
        b.onclick = function () {
          if (typeof buildStructure !== "function" || typeof state === "undefined" || !state.assets.length) {
            if (typeof toast === "function") toast("还没有资产数据，先拖入 Agent 导出的 assets.json");
            return;
          }
          var pkg = buildUpdatePackage(buildStructure(), state);
          var v = validateUpdatePackage(pkg);
          if (!v.ok) { if (typeof toast === "function") toast("更新包校验失败：" + v.errors[0]); return; }
          window.download("果果资产更新包.json", JSON.stringify(pkg, null, 2), "application/json");
          if (typeof toast === "function") toast("更新包已导出：下次把这个文件和新资产证明一起发给 Agent，它会保留你的手动分类更新。");
        };
        tools.appendChild(b);
      }
    } catch (e) {}
    setTimeout(function () {
      try {
        if (typeof state !== "undefined" && (!state.assets || !state.assets.length)) {
          var tip = document.createElement("div");
          tip.style.cssText = "position:fixed;inset:0;display:flex;align-items:center;justify-content:center;z-index:50;pointer-events:none";
          tip.innerHTML = "<div style='background:#fff;border-radius:20px;padding:34px 44px;box-shadow:0 24px 70px rgba(0,0,0,.16);text-align:center;max-width:520px'>" +
            "<div style='font-size:22px;font-weight:800;color:#22263a;margin-bottom:12px'>果果资产画布</div>" +
            "<div style='font-size:15px;line-height:1.9;color:#555a70;text-align:left'>完整流程：<br>1. 把资产证明发给 Agent（如 WorkBuddy），让它用果果资产 Skill 分类并导出 <b>assets.json</b>；<br>2. 把 assets.json 拖进本应用，拖资产调整分类；<br>3. 点「导出更新包」保存一份文件；<br>4. 下次把<b>更新包 + 新资产证明</b>一起发给 Agent，它会保留你的手动分类、按新证明更新金额，再导出新的 assets.json 拖回来。</div></div>";
          document.body.appendChild(tip);
          var hide = function () { tip.remove(); };
          addEventListener("drop", hide, { once: true });
          var btn = document.getElementById("importBtn");
          if (btn) btn.addEventListener("click", hide, { once: true });
        }
      } catch (e) {}
    }, 300);
  });
})();
