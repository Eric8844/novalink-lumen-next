// 老版本启动验证：装/起一个版本，看窗口有没有出来、日志里有没有崩
// CDP_PORT=9336 MC_ID=1.6.4 node scripts/probe-legacy-launch.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const port = process.env.CDP_PORT || "9336";
const id = process.env.MC_ID || "1.8.9";
const out = join(process.env.TEMP || ".", "nl-legacy");
mkdirSync(out, { recursive: true });

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === "page" && t.url.includes("5174"));
if (!page) throw new Error("没找到 dev 页面");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.readyState === 1 ? r() : ws.addEventListener("open", r, { once: true })));

let seq = 0;
const waiting = new Map();
const shot = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && waiting.has(msg.id)) {
    waiting.get(msg.id)(msg);
    waiting.delete(msg.id);
  }
  if (msg.id && shot.has(msg.id)) {
    shot.get(msg.id)(msg.result?.data ? Buffer.from(msg.result.data, "base64") : null);
    shot.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const n = ++seq;
    waiting.set(n, resolve);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const run = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) return { err: r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text };
  return r.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (cmd, args = {}) => run(`window.__TAURI__.core.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });

const env = await call("lumen_env");
console.log("java:", env?.java?.[0]?.path ?? env?.java?.[0]?.major ?? "?", "| 账号:", env?.account?.name);

const versions = await call("lumen_versions");
const hit = (versions || []).find((v) => v.id === id);
console.log("版本:", hit ? `${hit.id} ready=${hit.ready} java=${hit.javaMajor} missing=${hit.missing.length}` : "不在列表里 —— 先装");

const launch = await call("lumen_launch", { id });
console.log("launch:", launch);

let state = null;
for (let i = 1; i <= 40; i += 1) {
  await sleep(1500);
  state = await call("lumen_game_state");
  const tasks = await call("task_list");
  const row = (tasks || []).find((t) => t.id.startsWith(`launch:${id}`));
  console.log(
    `[${(i * 1.5).toFixed(1)}s] running=${state?.running} pid=${state?.pid ?? "-"} task=${row ? `${row.state}/${row.phase}/${row.done}%` : "-"}`
  );
  if (state?.running) break;
  if (row && (row.state === "error" || row.state === "cancelled")) break;
}
const png = await new Promise((resolve) => {
  const n = ++seq;
  shot.set(n, resolve);
  ws.send(JSON.stringify({ id: n, method: "Page.captureScreenshot", params: { format: "png" } }));
});
if (png) {
  writeFileSync(join(out, `launch-${id}.png`), png);
  console.log("截图:", join(out, `launch-${id}.png`));
}
const log = await call("lumen_game_log", { id });
const lines = String(log || "").trim().split("\n");
console.log("日志尾巴:", lines.slice(-6).join("\n"));
const versions2 = await call("lumen_versions");
console.log("列表里还有它:", (versions2 || []).some((v) => v.id === id));
if (state?.running) {
  console.log("关掉游戏:", await call("lumen_game_kill"));
}
ws.close();
