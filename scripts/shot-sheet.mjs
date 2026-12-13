// 拍一张「Fabric 已选中、带 Fabric API」的安装详情图（文档用）
import { writeFile } from "node:fs/promises";
const PORT = 9362;
const APP = "http://127.0.0.1:5174/";
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const { spawn } = await import("node:child_process");
const child = spawn(edge, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${process.env.TEMP}\\nl-shot2`, "--disable-gpu", "--no-first-run", "--window-size=1180,780", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page = null;
for (let i = 0; i < 40; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page");
    if (page) break;
  } catch {}
  await sleep(250);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (x) => (await send("Runtime.evaluate", { expression: x, returnByValue: true, awaitPromise: true })).result?.result?.value;
await new Promise((r) => ws.addEventListener("open", r));
await send("Runtime.enable");
await send("Page.navigate", { url: APP });
await sleep(2200);
await ev(`document.querySelector("[data-act=nav][data-view=install]").click()`);
await sleep(1200);
console.log("url:", await ev(`location.href`), "rows:", await ev(`document.querySelectorAll("#list-region .row").length`));
// 选一个 Fabric 支持的版本
await ev(`(() => { const q = document.querySelector("#q"); q.value = "1.21.4"; q.dispatchEvent(new Event("input", { bubbles: true })); })()`);
await sleep(600);
console.log("rows:", await ev(`[...document.querySelectorAll("#list-region .row")].map(r => r.textContent.replace(/\\s+/g," ").trim().slice(0, 20))`));
await ev(`document.querySelector("#list-region [data-act='open-sheet']").click()`);
await sleep(4000);
console.log("loaders:", await ev(`[...document.querySelectorAll(".loader")].map(b => b.textContent.replace(/\\s+/g," ").trim())`));
console.log("api:", await ev(`document.querySelector("#api-ver") ? [...document.querySelectorAll("#api-ver option")].length + " 个 API 版本" : "没有这一栏"`));
const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
await writeFile(`../_shots/probe-sheet.png`, Buffer.from(shot.result.data, "base64"));
ws.close(); child.kill(); process.exit(0);