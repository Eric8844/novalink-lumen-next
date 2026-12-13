// 在正式包里打开更新说明，量它是否居中
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const EXE = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const PORT = 9362;
const out = path.join(os.tmpdir(), "nl-wn2");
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
      const t = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = t.find((x) => x.type === "page" && x.url.includes("tauri.localhost"));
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
  slot.resolve(msg.result?.result?.value ?? msg.result?.data);
});
const call = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++seq;
    waiting.set(id, { resolve });
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = (expression) => call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });

for (let i = 0; i < 80; i += 1) {
  if (await evaluate("!!document.querySelector('[data-act=\"nav\"]')")) break;
  await sleep(300);
}
console.log("窗口尺寸：", await evaluate("[innerWidth, innerHeight, devicePixelRatio]"));
// 让欢迎层按 update 形态打开
await evaluate(`(() => {
  const link = document.createElement('a');
  link.href = '/?welcome=update';
  document.body.appendChild(link);
  link.click();
  return true;
})()`);
await sleep(1500);
const info = await evaluate(`(() => {
  const r = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  const layer = document.querySelector('.welcome-layer');
  const card = document.querySelector('.wn-card');
  return {
    viewport: { w: innerWidth, h: innerHeight },
    open: layer ? layer.classList.contains('is-on') : null,
    layer: layer ? r(layer) : null,
    card: card ? r(card) : null,
    cardCount: document.querySelectorAll('.wn-card').length,
  };
})()`);
console.log(JSON.stringify(info));

const data = await call("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(path.join(out, "welcome-release.png"), Buffer.from(data, "base64"));
console.log("截图：", path.join(out, "welcome-release.png"));
ws.close();
try { app.kill(); } catch {}
process.exit(0);
