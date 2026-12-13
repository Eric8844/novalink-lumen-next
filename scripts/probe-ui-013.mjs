import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const exe = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const port = 9353;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-ui-"));
const logFile = path.join(os.tmpdir(), "nl-report.log");
const app = spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run"], {
  stdio: "ignore",
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --user-data-dir=${profile}` },
});
fs.writeFileSync(logFile, "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (msg) => {
  console.log(msg);
  fs.appendFileSync(logFile, msg + "\n");
};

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
  say("no page");
  process.exit(1);
}
const ws = new WebSocket(p.webSocketDebuggerUrl);
await new Promise((ok) => ws.addEventListener("open", ok));

let seq = 900;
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
const click = async (sel) => {
  await run(`document.querySelector(${JSON.stringify(sel)})?.click()`);
  await sleep(500);
};

await sleep(2200);
say("1 " + (await run(`JSON.stringify({
  footbar: !!document.querySelector('.footbar'),
  railBottom: document.querySelector('#rail-bottom')?.textContent?.trim() ?? null,
  musicBtn: document.querySelector('#rail-bottom [data-act]')?.getAttribute('data-act') ?? null,
  nav: [...document.querySelectorAll('.rail .nav')].map(b => b.textContent.trim()),
  convertSrc: typeof window.__TAURI_INTERNALS__?.convertFileSrc,
})`)));

await click('.rail .nav[data-view="home"]');
say("2 " + (await run(`JSON.stringify({
  greet: document.querySelector('.home-greet')?.textContent?.trim() ?? null,
  poem: document.querySelector('.home-poem')?.textContent?.trim() ?? null,
  oldTitle: document.body.textContent.includes('\u4eca\u5929\u60f3\u73a9\u54ea\u4e00\u7248'),
})`)));

await click('.rail .nav[data-view="changelog"]');
await sleep(400);
say("3 " + (await run(`JSON.stringify({
  view: document.querySelector('.head-title')?.textContent?.trim(),
  rows: document.querySelectorAll('.cl-row').length,
  versions: [...document.querySelectorAll('.cl-ver')].map(e => e.textContent.trim()),
})`)));

await click('.rail .nav[data-view="settings"]');
await sleep(400);
say("4 " + (await run(`JSON.stringify({
  view: document.querySelector('.head-title')?.textContent?.trim(),
  sections: [...document.querySelectorAll('.set-nav .set-tab')].map(b => b.textContent.trim()),
})`)));

await click('.rail .nav[data-view="progress"]');
await sleep(600);
say("5 " + (await run(`JSON.stringify({
  rows: document.querySelectorAll('.hist-row:not(.is-skel)').length,
  emptyNote: document.querySelector('.hist-empty')?.textContent?.trim() ?? null,
  tasks: [...document.querySelectorAll('.task-row .task-title')].map(e => e.textContent.trim()),
})`)));

say("6 " + (await run(`(async () => { try { const r = await window.__TAURI_INTERNALS__.invoke('lumen_history'); return JSON.stringify({ total: r.total, first: r.items && r.items[0] ? r.items[0].title : null }); } catch (e) { return 'ERR ' + String(e); } })()`)));

ws.close();
app.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
