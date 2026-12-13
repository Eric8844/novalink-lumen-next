// 0.2.7 验收：商店卡片版本、说明页截图、设置里插件那一栏
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const EXE = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const PORT = 9346;
const shot = path.join(os.tmpdir(), "nl-shots-028");
fs.mkdirSync(shot, { recursive: true });

const app = spawn(EXE, [], {
  detached: false,
  stdio: "ignore",
  cwd: process.cwd(),
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
});
process.on("exit", () => { try { app.kill(); } catch {} });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findTarget() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === "page" && (t.url.includes("tauri.localhost") || t.url.includes("127.0.0.1:5174")));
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
  if (msg.result?.exceptionDetails) slot.reject(new Error(`页面报错：${msg.result.exceptionDetails.text}`));
  else slot.resolve(msg.result?.result?.value ?? msg.result?.data);
});
function evaluate(expr) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true, awaitPromise: true } }));
  });
}
async function shotTo(name) {
  const data = await new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method: "Page.captureScreenshot", params: { format: "png" } }));
  });
  fs.writeFileSync(path.join(shot, name), Buffer.from(data, "base64"));
  console.log("截图：", path.join(shot, name));
}
async function waitFor(expr, label, timeout = 45000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expr)) return true;
    await sleep(300);
  }
  throw new Error(`等不到：${label}`);
}

await waitFor("!!document.querySelector('[data-act=\"nav\"]')", "界面加载", 60000);
// 版本变了会先弹一次更新说明，验收时先关掉，别挡住要看的页面
await sleep(800);
await evaluate(`(() => { const b = document.querySelector('.welcome-close, [data-act="welcome-close"]'); if (b) b.click(); return true; })()`);
await sleep(400);
await evaluate(`(() => { document.querySelector('[data-act="nav"][data-view="plugins"]').click(); return true; })()`);
await waitFor("!!document.querySelector('[data-act=\"plugin-doc\"]')", "商店卡片");
console.log("卡片版本：", await evaluate("document.querySelector('.mcard-ver')?.textContent ?? ''"));
await shotTo("1-store.png");

await evaluate(`(() => { document.querySelector('[data-act="plugin-doc"]').click(); return true; })()`);
await waitFor("!!document.querySelector('.plug-doc-body')", "说明正文", 60000);
await sleep(600);
await shotTo("2-doc.png");
await evaluate(`(() => { document.querySelector('[data-act="plugin-doc-back"]').click(); return true; })()`);
await waitFor("!document.querySelector('.plug-doc-body')", "回商店");

await evaluate(`(() => { document.querySelector('[data-act="nav"][data-view="settings"]').click(); return true; })()`);
await waitFor("document.querySelectorAll('[data-act=\"set-tab\"]').length >= 4", "设置分区");
const tabs = await evaluate("[...document.querySelectorAll('[data-act=\"set-tab\"]')].map((b) => b.textContent.trim())");
console.log("设置分区：", JSON.stringify(tabs));
await evaluate(`(() => { const b = [...document.querySelectorAll('[data-act="set-tab"]')].find((x) => x.textContent.includes("奔跑")); if (b) b.click(); return true; })()`);
await sleep(900);
console.log("插件栏卡片：", await evaluate("document.querySelectorAll('.nl-runner-section, .plug-section').length"));
await shotTo("3-settings.png");

console.log("✓ 0.2.7 验收通过");
ws.close();
try { app.kill(); } catch {}
process.exit(0);
