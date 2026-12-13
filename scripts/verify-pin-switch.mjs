/**
 * 验证两处改动并留证：
 *  1) 资源详情里「推荐」那一版单独钉在版本列表最上面，分组里不再重复
 *  2) 设置 → 外观 → 背景音乐的「启动时自动播放」是胶囊开关，点一下会翻
 * 用法：node scripts/verify-pin-switch.mjs（需要 pnpm dev 跑着 5174）
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const APP = "http://127.0.0.1:5174/";
const PORT = 9361;
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const OUT = path.join(process.env.TEMP, "nl-shots-023");
mkdirSync(OUT, { recursive: true });

const child = spawn(
  EDGE,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${path.join(process.env.TEMP, "nl-pin-verify")}`,
    "--disable-gpu",
    "--no-first-run",
    "--window-size=1180,780",
    APP,
  ],
  { stdio: "ignore" },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page = null;
for (let i = 0; i < 60; i++) {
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
  return r.result?.result?.value;
};
const shotClip = async (name, box) => {
  const r = await send("Page.captureScreenshot", { format: "png", clip: { ...box, scale: 2 } });
  const file = path.join(OUT, `${name}.png`);
  writeFileSync(file, Buffer.from(r.result.data, "base64"));
  console.log("shot:", file);
};

await send("Runtime.enable");
await send("Page.enable");

// —— 一、资源详情：推荐版本钉顶 ——
await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click(); true`);
await sleep(500);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click(); true`);
for (let i = 0; i < 40; i++) {
  if (await ev(`Boolean(document.querySelector('[data-act="open-res"]'))`)) break;
  await sleep(250);
}
await ev(`document.querySelector('[data-act="open-res"]')?.click(); true`);
await sleep(2600);

const geometry = await ev(`(() => {
  const pin = document.querySelector('.res-sheet .vpin');
  const grp = document.querySelector('.res-sheet .vsrc-sec, .res-sheet .vgroup-wrap');
  const dup = document.querySelectorAll('.res-sheet .vgroup-body .vrow.is-rec').length;
  const n = document.querySelectorAll('.res-sheet .vpin .vrow').length;
  if (!pin) return { pin: false };
  return {
    pin: true,
    rows: n,
    top: Math.round(pin.getBoundingClientRect().top),
    grpTop: grp ? Math.round(grp.getBoundingClientRect().top) : null,
    dup,
    head: pin.querySelector('.vpin-head')?.textContent?.trim() ?? '',
  };
})()`);
console.log("vpin:", JSON.stringify(geometry));
await shotClip("6-vpin", { x: 620, y: 340, width: 560, height: 360 });

// —— 二、设置 → 外观：胶囊开关 ——
await ev(`document.querySelector('[data-act="close-res"]')?.click(); true`);
await sleep(400);
await ev(`document.querySelector('[data-act="nav"][data-view="settings"]')?.click(); true`);
await sleep(600);
await ev(`document.querySelector('[data-act="set-tab"][data-tab="look"]')?.click(); true`);
await sleep(700);
await ev(`document.querySelector('[data-act="music-autoplay"]')?.scrollIntoView({ block: "center" }); true`);
await sleep(300);
const sw = await ev(`(() => {
  const el = document.querySelector('[data-act="music-autoplay"]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { tag: el.tagName, cls: el.className, aria: el.getAttribute('aria-checked'), left: Math.round(r.left), top: Math.round(r.top) };
})()`);
console.log("switch:", JSON.stringify(sw));
await ev(`document.querySelector('[data-act="music-autoplay"]')?.click(); true`);
await sleep(500);
const after = await ev(`document.querySelector('[data-act="music-autoplay"]')?.getAttribute('aria-checked')`);
console.log("after click aria:", after);
await shotClip("7-music-switch", { x: 300, y: (sw?.top ?? 300) - 34, width: 860, height: 90 });

ws.close();
child.kill();
