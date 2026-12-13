import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const exe = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const port = 9393;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-wide-"));
const outDir = path.join(os.tmpdir(), "nl-wide");
fs.mkdirSync(outDir, { recursive: true });

const app = spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run"], {
  stdio: "ignore",
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --user-data-dir=${profile}` },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let target = null;
for (let i = 0; i < 160; i += 1) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = list.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
    if (target) break;
  } catch {}
  await sleep(250);
}
if (!target) {
  console.log("no page");
  process.exit(1);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok) => ws.addEventListener("open", ok));
let seq = 700;
const send = (method, params = {}) =>
  new Promise((res) => {
    const id = (seq += 1);
    const on = (e) => {
      const m = JSON.parse(e.data);
      if (m.id !== id) return;
      ws.removeEventListener("message", on);
      res(m.result);
    };
    ws.addEventListener("message", on);
    ws.send(JSON.stringify({ id, method, params }));
  });
const run = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }))?.result?.value;
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  const file = path.join(outDir, name);
  fs.writeFileSync(file, Buffer.from(r.data, "base64"));
  console.log("shot", file);
};

await sleep(2800);
// 模拟 1900 宽的窗口，看内容列有没有跟着变宽
await send("Emulation.setDeviceMetricsOverride", { width: 1900, height: 1000, deviceScaleFactor: 1, mobile: false });
await sleep(600);
await run(`document.querySelector('[data-act="nav"][data-view="settings"]')?.click()`);
await sleep(900);
const layout = await run(`JSON.stringify({
  panelChildW: Math.round(document.querySelector('.panel > *')?.getBoundingClientRect().width ?? 0),
  viewport: innerWidth
})`);
console.log("layout", layout);
await shot("settings-wide.png");

// 进度页：点「清空记录」看自己的对话框
await run(`document.querySelector('[data-act="nav"][data-view="progress"]')?.click()`);
await sleep(1800);
await run(`document.querySelector('[data-act="history-clear"]')?.click()`);
await sleep(500);
const dlg = await run(`JSON.stringify({
  present: !!document.querySelector('.nask'),
  title: document.querySelector('.nask h2')?.textContent?.trim(),
  native: !!document.querySelector('dialog[open]')
})`);
console.log("dialog", dlg);
await shot("dialog.png");

// Esc 关掉，确认真的收掉了
await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await sleep(400);
console.log("after esc", await run(`JSON.stringify({ present: !!document.querySelector('.nask'), open: document.body.classList.contains('nask-open') })`));

ws.close();
app.kill();
