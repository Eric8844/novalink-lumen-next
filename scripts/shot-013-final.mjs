import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const exe = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const port = 9361;
const outDir = path.join(os.tmpdir(), "nl-shot-013-final");
fs.mkdirSync(outDir, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-shot-"));
const app = spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run"], {
  stdio: "ignore",
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --user-data-dir=${profile}` },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function page() {
  for (let i = 0; i < 120; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const p = list.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
      if (p) return p;
    } catch {}
    await sleep(250);
  }
  return null;
}
const p = await page();
const ws = new WebSocket(p.webSocketDebuggerUrl);
await new Promise((ok) => ws.addEventListener("open", ok));
let seq = 100;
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
const run = (expression) => send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }).then((r) => r?.result?.value);

await sleep(2600);
const shots = [
  ["home", `document.querySelector('.rail .nav[data-view="home"]')?.click()`],
  ["progress", `document.querySelector('.rail .nav[data-view="progress"]')?.click()`],
];
for (const [name, code] of shots) {
  await run(code);
  await sleep(1200);
  const shot = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(outDir, name + ".png"), Buffer.from(shot.data, "base64"));
  console.log(name, "saved");
}
ws.close();
app.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
