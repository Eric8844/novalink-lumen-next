// 真机联调：连 WebView2，跑一遍「刷新清单 → 安装 → 启动」并逐步汇报
import { writeFile } from "node:fs/promises";

const port = process.env.CDP_PORT || "9334";
const outDir = process.argv[2] || ".";

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
if (!page) throw new Error("没有页面目标");

const ws = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++nextId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
await new Promise((r) => ws.addEventListener("open", r));
await send("Runtime.enable");
await send("Page.enable");

async function evalJs(expression) {
  const res = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (res.result?.exceptionDetails) {
    throw new Error(res.result.exceptionDetails.exception?.description || "eval failed");
  }
  return res.result?.result?.value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shot(name) {
  const res = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  const file = `${outDir}\\${name}.png`;
  await writeFile(file, Buffer.from(res.result.data, "base64"));
  console.log(`  · 截图 ${name}.png`);
}

async function waitFor(expr, label, timeout = 180_000, interval = 1000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = await evalJs(expr);
    if (value) return value;
    await sleep(interval);
  }
  throw new Error(`等待超时：${label}`);
}

console.log("当前视图:", await evalJs("document.querySelector('.rail-note')?.textContent?.trim() ?? ''"));

// 1. 去安装页，刷新远端清单（走 Rust 里真实的 Mojang 清单请求）
await evalJs(`document.querySelector('[data-act="nav"][data-view="install"]').click(); true`);
await sleep(600);
await evalJs(`document.querySelector('[data-act="reload-remote"]').click(); true`);
await sleep(500);
await shot("real-1-install-loading");

const rows = await waitFor(
  `(() => { const rows = [...document.querySelectorAll('#list-region .row')]; return rows.length >= 5 ? rows.map(r => r.dataset.id) : null; })()`,
  "远端清单",
  90_000,
);
console.log("远端前 5 条:", rows.slice(0, 5));
await shot("real-2-install");

// 2. 挑第一个能装的版本开始安装
const pick = await evalJs(`(() => {
  const rows = [...document.querySelectorAll('#list-region .row')];
  const target = rows.find(r => r.querySelector('[data-act="install"]'));
  if (!target) return null;
  const id = target.dataset.id;
  target.querySelector('[data-act="install"]').click();
  return id;
})()`);
if (!pick) throw new Error("没有可安装的版本");
console.log("开始安装:", pick);
await sleep(2500);
await shot("real-3-installing");

// 3. 盯住底部进度条，直到任务从池里消失（完成或失败）
const started = Date.now();
let lastLog = "";
while (Date.now() - started < 900_000) {
  const state = await evalJs(`(() => {
    const dock = document.querySelector('.dock');
    const rows = [...document.querySelectorAll('.dock-row')].map(r => r.textContent.replace(/\\s+/g, ' ').trim());
    return { dock: dock ? dock.className : "", rows, toast: document.querySelector('.toast')?.textContent?.trim() || "" };
  })()`);
  const line = JSON.stringify(state).slice(0, 220);
  if (line !== lastLog) {
    console.log(`  [${Math.round((Date.now() - started) / 1000)}s]`, line);
    lastLog = line;
  }
  if (!state.dock.includes("is-on")) {
    console.log("进度池已清空");
    break;
  }
  await sleep(3000);
}
await shot("real-4-after-install");

// 4. 版本页确认新版本出现
await evalJs(`document.querySelector('[data-act="nav"][data-view="versions"]').click(); true`);
await sleep(1200);
const versions = await evalJs(`[...document.querySelectorAll('#list-region .row')].map(r => ({
  id: r.dataset.id,
  ready: !r.classList.contains('is-broken'),
  text: r.querySelector('.row-meta')?.textContent?.replace(/\\s+/g, ' ').trim() || ''
}))`);
console.log("版本列表:", JSON.stringify(versions));
await shot("real-5-versions");

// 5. 启动刚装的版本
const launchId = pick.id || pick;
await evalJs(`(() => {
  const row = document.querySelector('[data-id="${launchId}"]');
  const btn = row?.querySelector('[data-act="launch"]');
  if (btn) btn.click();
  return !!btn;
})()`);
console.log("已点启动:", launchId);
await sleep(1500);
await shot("real-6-launching");
await sleep(6000);
const after = await evalJs(`({
  dock: document.querySelector('.dock')?.className || "",
  rows: [...document.querySelectorAll('.dock-row')].map(r => r.textContent.replace(/\\s+/g, ' ').trim()),
  toast: document.querySelector('.toast')?.textContent?.trim() || ""
})`);
console.log("启动后状态:", JSON.stringify(after));
await shot("real-7-launched");
ws.close();