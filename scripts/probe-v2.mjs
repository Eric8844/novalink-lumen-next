// 验证这一轮的三件事：版本筛选是全量（不是写死的六条）、内核插件块在、
// 背景层真的在界面后面（z-index 关系），顺手截一张。
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const PORT = process.env.CDP_PORT ?? "9335";
const OUT = `${process.env.TEMP}\\nl-v2`;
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
await sleep(600);

const layers = await evaluate(`(() => {
  const bg = getComputedStyle(document.querySelector(".bg") ?? document.body);
  const shell = getComputedStyle(document.querySelector(".shell") ?? document.body);
  return { bg: bg.zIndex + "/" + bg.position, shell: shell.zIndex + "/" + shell.position };
})()`);

// 下载页：游戏版本分栏的筛选下拉
await evaluate(`document.querySelector('[data-act="nav"][data-view="install"]').click()`);
await sleep(700);
await evaluate(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]').click()`);
await sleep(1600);
const versions = await evaluate(`(() => {
  const sel = document.querySelector('[data-act="res-game"]');
  return { options: sel ? sel.options.length : 0, groups: sel ? sel.querySelectorAll("optgroup").length : 0,
    first: sel ? [...sel.options].slice(0, 3).map((o) => o.textContent) : [] };
})()`);

// 插件 → 已装：内核插件块
await evaluate(`document.querySelector('[data-act="nav"][data-view="plugins"]').click()`);
await sleep(600);
await evaluate(`document.querySelector('[data-act="plugin-tab"][data-tab="manage"]').click()`);
await sleep(600);
const kernel = await evaluate(`(() => {
  const block = document.querySelector('[data-block="kernel"]');
  return { has: !!block, text: block ? block.querySelector(".set-card-t span")?.textContent ?? "" : "",
    rows: block ? block.querySelectorAll(".krow").length : 0 };
})()`);

const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
writeFileSync(`${OUT}\\v1-kernel.png`, Buffer.from(shot.result.data, "base64"));

console.log(JSON.stringify({ layers, versions, kernel }, null, 2));
ws.close();
