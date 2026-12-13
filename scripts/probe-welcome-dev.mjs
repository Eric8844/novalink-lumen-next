// 用 dev 页面量欢迎层：它相对谁居中
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const PROFILE = path.join(os.tmpdir(), `nl-geo-${process.pid}`);
const PORT = 9361;
const edge = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => fs.existsSync(p));
const shot = path.join(os.tmpdir(), "nl-wn2");
fs.mkdirSync(shot, { recursive: true });

const app = spawn(edge, [
  "--headless=new",
  "--disable-gpu",
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  "--window-size=1180,780",
  "http://127.0.0.1:5174/?welcome=update",
], { stdio: "ignore" });
process.on("exit", () => { try { app.kill(); } catch {} });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function list() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const t = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = t.find((x) => x.type === "page" && x.url.includes("5174"));
      if (page) return page;
    } catch {}
    await sleep(400);
  }
  throw new Error("没等到页面");
}

const target = await list();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (e) => {
  const msg = JSON.parse(e.data);
  const slot = waiting.get(msg.id);
  if (!slot) return;
  waiting.delete(msg.id);
  slot.resolve(msg.result?.result?.value ?? msg.result?.data);
});
const call = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++seq;
    waiting.set(id, { resolve });
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = (expression) => call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });

await sleep(2500);
const info = await evaluate(`(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  const layer = document.querySelector('.welcome-layer');
  const card = document.querySelector('.wn-card');
  const chain = [];
  let el = layer;
  while (el && el !== document.documentElement) {
    const cs = getComputedStyle(el);
    chain.push({ tag: el.tagName + '.' + (el.className || ''), rect: r(el), pos: cs.position, display: cs.display, transform: cs.transform });
    el = el.parentElement;
  }
  return { viewport: { w: innerWidth, h: innerHeight }, layerOpen: layer?.classList.contains('is-on'), layer: layer ? r(layer) : null, card: card ? r(card) : null, chain };
})()`);
console.log(JSON.stringify(info, null, 1));

const data = await call("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(path.join(shot, "welcome-dev.png"), Buffer.from(data, "base64"));
console.log("截图：", path.join(shot, "welcome-dev.png"));
ws.close();
try { app.kill(); } catch {}
process.exit(0);
