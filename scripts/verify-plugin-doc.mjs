// 真机验收：插件商店卡片 → 说明页（Markdown 渲染、回商店）
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const EXE = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const PORT = 9345;
const shot = path.join(os.tmpdir(), "nl-shots-027");
fs.mkdirSync(shot, { recursive: true });

const app = spawn(EXE, [], {
  detached: false,
  stdio: "ignore",
  cwd: process.cwd(),
  // WebView2 只认这个环境变量，命令行参数不会被转给内核
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
});
process.on("exit", () => { try { app.kill(); } catch {} });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findTarget() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find(
        (t) => t.type === "page" && (t.url.includes("tauri.localhost") || t.url.includes("127.0.0.1:5174")),
      );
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
async function waitFor(expr, label, timeout = 45000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expr)) return true;
    await sleep(300);
  }
  throw new Error(`等不到：${label}`);
}

await waitFor("!!document.querySelector('[data-act=\"nav\"]')", "界面加载", 60000);
await evaluate(`(() => { const el = document.querySelector('[data-act="nav"][data-view="plugins"]'); if (el) el.click(); return true; })()`);
await waitFor("!!document.querySelector('[data-act=\"plugin-doc\"]')", "商店卡片");
console.log("商店卡片数：", await evaluate("document.querySelectorAll('[data-act=\"plugin-doc\"]').length"));

await evaluate(`(() => { document.querySelector('[data-act="plugin-doc"]').click(); return true; })()`);
await waitFor("!!document.querySelector('.plug-doc-body') || !!document.querySelector('.plug-doc-skel')", "说明页");
await waitFor("!!document.querySelector('.plug-doc-body')", "说明正文", 60000);
const head = await evaluate("(document.querySelector('.plug-doc-body')?.innerText ?? '').slice(0, 120)");
console.log("正文开头：", head.replace(/\s+/g, " "));
console.log("有标题：", await evaluate("document.querySelectorAll('.plug-doc-body h1,.plug-doc-body h2,.plug-doc-body h3').length"));
console.log("有列表：", await evaluate("document.querySelectorAll('.plug-doc-body li').length"));
console.log("仓库名：", await evaluate("document.querySelector('.plug-doc-repo')?.textContent ?? ''"));

await evaluate(`(() => { const el = document.querySelector('[data-act="plugin-doc-back"]'); if (el) el.click(); return true; })()`);
await waitFor("!document.querySelector('.plug-doc-body') && !!document.querySelector('[data-act=\"plugin-doc\"]')", "回到列表");
console.log("回到列表：ok");

const png = await new Promise((resolve, reject) => {
  const id = ++seq;
  const timer = setTimeout(() => reject(new Error("截图超时")), 20000);
  waiting.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject });
  ws.send(JSON.stringify({ id: 90, method: "Page.enable" }));
  ws.send(JSON.stringify({ id, method: "Page.captureScreenshot", params: { format: "png" } }));
});
fs.writeFileSync(path.join(shot, "store-list.png"), Buffer.from(png, "base64"));
console.log("截图：", path.join(shot, "store-list.png"));
console.log("✓ 商店说明页验收通过");
ws.close();
try { app.kill(); } catch {}
process.exit(0);
