import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const edge = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].find((p) => fs.existsSync(p));
const port = 9371;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-greet-"));
const out = path.join(os.tmpdir(), "nl-greet", "home.png");
fs.mkdirSync(path.dirname(out), { recursive: true });

const proc = spawn(
  edge,
  ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--window-size=1180,780", "http://127.0.0.1:5174/"],
  { stdio: "ignore" },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let target = null;
for (let i = 0; i < 80; i += 1) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = list.find((t) => t.type === "page" && t.url.startsWith("http://127.0.0.1:5174"));
    if (target) break;
  } catch {}
  await sleep(250);
}
if (!target) {
  console.log("no page");
  process.exit(1);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok) => ws.addEventListener("open", ok));
let seq = 300;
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

await sleep(2200);
const info = await run(`JSON.stringify({
  greet: document.querySelector(".home-greet")?.textContent?.trim(),
  who: document.querySelector(".hi-name")?.textContent?.trim(),
  account: document.querySelector(".home-skin-name")?.textContent?.trim()
})`);
console.log(info);
const r = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(out, Buffer.from(r.data, "base64"));
console.log("shot", out);
ws.close();
proc.kill();
