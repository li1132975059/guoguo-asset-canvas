// 生成 e2e 测试页：假 Tauri 环境 + 真实 index.html，自动跑导入/保存/状态同步并把结果写进 DOM
import { readFileSync, writeFileSync } from "node:fs";

const assets = readFileSync(process.argv[2], "utf8"); // assets-双材料.json
let html = readFileSync(new URL("../src/index.html", import.meta.url), "utf8");

const mock = `<script>
window.__CALLS__=[];
window.__TAURI__={core:{invoke:function(cmd,args){
  window.__CALLS__.push([cmd,args]);
  if(cmd==="load_state")return Promise.resolve(window.__FILE_STATE__||"");
  if(cmd==="save_text_file")return Promise.resolve("/Users/test/Downloads/"+args.name);
  return Promise.resolve("");
}},event:{listen:function(){return Promise.resolve()}}};
</script>`;
// 桥接层在 index.html 末尾，假 Tauri 必须在它之前注入：插到 bridge 脚本前
html = html.replace("<script>\n// 果果资产画布 · 本地应用桥接层", mock + "<script>\n// 果果资产画布 · 本地应用桥接层");

const driver = `<script>
window.addEventListener("load",function(){setTimeout(function(){
  var out=[];
  try{
    out.push("bridge="+(!!window.__GUOGUO_BRIDGE__));
    out.push("emptyAssets="+(state.assets.length===0));
    // 拖入 assets.json（走桥接 importText）
    var ok=window.__GUOGUO_BRIDGE__.importText("assets.json", ${JSON.stringify(assets)});
    out.push("importAssets="+ok);
    setTimeout(function(){
      out.push("assetsAfterImport="+state.assets.length);
      out.push("totalCents="+total());
      // 保存分类结构走写文件
      document.getElementById("exportStruct").click();
      var save=window.__CALLS__.find(function(c){return c[0]==="save_text_file"});
      out.push("saveStructFile="+(save?save[1].name:"none"));
      out.push("structKind="+(save?JSON.parse(save[1].text).kind:"none"));
      // 状态同步到文件（等 1.2s 定时器）
      setTimeout(function(){
        var sync=window.__CALLS__.filter(function(c){return c[0]==="save_state"});
        out.push("stateSyncCalls="+sync.length);
        out.push("stateHasCanvasKey="+(sync.length?Object.keys(JSON.parse(sync[sync.length-1][1].text)).some(function(k){return k.indexOf("guoguo-canvas-")===0}):false));
        var d=document.createElement("div");d.id="E2E";d.textContent=out.join(" | ");
        document.body.appendChild(d);
      },1300);
    },600);
  }catch(e){
    var d=document.createElement("div");d.id="E2E";d.textContent="ERROR "+e.message+" | "+out.join(" | ");
    document.body.appendChild(d);
  }
},400)});
</script>`;
html = html.replace("</body>", driver + "</body>");
writeFileSync(new URL("./e2e.html", import.meta.url), html);
console.log("e2e.html generated");
