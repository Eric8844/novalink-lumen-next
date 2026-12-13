// 高分辨率截一张更新说明，看看哪一块没对齐
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const EXE = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const PORT = 9356;
const out = path.join(os.tmpdir(), "nl-wn");
fs.mkdirSync(out, { recursive: true });
const app = spawn(EXE, [], {
  stdio: "ignore",
  cwd: process.cwd(),
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
});
process.on("exit", () => { try { app.kill(); } catch {} });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findTarget() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
      if (page) return page;
    } catch {}
    await sleep(500);
  }
  throw new Error("没等到窗口");
}

const target = await findTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (e) => {
  const msg = JSON.parse(e.data);
  const slot = waiting.get(msg.id);
  if (!slot) return;
  waiting.delete(msg.id);
  if (msg.result?.exceptionDetails) slot.reject(new Error(msg.result.exceptionDetails.text));
  else slot.resolve(msg.result?.result?.value ?? msg.result?.data);
});
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
const evaluate = (expression) => call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });

for (let i = 0; i < 80; i += 1) {
  if (await evaluate("!!document.querySelector('[data-act=\"nav\"]')")) break;
  await sleep(300);
}
await call("Emulation.setDeviceMetricsOverride", { width: 1180, height: 780, deviceScaleFactor: 2, mobile: false });
await sleep(600);
const open = await evaluate(`(() => { const w = document.querySelector('.welcome-layer'); return w ? w.classList.contains('is-on') : null; })()`);
console.log("说明层是否打开：", open);
if (!open) {
  await evaluate(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F9' })); return true; })()`);
  await sleep(500);
}
const data = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
const file = path.join(out, "welcome-2x.png");
fs.writeFileSync(file, Buffer.from(data, "base64"));
console.log("截图：", file);

const geo = await evaluate(`(() => {
  const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  return { card: r('.wn-card'), side: r('.wn-side'), main: r('.wn-main'), head: r('.wn-head'), list: r('.wn-list'), go: r('.wn-go') };
})()`);
console.log("几何：", JSON.stringify(geo));
ws.close();
try { app.kill(); } catch {}
process.exit(0);
