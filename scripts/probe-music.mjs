import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const exe = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const port = 9358;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-music-"));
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
if (!p) {
  console.log("no page");
  process.exit(1);
}
const ws = new WebSocket(p.webSocketDebuggerUrl);
await new Promise((ok) => ws.addEventListener("open", ok));
let seq = 500;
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

await sleep(2200);
console.log("before", await run(`JSON.stringify((() => { const a = document.querySelector('audio'); return { has: !!a, paused: a ? a.paused : null, src: a ? a.src : null }; })())`));
await run(`document.querySelector('#rail-bottom [data-act="music-toggle"]')?.click()`);
await sleep(1800);
console.log("after", await run(`JSON.stringify((() => {
  const a = document.querySelector('audio');
  return {
    paused: a ? a.paused : null,
    time: a ? Math.round(a.currentTime * 10) / 10 : null,
    err: a ? a.error && a.error.code : null,
    src: a ? a.src.slice(0, 60) : null,
    btn: document.querySelector('#rail-bottom [data-act]')?.getAttribute('data-act'),
    label: document.querySelector('#rail-bottom')?.innerText.replace(/\\s+/g, " ").trim(),
  };
})())`));
ws.close();
app.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
