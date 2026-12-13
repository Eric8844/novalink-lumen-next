/** 深色模式下的下拉 / 分栏 / 输入框：直接切 data-theme 截图 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const APP = "http://127.0.0.1:5174/";
const PORT = 9364;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const OUT = path.join(process.env.TEMP, "nl-shots-025");
mkdirSync(OUT, { recursive: true });
const child = spawn(
  EDGE,
  ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(process.env.TEMP, "nl-dark-025")}`, "--disable-gpu", "--window-size=1180,820", APP],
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
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(r.result.data, "base64"));
  console.log("shot:", path.join(OUT, `${name}.png`));
};
await send("Runtime.enable");
await send("Page.enable");
await sleep(1200);
await ev(`document.documentElement.dataset.theme = "dark"; true`);
await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click(); true`);
await sleep(900);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click(); true`);
await sleep(1500);
await shot("d1-download-dark");
await ev(`document.querySelector('[data-act="res-game"]')?.closest('.dd')?.querySelector('.dd-btn')?.click(); true`);
await sleep(420);
await shot("d2-dropdown-dark");
console.log(
  "深色:",
  JSON.stringify(
    await ev(`(() => {
      const pop = document.querySelector('.dd-pop');
      const tabs = document.querySelector('.mtabs');
      const ind = tabs?.querySelector('.tabs-ind');
      return {
        popBg: pop ? getComputedStyle(pop).backgroundColor : null,
        popShadow: pop ? getComputedStyle(pop).boxShadow.slice(0, 40) : null,
        tabsBg: tabs ? getComputedStyle(tabs).backgroundColor : null,
        indBg: ind ? getComputedStyle(ind).backgroundColor : null,
        optColor: document.querySelector('.dd-opt') ? getComputedStyle(document.querySelector('.dd-opt')).color : null,
      };
    })()`),
  ),
);
await ev(`document.querySelector('[data-act="nav"][data-view="settings"]')?.click(); true`);
await sleep(800);
await shot("d3-settings-dark");
ws.close();
child.kill();
