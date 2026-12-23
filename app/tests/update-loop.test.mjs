// 完整闭环模拟：导入→手动改分类→导出更新包→AI 按结构+新证明重新生成→手动分类保留/金额更新/新增分类/清仓消失
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert";

globalThis.window = globalThis;
globalThis.__TAURI__ = { core: { invoke: () => Promise.resolve("") }, event: { listen: () => Promise.resolve() } };
globalThis.localStorage = { length: 0, key: () => null, getItem: () => null, setItem: () => {} };
globalThis.addEventListener = () => {};
globalThis.document = { getElementById: () => null, querySelector: () => null };
eval(readFileSync(new URL("../src/bridge.js", import.meta.url), "utf8"));
const B = globalThis.__GUOGUO_BRIDGE__;

// 1) Agent 首次分类导出，用户拖入应用后手动把 000001 从债类挪到黄金类
const state = { assets: [
  { name: "示例债券基金", code: "000001", platform: "支付宝", bucket: "黄金类", tags: { financial: ["黄金"] }, market_value_cents: 100000 },
  { name: "示例货币基金", code: "000002", platform: "支付宝", bucket: "现金货币类", tags: { financial: ["货币"] }, market_value_cents: 50000 }],
  sources: [{ platform: "支付宝", file_name: "proof1.png" }], snapshot_date: "2026-12-01" };
const structure = { kind: "guoguo-asset-structure", version: 1, bucket_registry: ["黄金类", "现金货币类"],
  assignments: { "支付宝|000001": { bucket: "黄金类", financial: "黄金", region: "", custom: "", linked_to: "" },
                 "支付宝|000002": { bucket: "现金货币类", financial: "货币", region: "", custom: "", linked_to: "" } } };

// 2) 导出更新包并校验两边一致
const pkg = B.buildUpdatePackage(structure, state);
assert.equal(B.validateUpdatePackage(pkg).ok, true);
assert.equal(B.classifyImport(JSON.stringify(pkg)).kind, "update-package");

// 3) 新证明：000001 金额变 120000，000002 清仓消失，新增 000003 纳斯达克
const dir = mkdtempSync(join(tmpdir(), "guoguo-loop-"));
writeFileSync(join(dir, "pkg.json"), JSON.stringify(pkg));
writeFileSync(join(dir, "new.json"), JSON.stringify({ assets: [
  { name: "示例债券基金", code: "000001", platform: "支付宝", bucket: "债类", market_value_cents: 120000 },
  { name: "纳斯达克100指数基金", code: "000003", platform: "支付宝", market_value_cents: 30000 }] }));
const classify = new URL("../../guoguo-asset-manager-canvas/scripts/classify_assets.py", import.meta.url).pathname;
execFileSync("python3", [classify, join(dir, "new.json"), "--structure", join(dir, "pkg.json"), "--out", join(dir, "out.json")]);
const out = JSON.parse(readFileSync(join(dir, "out.json"), "utf8"));
const byCode = Object.fromEntries(out.assets.map(a => [a.code, a]));
assert.equal(byCode["000001"].bucket, "黄金类", "手动分类保留，不被默认规则改回");
assert.equal(byCode["000001"].market_value_cents, 120000, "金额以新证明为准");
assert.equal(byCode["000002"], undefined, "清仓资产消失");
assert.equal(byCode["000003"].bucket, "纳斯达克类", "新增资产按规则分类");
console.log("update-loop tests: 6 passed");
process.exit(0);
