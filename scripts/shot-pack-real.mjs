/** 真机拍两张：整合包分栏（只有类型标签）与模组卡里按版本分组的文件清单。 */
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
const shot = async (name) => {
  const res = await send("Page.captureScreenshot", { format: "png" });
  await writeFile(`${out}\\${name}.png`, Buffer.from(res.result.data, "base64"));
  console.log(`${out}\\${name}.png`);
};

await send("Runtime.enable");
await send("Page.enable");

await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click()`);
await sleep(700);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="modpack"]')?.click()`);
await sleep(6000);
await shot("r1-pack");

await ev(`document.querySelector('[data-act="res-tag"][data-tag="technology"]')?.click()`);
await sleep(6000);
await shot("r2-pack-tech");

await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click()`);
await sleep(4000);
await ev(`document.querySelector('.rcard[data-act="open-res"]')?.click()`);
await sleep(7000);
console.log("分组行数:", await ev(`document.querySelectorAll('.res-sheet .res-vers .vrow').length`));
await shot("r3-mod-versions");

await ev(`document.querySelector('[data-act="close-res"]')?.click()`);
ws.close();
