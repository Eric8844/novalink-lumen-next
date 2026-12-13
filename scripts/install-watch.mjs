/**
 * 装一个版本，盯着底部进度条看：阶段、速度、百分比是否真的在动。
 * 用法：node scripts/install-watch.mjs <版本 id> [秒数]
 */
import { writeFile } from "node:fs/promises";

const [id = "26.3", seconds = "20"] = process.argv.slice(2);
const targets = await (await fetch("http://127.0.0.1:9334/json/list")).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const i = ++nextId;
    pending.set(i, resolve);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const evaluate = async (expression) =>
  (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await new Promise((r) => ws.addEventListener("open", r));
await send("Page.enable");

// 打开这个版本的详情，直接点开始安装
await evaluate(`(async () => {
  document.querySelector('[data-act="nav"][data-view="install"]')?.click();
  await new Promise(r => setTimeout(r, 400));
  const q = document.querySelector('#q');
  if (q) { q.value = ${JSON.stringify(id)}; q.dispatchEvent(new Event('input', { bubbles: true })); }
  await new Promise(r => setTimeout(r, 400));
  document.querySelector('#list-region [data-act="open-sheet"]')?.click();
  return true;
})()`);

for (let i = 0; i < 12; i++) {
  const ready = await evaluate(`!!document.querySelector('.loader')`);
  if (ready) break;
  await sleep(700);
}
await evaluate(`document.querySelector('[data-act="confirm-install"]')?.click()`);
await evaluate(`document.querySelector('.toast')?.remove()`);

const frames = [];
for (let i = 0; i < Number(seconds); i++) {
  const row = await evaluate(`(() => {
    const r = document.querySelector('.dock-row');
    if (!r) return null;
    return {
      label: r.querySelector('[data-slot="label"]')?.textContent.trim(),
      phase: r.querySelector('[data-slot="phase"]')?.textContent.trim(),
      speed: r.querySelector('[data-slot="speed"]')?.textContent.trim(),
      pct: r.querySelector('[data-slot="pct"]')?.textContent.trim(),
      bar: r.querySelector('[data-slot="bar"] span')?.style.width,
    };
  })()`);
  frames.push(row);
  if (i === 3) {
    const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
    await writeFile(`../_shots/install-${i}s.png`, Buffer.from(shot.result.data, "base64"));
  }
  if (row?.pct === "100%" || (await evaluate(`!!document.querySelector('.toast')`))) break;
  await sleep(600);
}

for (const [i, f] of frames.entries()) console.log(`${i}s`, f ? `${f.label} | ${f.phase} | ${f.speed} | ${f.pct} | ${f.bar}` : "（没有进度条）");
console.log("toast:", await evaluate(`document.querySelector('.toast')?.textContent.trim() ?? '-'`));
ws.close();