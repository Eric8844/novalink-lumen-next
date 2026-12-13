import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const exe = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const port = 9359;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-audio-"));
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
let seq = 400;
const run = (expression) =>
  new Promise((res) => {
    const id = (seq += 1);
    const on = (e) => {
      const m = JSON.parse(e.data);
      if (m.id !== id) return;
      ws.removeEventListener("message", on);
      res(m.result?.result?.value);
    };
    ws.addEventListener("message", on);
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
await sleep(2000);
console.log("fetch", await run(`(async () => {
  const a = document.querySelector('audio');
  const src = a.src;
  try {
    const r = await fetch(src, { method: 'GET' });
    return JSON.stringify({ status: r.status, type: r.headers.get('content-type'), len: r.headers.get('content-length') });
  } catch (e) { return 'FETCH ERR ' + String(e); }
})()`));
console.log("canplay", await run(`(async () => {
  const src = document.querySelector('audio').src;
  const a2 = new Audio();
  a2.src = src;
  a2.muted = true;
  try { await a2.play(); } catch (e) { return 'PLAY ERR ' + e.name + ' ' + a2.error?.code; }
  return 'playing ' + a2.currentTime;
})()`));
ws.close();
app.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
