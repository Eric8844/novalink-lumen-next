/**
 * 在真机上试一次插件市场搜索：打开插件页 → 在搜索框里打词 → 看结果、看提示、截图。
 * 前提：release 版带着 --remote-debugging-port=9335 跑着。
 */
import { writeFile, mkdir } from "node:fs/promises";

const PORT = 9335;
const shots = `${process.env.TEMP}\\nl-real-search`;
await mkdir(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let page = null;
for (let i = 0; i < 30 && !page; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page" && /^(http|tauri|https)/.test(t.url));
  } catch {
    /* 还没起来 */
  }
  if (!page) await sleep(300);
}
if (!page) {
  console.error("没连上应用窗口");
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.readyState === WebSocket.OPEN ? r() : ws.addEventListener("open", r, { once: true })));
let nextId = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((r) => {
    const id = ++nextId;
    pending.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (name) => {
  const res = await send("Page.captureScreenshot", { format: "png" });
  if (!res.result?.data) return `${name}: 没截到`;
  await writeFile(`${shots}\\${name}.png`, Buffer.from(res.result.data, "base64"));
  return `${shots}\\${name}.png`;
};

await send("Runtime.enable");
await send("Page.enable");
await sleep(1200);

await ev(`document.querySelector('[data-act="nav"][data-view="plugins"]')?.click()`);
await sleep(1500);
console.log("搜索框:", await ev(`!!document.querySelector('#plug-q')`));
console.log(await shot("r1-market"));

await ev(`(() => {
  const el = document.querySelector('#plug-q');
  el.focus();
  el.value = 'backup';
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return el.value;
})()`);
await sleep(6000);
console.log("输入框:", await ev(`document.querySelector('#plug-q')?.value ?? ''`));
console.log("结果行:", await ev(`document.querySelector('.plug-result')?.textContent?.trim() ?? ''`));
console.log("卡片数:", await ev(`document.querySelectorAll('.pcard:not(.pcard-skel)').length`));
console.log("空态:", await ev(`document.querySelector('.plug-empty p')?.textContent?.trim() ?? ''`));
console.log("提示:", await ev(`document.querySelector('.plug-empty-sub')?.textContent?.trim() ?? ''`));
console.log(await shot("r2-searched"));

await ev(`document.querySelector('[data-act="plugin-search-clear"]')?.click()`);
await sleep(5000);
console.log("清空后输入框:", await ev(`document.querySelector('#plug-q')?.value ?? ''`));
console.log("清空后卡片数:", await ev(`document.querySelectorAll('.pcard:not(.pcard-skel)').length`));
console.log("清空后空态:", await ev(`document.querySelector('.plug-empty p')?.textContent?.trim() ?? ''`));
console.log(await shot("r3-cleared"));

ws.close();
