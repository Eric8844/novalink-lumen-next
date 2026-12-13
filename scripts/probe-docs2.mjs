import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9377;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-docprobe-"));
const url = "http://127.0.0.1:5174/";

const edge = spawn(EDGE, [
  "--headless=new",
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  "--no-first-run",
  "--disable-gpu",
  url,
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === "page" && t.url.includes("127.0.0.1:5174"));
      if (page) return page;
    } catch {}
    await sleep(250);
  }
  throw new Error("no page");
}

async function evalIn(ws, expression) {
  return new Promise((res) => {
    const id = Math.floor(Math.random() * 1e6);
    const onMsg = (e) => {
      const m = JSON.parse(e.data);
      if (m.id !== id) return;
      ws.removeEventListener("message", onMsg);
      res(m.result?.result?.value);
    };
    ws.addEventListener("message", onMsg);
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
}

const page = await target();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok) => ws.addEventListener("open", ok));
await sleep(1800);

console.log("before:", await evalIn(ws, `JSON.stringify({view: document.querySelector('.head-title')?.textContent, tabs: document.querySelectorAll('.plug-tabs .set-tab').length})`));

await evalIn(ws, `(() => { const b = [...document.querySelectorAll('[data-act="plugin-docs"]')][0]; if (!b) return 'no-button'; b.click(); return 'clicked'; })()`);
await sleep(900);

console.log("after:", await evalIn(ws, `JSON.stringify({
  view: document.querySelector('.head-title')?.textContent,
  tabs: [...document.querySelectorAll('.plug-tabs .set-tab')].map(b => b.textContent.trim()),
  h2: document.querySelectorAll(""doc-x"").length, tables: document.querySelectorAll("".doc table"").length, codes: document.querySelectorAll("".doc pre code"").length, hasToml: (document.querySelector("".doc"")?.textContent||"""").includes(""plugin.toml""), activeSub: [...document.querySelectorAll("".plug-tabs.is-sub .set-tab"")].filter(b=>b.classList.contains(""is-on"")).map(b=>b.textContent.trim()).join("",""),
  docLen: (document.querySelector('.doc')?.innerHTML || '').length,
  bodyLen: (document.querySelector('.plug-body, .panel-body, .pane')?.innerHTML || '').length,
})`));

console.log("errors:", await evalIn(ws, `JSON.stringify(window.__errs || [])`));
ws.close();
edge.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}


