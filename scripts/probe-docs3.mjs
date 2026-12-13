import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9378;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-docprobe-"));
const edge = spawn(EDGE, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu", "http://127.0.0.1:5174/"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function page() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const p = list.find((t) => t.type === "page" && t.url.includes("5174"));
      if (p) return p;
    } catch {}
    await sleep(250);
  }
  throw new Error("no page");
}

const p = await page();
const ws = new WebSocket(p.webSocketDebuggerUrl);
await new Promise((ok) => ws.addEventListener("open", ok));
const run = (expression) =>
  new Promise((res) => {
    const id = 9;
    ws.addEventListener("message", function on(e) {
      const m = JSON.parse(e.data);
      if (m.id !== id) return;
      ws.removeEventListener("message", on);
      res(m.result?.result?.value);
    });
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });

await sleep(1500);
await run(`(() => { const b = [...document.querySelectorAll('[data-act="plugin-docs"]')][0]; b && b.click(); })()`);
await sleep(900);
const spec = await run(`JSON.stringify({
  h2: document.querySelectorAll(".doc h2").length,
  tables: document.querySelectorAll(".doc table").length,
  codes: document.querySelectorAll(".doc pre code").length,
  toml: (document.querySelector(".doc")?.textContent || "").includes("plugin.toml"),
  sub: [...document.querySelectorAll(".plug-tabs.is-sub .set-tab")].filter(b => b.classList.contains("is-on")).map(b => b.textContent.trim()),
})`);
console.log("spec:", spec);

await run(`(() => { const b = document.querySelector('[data-act="plugin-docs-tab"][data-tab="ext"]'); b && b.click(); })()`);
await sleep(700);
const ext = await run(`JSON.stringify({
  sub: [...document.querySelectorAll(".plug-tabs.is-sub .set-tab")].filter(b => b.classList.contains("is-on")).map(b => b.textContent.trim()),
  kernel: (document.querySelector(".doc")?.textContent || "").includes("kernel.launchArgs"),
  homeCards: (document.querySelector(".doc")?.textContent || "").includes("home.afterCards"),
  tables: document.querySelectorAll(".doc table").length,
})`);
console.log("ext:", ext);

ws.close();
edge.kill();
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
