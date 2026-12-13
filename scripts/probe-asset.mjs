import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const exe = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const port = 9360;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-asset-"));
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
let seq = 300;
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

console.log(
  await run(`(async () => {
    const src = document.querySelector('audio').src;
    const raw = decodeURIComponent(new URL(src).pathname);
    const variants = [
      src,
      'http://asset.localhost/' + raw.replace(/\\\\/g, '/'),
      'http://asset.localhost' + raw.replace(/\\\\/g, '/'),
      'http://asset.localhost/' + encodeURIComponent(raw.replace(/\\\\/g, '/')),
      'https://asset.localhost/' + raw.replace(/\\\\/g, '/'),
    ];
    const out = [];
    for (const v of variants) {
      try {
        const r = await fetch(v);
        out.push(r.status + ' :: ' + v.slice(0, 90));
      } catch (e) {
        out.push('ERR :: ' + v.slice(0, 60) + ' :: ' + String(e).slice(0, 40));
      }
    }
    return out.join('\\n');
  })()`),
);

ws.close();
app.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
