import { spawn } from "node:child_process";
import path from "node:path";

const APP = "http://127.0.0.1:5174/";
const PORT = 9363;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const child = spawn(
  EDGE,
  ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(process.env.TEMP, "nl-probe-025")}`, "--disable-gpu", "--window-size=1180,820", APP],
  { stdio: "ignore" },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page = null;
for (let i = 0; i < 80; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page" && t.url.startsWith(APP));
    if (page) break;
  } catch {}
  await sleep(250);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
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
const ev = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  return r.result?.result?.value;
};
await send("Runtime.enable");
await sleep(1500);
await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click(); true`);
await sleep(800);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click(); true`);
await sleep(1500);
console.log(
  JSON.stringify(
    await ev(`(() => {
      const card = document.querySelector('.rcards .rcard');
      const p = card?.querySelector('.rcard-desc');
      const cs = p ? getComputedStyle(p) : null;
      return {
        cards: document.querySelectorAll('.rcards .rcard').length,
        descs: document.querySelectorAll('.rcard-desc').length,
        text: p?.textContent,
        h: p?.getBoundingClientRect().height,
        color: cs?.color,
        font: cs?.fontSize,
        display: cs?.display,
        opacity: cs?.opacity,
        cardH: card?.getBoundingClientRect().height,
      };
    })()`),
    null,
    2,
  ),
);
ws.close();
child.kill();
