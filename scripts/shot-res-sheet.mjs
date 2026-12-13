/** 干净地拍一张模组详情的文件清单：先关掉可能开着的查看器与抽屉。 */
import { writeFile, mkdir } from "node:fs/promises";

const PORT = 9335;
const out = `${process.env.TEMP}\\nl-real-pack`;
await mkdir(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && /^(http|tauri|https)/.test(t.url));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.readyState === WebSocket.OPEN ? r() : ws.addEventListener("open", r, { once: true })));
let id = 0;
const pend = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    pend.get(m.id)(m);
    pend.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id;
    pend.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send("Runtime.enable");
await send("Page.enable");

console.log("查看器开着的:", await ev(`!!document.querySelector('.viewer')`));
await ev(`document.querySelector('[data-act="close-viewer"]')?.click(); document.querySelector('.viewer-x')?.click(); document.querySelector('[data-act="close-res"]')?.click();`);
await sleep(600);
console.log("场景状态:", await ev(`JSON.stringify({ viewer: !!document.querySelector('.viewer'), sheet: !!document.querySelector('.res-sheet'), cls: document.body.className })`));

await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click()`);
await sleep(1200);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click()`);
await sleep(4000);
console.log("卡片数:", await ev(`document.querySelectorAll('.rcard[data-act="open-res"]').length`));
await ev(`document.querySelector('.rcard[data-act="open-res"]')?.click()`);
await sleep(9000);
await shot("r3-mod-versions");

async function shot(name) {
  const res = await send("Page.captureScreenshot", { format: "png" });
  await writeFile(`${out}\\${name}.png`, Buffer.from(res.result.data, "base64"));
  console.log(`${out}\\${name}.png`);
}

await ev(`document.querySelector('[data-act="close-res"]')?.click()`);
ws.close();
