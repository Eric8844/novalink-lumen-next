/**
 * 0.2.5 的三处视觉改造验收：下载页胶囊分栏 + 自定义下拉 + 小输入框。
 * 用法：node scripts/shot-ui-025.mjs（需要 pnpm dev 跑着 5174）
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const APP = "http://127.0.0.1:5174/";
const PORT = 9362;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const OUT = path.join(process.env.TEMP, "nl-shots-025");
mkdirSync(OUT, { recursive: true });

const child = spawn(
  EDGE,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${path.join(process.env.TEMP, "nl-ui-025")}`,
    "--disable-gpu",
    "--no-first-run",
    "--window-size=1180,820",
    APP,
  ],
  { stdio: "ignore" },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page = null;
for (let i = 0; i < 80; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page" && t.url.startsWith(APP));
    if (page) break;
  } catch {
    /* 还没起来 */
  }
  await sleep(250);
}
if (!page) {
  child.kill();
  throw new Error("没连上浏览器");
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
  if (r.result?.exceptionDetails) console.log("eval 报错:", r.result.exceptionDetails.text, expression.slice(0, 90));
  return r.result?.result?.value;
};
const shot = async (name, clip) => {
  const r = await send("Page.captureScreenshot", { format: "png", clip: clip ? { ...clip, scale: 2 } : undefined });
  const file = path.join(OUT, `${name}.png`);
  writeFileSync(file, Buffer.from(r.result.data, "base64"));
  console.log("shot:", file);
};

await send("Runtime.enable");
await send("Page.enable");
await sleep(1200);

// —— 一、下载页：分栏 + 下拉 ——
await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click(); true`);
await sleep(700);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click(); true`);
for (let i = 0; i < 40; i++) {
  if (await ev(`Boolean(document.querySelector('[data-act="res-game"]'))`)) break;
  await sleep(250);
}
await sleep(900);

console.log(
  "下载页:",
  JSON.stringify(
    await ev(`(() => {
      const tabs = document.querySelector('.mtabs');
      const dd = document.querySelector('[data-act="res-game"]')?.closest('.dd');
      const cs = tabs ? getComputedStyle(tabs) : null;
      return {
        tabsRadius: cs?.borderRadius,
        tabsBg: cs?.backgroundColor,
        ind: Boolean(tabs?.querySelector('.tabs-ind')),
        indTf: tabs?.querySelector('.tabs-ind')?.style.transform,
        ddBtnH: dd ? getComputedStyle(dd.querySelector('.dd-btn')).height : null,
        ddBtnRadius: dd ? getComputedStyle(dd.querySelector('.dd-btn')).borderRadius : null,
        recSec: document.querySelectorAll('.rcards-sec').length,
        cards: document.querySelectorAll('.rcards .rcard').length,
      };
    })()`),
  ),
);
await shot("1-download-page");
const cardBox = await ev(`(() => { const b = document.querySelector(".rcards .rcard").getBoundingClientRect(); return { x: b.x - 4, y: b.y - 4, width: b.width + 8, height: b.height + 8 }; })()`);
if (cardBox) await shot("1b-card-zoom", cardBox);

await ev(`document.querySelector('[data-act="res-game"]')?.closest('.dd')?.querySelector('.dd-btn')?.click(); true`);
await sleep(420);
await shot("2-dropdown-open");
console.log("浮层:", JSON.stringify(await ev(`(() => {
  const pop = document.querySelector('[data-act="res-game"]')?.closest('.dd')?.querySelector('.dd-pop');
  if (!pop) return null;
  const cs = getComputedStyle(pop);
  return { opacity: cs.opacity, transform: cs.transform, radius: cs.borderRadius, opts: pop.querySelectorAll('.dd-opt').length, grps: pop.querySelectorAll('.dd-grp').length };
})()`)));

// 选一项，看按钮文案有没有跟着换
await ev(`(() => { const o = document.querySelector('[data-act="res-game"]')?.closest('.dd')?.querySelectorAll('.dd-opt')[3]; o?.click(); return o?.textContent; })()`);
await sleep(700);
console.log("选完:", JSON.stringify(await ev(`(() => {
  const dd = document.querySelector('[data-act="res-game"]')?.closest('.dd');
  return { label: dd?.querySelector('.dd-label')?.textContent, value: dd?.querySelector('select')?.value, open: dd?.classList.contains('is-open') };
})()`)));
await shot("3-dropdown-picked");

// —— 二、设置：分栏 + 小输入框 ——
await ev(`document.querySelector('[data-act="nav"][data-view="settings"]')?.click(); true`);
await sleep(600);
await ev(`document.querySelector('[data-act="set-tab"][data-tab="general"]')?.click(); true`);
await sleep(600);
const memBox = await ev(`(() => {
  const row = document.querySelector('[data-act="memory-mb"]')?.closest('.set-row') ?? document.querySelector('[data-act="memory-mb"]')?.parentElement;
  const box = row?.getBoundingClientRect();
  return box ? { x: Math.max(0, box.x - 330), y: box.y - 10, width: 900, height: box.height + 20 } : null;
})()`);
console.log("内存行:", JSON.stringify(await ev(`(() => {
  const tabs = document.querySelector('.set-tabs');
  const cs = tabs ? getComputedStyle(tabs) : null;
  const input = document.querySelector('[data-act="memory-mb"]');
  return {
    setTabsRadius: cs?.borderRadius,
    ind: Boolean(tabs?.querySelector('.tabs-ind')),
    num: Boolean(input),
    numCls: input?.className,
    numRadius: input ? getComputedStyle(input).borderRadius : null,
    numBg: input ? getComputedStyle(input).backgroundColor : null,
    units: document.querySelectorAll('.set-unit').length,
  };
})()`)));
if (memBox) await shot("4-settings-memory", memBox);
await shot("5-settings-page");

// —— 三、插件页三栏 ——
await ev(`document.querySelector('[data-act="nav"][data-view="plugins"]')?.click(); true`);
await sleep(900);
await shot("6-plugins-tabs");
console.log("插件页:", JSON.stringify(await ev(`(() => {
  const tabs = document.querySelector('.plug-tabs');
  const cs = tabs ? getComputedStyle(tabs) : null;
  return { radius: cs?.borderRadius, ind: Boolean(tabs?.querySelector('.tabs-ind')), items: tabs?.querySelectorAll('.set-tab').length };
})()`)));

console.log(OUT);
ws.close();
child.kill();
