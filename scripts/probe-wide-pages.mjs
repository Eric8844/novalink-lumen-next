import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const exe = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const port = 9397;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-wide2-"));
const outDir = path.join(os.tmpdir(), "nl-wide2");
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
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok) => ws.addEventListener("open", ok));
let seq = 1100;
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

await sleep(3000);
await send("Emulation.setDeviceMetricsOverride", { width: 1900, height: 1000, deviceScaleFactor: 1, mobile: false });
await sleep(500);

await run(`document.querySelector('[data-act="nav"][data-view="plugins"]')?.click()`);
await sleep(1600);
await shot("plugins-wide.png");
console.log("plugins", await run(`JSON.stringify({ w: Math.round(document.querySelector('.panel > *')?.getBoundingClientRect().width ?? 0) })`));

await run(`document.querySelector('[data-act="nav"][data-view="versions"]')?.click()`);
await sleep(1400);
await run(`document.querySelector('[data-act="version-open"], .vrow')?.click()`);
await sleep(1200);
await shot("version-wide.png");

ws.close();
app.kill();
