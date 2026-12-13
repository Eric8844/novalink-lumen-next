import { spawn } from "node:child_process";
import path from "node:path";

const EXE = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const PORT = 9363;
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
  slot.resolve(msg.result?.result?.value);
});
const evaluate = (expression) =>
  new Promise((resolve) => {
    const id = ++seq;
    waiting.set(id, { resolve });
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } }));
  });

for (let i = 0; i < 80; i += 1) {
  if (await evaluate("!!document.querySelector('[data-act=\"nav\"]')")) break;
  await sleep(300);
}
await evaluate(`(() => { const a = document.createElement('a'); a.href = '/?welcome=update'; document.body.appendChild(a); a.click(); return true; })()`);
await sleep(1500);

const info = await evaluate(`(() => {
  const layer = document.querySelector('.welcome-layer');
  const inner = layer.querySelector('.welcome');
  const card = layer.querySelector('.wn-card');
  const cs = (el) => { const s = getComputedStyle(el); const b = el.getBoundingClientRect(); return {
    rect: { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) },
    display: s.display, justifyContent: s.justifyContent, alignItems: s.alignItems, flexDirection: s.flexDirection,
    padding: s.padding, margin: s.margin, width: s.width, maxWidth: s.maxWidth, gridTemplateColumns: s.gridTemplateColumns,
    boxSizing: s.boxSizing, position: s.position, inset: s.inset,
  }; };
  return { layer: cs(layer), inner: inner ? cs(inner) : null, card: cs(card) };
})()`);
console.log(JSON.stringify(info, null, 1));
ws.close();
try { app.kill(); } catch {}
process.exit(0);
