import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const exe = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const data = path.resolve("src-tauri/target/release/userdata");
const backup = path.join(data, "accounts.json.bak-greetprobe");
const port = 9381;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-out-"));
const out = path.join(os.tmpdir(), "nl-greet-out", "home.png");
fs.mkdirSync(path.dirname(out), { recursive: true });

// 临时把账号挪走，制造「没登录」状态，验完再挪回来
const accounts = path.join(data, "accounts.json");
if (fs.existsSync(accounts)) fs.renameSync(accounts, backup);
const restore = () => {
  try {
    if (fs.existsSync(backup)) fs.renameSync(backup, accounts);
  } catch (e) {
    console.log("restore failed", String(e));
  }
};

const app = spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run"], {
  stdio: "ignore",
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --user-data-dir=${profile}` },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let target = null;
for (let i = 0; i < 160; i += 1) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = list.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
    if (target) break;
  } catch {}
  await sleep(250);
}
if (!target) {
  restore();
  console.log("no page");
  process.exit(1);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok) => ws.addEventListener("open", ok));
let seq = 500;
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

await sleep(3000);
const info = await run(`JSON.stringify({
  greet: document.querySelector(".home-greet")?.textContent?.trim(),
  name: document.querySelector(".home-skin-name")?.textContent?.trim(),
  tip: document.querySelector(".home-skin-tip")?.textContent?.trim()
})`);
console.log(info);
const r = await send("Page.captureScreenshot", { format: "png" });
fs.writeFileSync(out, Buffer.from(r.data, "base64"));
console.log("shot", out);
ws.close();
app.kill();
await sleep(800);
restore();
console.log("accounts restored:", fs.existsSync(accounts));
