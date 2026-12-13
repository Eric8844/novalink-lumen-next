import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const exe = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const port = 9357;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-shot-"));
const outDir = path.join(os.tmpdir(), "nl-shot-013b");
fs.mkdirSync(outDir, { recursive: true });
const app = spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run"], {
  stdio: "ignore",
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --user-data-dir=${profile}` },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function page() {
  for (let i = 0; i < 160; i += 1) {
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
let seq = 800;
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
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  const file = path.join(outDir, name);
  fs.writeFileSync(file, Buffer.from(r.data, "base64"));
  console.log("shot", file);
};

await sleep(2600);
await shot("home.png");

const info = await run(`JSON.stringify({
  entries: document.querySelectorAll(".home-entries, .entry-grid").length,
  latest: document.querySelectorAll(".latest-card").length,
  pill: getComputedStyle(document.querySelector(".rail-music")).borderRadius
})`);
console.log("home", info);

// 设置 → 游戏：看「补一份 Java」在不在，顺便截图
await run(`document.querySelector('[data-act="nav"][data-view="settings"]')?.click()`);
await sleep(900);
await run(`document.querySelector('[data-tab="game"], [data-sec="game"]')?.click()`);
await sleep(700);
const java = await run(`JSON.stringify({
  btn: !!document.querySelector('[data-act="ensure-java"]'),
  text: document.querySelector('[data-act="ensure-java"]')?.textContent?.trim(),
  radius: getComputedStyle(document.querySelector('[data-act="ensure-java"]')).borderRadius
})`);
console.log("java", java);
await shot("settings-game.png");

ws.close();
app.kill();
