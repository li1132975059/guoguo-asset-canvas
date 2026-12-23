// 桥接层纯逻辑单测：node tests/bridge.test.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert";

// 在假 Tauri 环境里加载 bridge.js
const calls = [];
globalThis.window = globalThis;
globalThis.__TAURI__ = {
  core: { invoke: (cmd, args) => { calls.push([cmd, args]); return Promise.resolve(cmd === "load_state" ? "" : "/tmp/x.json"); } },
  event: { listen: () => Promise.resolve() },
};
globalThis.localStorage = {
  _d: { "guoguo-canvas-v76:default": "{\"a\":1}", "guoguo-classified-cache": "{}", "other": "x" },
  get length() { return Object.keys(this._d).length; },
  key(i) { return Object.keys(this._d)[i]; },
  getItem(k) { return this._d[k] ?? null; },
  setItem(k, v) { this._d[k] = v; },
};
globalThis.sessionStorage = { getItem: () => null, setItem: () => {} };
globalThis.addEventListener = () => {};
globalThis.document = { getElementById: () => null };

eval(readFileSync(new URL("../src/bridge.js", import.meta.url), "utf8"));
const B = globalThis.__GUOGUO_BRIDGE__;
assert.ok(B, "桥接层已挂载");

// classifyImport
assert.equal(B.classifyImport('{"kind":"guoguo-asset-structure","assignments":{}}').kind, "structure");
assert.equal(B.classifyImport('{"assets":[{"name":"x"}]}').kind, "assets");
assert.equal(B.classifyImport('{"assets":[]}').kind, "invalid");
assert.equal(B.classifyImport("不是json").kind, "invalid");

// dumpStorage 只收画布键
const dump = B.dumpStorage(globalThis.localStorage);
assert.deepEqual(Object.keys(dump).sort(), ["guoguo-canvas-v76:default", "guoguo-classified-cache"]);

// mergeStorage 文件为准、浏览器独有键保留
const merged = B.mergeStorage({ a: "file", b: "file" }, { a: "browser", c: "browser" });
assert.deepEqual(merged, { a: "file", b: "file", c: "browser" });

// download 覆盖为写文件命令
globalThis.download("果果资产分类结构.json", "{}", "application/json");
assert.ok(calls.some(([c, a]) => c === "save_text_file" && a.name === "果果资产分类结构.json"), "保存走 save_text_file");

// 更新包：构建、校验、识别、导入组合
const structure = { kind: "guoguo-asset-structure", version: 1,
  assignments: { "支付宝|000001": { bucket: "黄金类", financial: "黄金", region: "", custom: "", linked_to: "" },
                 "微信理财通|name:活期宝": { bucket: "现金货币类", financial: "货币", region: "", custom: "", linked_to: "" } } };
const state = { assets: [
  { name: "示例基金", code: "000001", platform: "蚂蚁基金", bucket: "黄金类", tags: { financial: ["黄金"] }, market_value_cents: 12345 },
  { name: "活期 宝", code: "", platform: "微信", bucket: "现金货币类", tags: {}, market_value_cents: 500 }],
  sources: [{ platform: "支付宝", file_name: "a.png" }], snapshot_date: "2026-12-22" };
const pkg = B.buildUpdatePackage(structure, state, new Date("2026-12-22T00:00:00Z"));
assert.equal(pkg.kind, "guoguo-asset-update-package");
assert.equal(pkg.assets[0].identity, "支付宝|000001");
assert.equal(pkg.assets[1].identity, "微信理财通|name:活期宝");
assert.ok(pkg.instruction.includes("手动分类优先"));
assert.deepEqual(B.validateUpdatePackage(pkg), { ok: true, errors: [] });
const bad = JSON.parse(JSON.stringify(pkg)); bad.assets[0].bucket = "债类";
assert.equal(B.validateUpdatePackage(bad).ok, false);
assert.equal(B.classifyImport(JSON.stringify(pkg)).kind, "update-package");

console.log("bridge tests: 15 passed");
process.exit(0); // bridge 里有 setInterval 同步定时器
