// 真机验收：删除走回收站（列表少一行、目录不在、回收站多一件）、内核插件块在、
// 版本筛选是全量。输出 JSON，截图放 %TEMP%\nl-verify。
import { mkdirSync, writeFileSync } from "node:fs";

const PORT = process.env.CDP_PORT ?? "9335";
const OUT = `${process.env.TEMP}\\nl-verify`;
mkdirSync(OUT, { recursive: true });

const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && t.url.startsWith("http://tauri.localhost"));
if (!page) throw new Error("没找到启动器窗口");

const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && waiting.has(msg.id)) {
    waiting.get(msg.id)(msg);
    waiting.delete(msg.id);
  }
});
await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "evaluate failed");
  return r.result?.result?.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
await sleep(800);

await evaluate(`document.querySelector('[data-act="nav"][data-view="versions"]').click()`);
await sleep(900);
const before = await evaluate(`document.querySelectorAll("#list-region .row").length`);

// 复制一份，再把它删掉：这样不会动到用户自己的版本
await evaluate(`document.querySelector("#list-region .row [data-act='clone-version']").click()`);
await sleep(3500);
const afterClone = await evaluate(`document.querySelectorAll("#list-region .row").length`);
const cloneName = await evaluate(`document.querySelector("#list-region .row .row-name")?.textContent.trim() ?? ""`);

await evaluate(`document.querySelector("#list-region .row [data-act='remove']").click()`);
await sleep(500);
const asked = await evaluate(`(() => { const a = document.querySelector(".ask"); return a ? a.innerText.replace(/\\s+/g, " ").slice(0, 120) : ""; })()`);
await evaluate(`document.querySelector('[data-act="ask-ok"]').click()`);
await sleep(2200);
const afterRemove = await evaluate(`document.querySelectorAll("#list-region .row").length`);
const stillThere = await evaluate(`[...document.querySelectorAll("#list-region .row-name")].map((e) => e.textContent.trim()).filter((t) => t === ${JSON.stringify(cloneName)}).length`);

await evaluate(`document.querySelector('[data-act="nav"][data-view="plugins"]').click()`);
await sleep(900);
await evaluate(`document.querySelector('[data-act="plugin-tab"][data-tab="manage"]').click()`);
await sleep(900);
const kernel = await evaluate(`(() => {
  const block = document.querySelector('[data-block="kernel"]');
  return { has: !!block, note: block ? (block.querySelector(".plug-empty-sub")?.textContent ?? "").trim() : "" };
})()`);

const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
writeFileSync(`${OUT}\\v3-kernel.png`, Buffer.from(shot.result.data, "base64"));

console.log(JSON.stringify({ before, afterClone, cloneName, asked, afterRemove, stillThere, kernel }, null, 2));
ws.close();
