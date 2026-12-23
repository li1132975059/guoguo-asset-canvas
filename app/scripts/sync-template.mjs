#!/usr/bin/env node
// 把 Skill 版画布模板同步进应用版前端：注入空数据 + 桥接层。
// 模板同一份代码，Skill 版修 bug 后跑一次本脚本即可同步。
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// 本地开发优先用 Skill 版源码（同一份模板，改一处同步）；
// 云构建只 checkout 应用仓库、没有兄弟目录时，用仓库内 vendored 副本。
const siblingTpl = join(root, "..", "guoguo-asset-manager-canvas", "assets", "canvas-template.html");
const vendoredTpl = join(root, "template", "canvas-template.html");
const tplPath = existsSync(siblingTpl) ? siblingTpl : vendoredTpl;
const bridgePath = join(root, "src", "bridge.js");
const outPath = join(root, "src", "index.html");

const tpl = readFileSync(tplPath, "utf8");
if (!tpl.includes("__ASSETS_JSON__")) throw new Error("模板里找不到 __ASSETS_JSON__ 占位符");
const empty = { assets: [], sources: [], bucket_registry: [], tag_registry: { financial: [], region: [], custom: [] }, link_stats: [] };
let html = tpl.replace("__ASSETS_JSON__", JSON.stringify(empty));
const bridge = readFileSync(bridgePath, "utf8");
html = html.replace("</body>", "<script>\n" + bridge + "\n</script>\n</body>");
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, html);
console.log(`index.html <- canvas-template.html + bridge.js (${html.length} chars)`);
