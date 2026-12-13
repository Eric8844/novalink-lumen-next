/**
 * 临时：给账号新区块拍一张真机截图（设置 → 账号）。
 */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const PORT = 9424;
const exe = "E:\\NovaLink 软件系列\\novalink-lumen-next\\src-tauri\\target\\release\\novalink-lumen-next.exe";
const child = spawn(exe, [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
  stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page = null;
for (let i = 0; i < 60; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page" && !t.url.startsWith("devtools"));
    if (page) break;
  } catch {
    /* 等它起来 */
  }
  await sleep(300);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
const pending = new Map();
let nextId = 0;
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
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  return r.result?.result?.value;
};
await new Promise((r) => ws.addEventListener("open", r));
await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
await sleep(1800);

await evaluate(`document.querySelector('[data-act="open-login"]')?.click()`);
await sleep(900);
console.log("停在账号分区:", await evaluate(`!!document.querySelector('[data-act="set-tab"][data-tab="account"].is-on')`));
const shot = await send("Page.captureScreenshot", { format: "png" });
const out = join(process.env.TEMP, "nl-accounts.png");
writeFileSync(out, Buffer.from(shot.result.data, "base64"));
console.log("截图:", out);

child.kill();
process.exit(0);
