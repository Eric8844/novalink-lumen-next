import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const exe = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const port = 9355;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-hist-"));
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

let seq = 700;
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
const invoke = (cmd, args) =>
  run(`(async () => { try { return JSON.stringify(await window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)},{ headers: { "Content-Type": "application/json" }})); } catch (e) { return "ERR " + String(e); } })()`);

await sleep(2200);
console.log("tasks0", await invoke("task_list", {}));

// 启动一次已装好的版本，产生一条 launch 历史
console.log("launch", await invoke("lumen_launch", { id: "1.8.9" }));
await sleep(12000);
console.log("tasks1", await invoke("task_list", {}));

const hist = await invoke("lumen_history", {});
console.log("history", hist.slice(0, 400));

await run(`document.querySelector('.rail .nav[data-view="progress"]')?.click()`);
await sleep(1200);
console.log("ui " + (await run(`JSON.stringify({
  rows: [...document.querySelectorAll('.hist-row:not(.is-skel)')].map(e => e.innerText.replace(/\\s+/g, " ").trim()).slice(0, 4),
  empty: document.querySelector('.hist-empty')?.textContent?.trim() ?? null,
})`)));

ws.close();
app.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
