/**
 * 查一下「导入整合包后版本列表里有没有它」：打印列表全文、行数与可能的提示。
 * 前提：pnpm dev 在 5174 跑着。
 */
import { spawn } from "node:child_process";

const APP = "http://127.0.0.1:5174/";
const PORT = 9435;
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const child = spawn(edge, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${process.env.TEMP}\\nl-probe-pack`, "--disable-gpu", "--no-first-run", "--window-size=1180,820", APP], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page = null;
for (let i = 0; i < 40 && !page; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page" && t.url.startsWith("http://127.0.0.1:5174/"));
  } catch {}
  if (!page) await sleep(250);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.readyState === WebSocket.OPEN ? r() : ws.addEventListener("open", r, { once: true })));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send("Runtime.enable");
await sleep(1800);
await ev(`document.querySelector('[data-act="nav"][data-view="versions"]').click()`);
await sleep(900);
console.log("在版本页:", await ev(`document.querySelector(".head-title h1")?.textContent ?? ""`), "| vlist:", await ev(`document.querySelectorAll('[data-vlist="versions"]').length`), "| 行:", await ev(`document.querySelectorAll('[data-vlist="versions"] [data-vbody] > .row').length`));
await ev(`document.querySelector('[data-act="import-pack"]').click()`);
for (const ms of [800, 1600, 2600, 4000]) {
  await sleep(ms === 800 ? 800 : ms - (ms === 1600 ? 800 : ms === 2600 ? 1600 : 2600));
  console.log(`t≈${ms}ms 行数:`, await ev(`document.querySelectorAll('[data-vlist="versions"] [data-vbody] > .row').length`), "｜含更好的冒险:", await ev(`document.querySelector('[data-vlist="versions"]')?.textContent.includes("更好的冒险")`), "｜提示:", await ev(`document.querySelector('.toast')?.textContent?.trim() ?? ''`));
}
console.log("列表全文:", (await ev(`document.querySelector('[data-vlist="versions"]')?.textContent ?? ''`)).slice(0, 300));
ws.close();
child.kill();
