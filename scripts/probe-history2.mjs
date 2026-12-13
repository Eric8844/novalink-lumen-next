import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const exe = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const port = 9356;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-hist2-"));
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
  run(`(async () => { try { return JSON.stringify(await window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})); } catch (e) { return "ERR " + String(e); } })()`);

await sleep(2200);
const before = await invoke("lumen_history", {});
const beforeTotal = JSON.parse(before).total;
console.log("before total", beforeTotal);

void invoke("lumen_install", { id: "1.20.1", loader: null, loader_version: null, fabric_api: null, wanted_name: null }).then((r) => console.log("install ->", r.slice(0, 120)));
await sleep(4000);
console.log("running tasks", await invoke("task_list", {}));
console.log("cancel", await run(`(async () => { const list = await window.__TAURI_INTERNALS__.invoke('task_list'); for (const t of list) { await window.__TAURI_INTERNALS__.invoke('task_cancel', { id: t.id }); } return list.length; })()`));
await sleep(3500);

const after = JSON.parse(await invoke("lumen_history", {}));
console.log("after total", after.total, "top", JSON.stringify(after.items[0]));
const mine = after.items.filter((i) => i.title.includes("1.20.1") || i.kind === "install").slice(0, 3);
console.log("new", JSON.stringify(mine));

await run(`document.querySelector('.rail .nav[data-view="progress"]')?.click()`);
await sleep(1500);
console.log("ui " + (await run(`JSON.stringify([...document.querySelectorAll('.hist-row:not(.is-skel)')].map(e => e.innerText.replace(/\\s+/g, " ").trim()).slice(0, 3))`)));

ws.close();
app.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
