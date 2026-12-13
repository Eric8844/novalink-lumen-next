/**
 * 桌面端点检：连上运行中的启动器，按顺序点一遍，把看到的东西打印出来。
 * 用法：node scripts/probe.mjs [步骤]
 *   步骤 = sheet | versions | settings | java   （默认 sheet）
 */
import { writeFile } from "node:fs/promises";

const port = process.env.CDP_PORT || "9334";
const step = process.argv[2] || "sheet";
const out = process.argv[3] || `../_shots/probe-${step}.png`;

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
if (!page) {
  console.error("没有找到页面目标");
  process.exit(1);
}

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

function send(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text ?? "eval failed");
  return r.result?.result?.value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shot(path) {
  const s = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  await writeFile(path, Buffer.from(s.result.data, "base64"));
  return path;
}

await new Promise((resolve) => ws.addEventListener("open", resolve));
await send("Page.enable");
await send("Runtime.enable");

const say = (label, value) => console.log(`${label}: ${typeof value === "string" ? value : JSON.stringify(value)}`);

if (step === "sheet") {
  await evaluate(`document.querySelector('[data-act="nav"][data-view="install"]')?.click()`);
  await sleep(1200);
  say("分类 chips", await evaluate(`[...document.querySelectorAll('.chip')].map(c => c.textContent.trim())`));
  say("版本行数", await evaluate(`document.querySelectorAll('#list-region .row').length`));
  say("前 5 行", await evaluate(`[...document.querySelectorAll('#list-region .row')].slice(0,5).map(r => r.querySelector('.row-name')?.textContent.trim())`));
  await shot(out.replace(".png", "-list.png"));

  await evaluate(`document.querySelector('#list-region [data-act="open-sheet"]')?.click()`);
  await sleep(6500);
  say("浮层标题", await evaluate(`document.querySelector('.sheet h2')?.textContent.trim()`));
  say("浮层简介", await evaluate(`document.querySelector('.sheet-desc')?.textContent.trim().slice(0,80)`));
  say("数据格", await evaluate(`[...document.querySelectorAll('.fact')].map(f => f.textContent.trim())`));
  say("加载器", await evaluate(`[...document.querySelectorAll('.loader')].map(l => l.querySelector('.loader-name')?.textContent.trim() + '|' + (l.classList.contains('is-on') ? '选中' : l.classList.contains('is-off') ? '不适配' : '可选'))`));
  say("加载器版本", await evaluate(`[...document.querySelectorAll('#loader-ver option')].slice(0,3).map(o => o.textContent.trim())`));
  say("Fabric API 字段", await evaluate(`document.querySelector('#api-ver') ? [...document.querySelectorAll('#api-ver option')].slice(0,3).map(o => o.textContent.trim()) : (document.querySelector('.field-hint')?.textContent.trim() ?? '没有这一栏')`));
  console.log("saved", await shot(out));
} else if (step === "versions") {
  await evaluate(`document.querySelector('[data-act="nav"][data-view="versions"]')?.click()`);
  await sleep(900);
  say("版本行数", await evaluate(`document.querySelectorAll('#list-region .row').length`));
  say("侧栏", await evaluate(`document.querySelector('.rail-note')?.textContent.trim()`));
  say("行内容", await evaluate(`[...document.querySelectorAll('#list-region .row')].map(r => r.querySelector('.row-name')?.textContent.trim() + ' / ' + r.querySelector('.row-meta')?.textContent.trim())`));
  console.log("saved", await shot(out));
} else if (step === "settings") {
  await evaluate(`document.querySelector('[data-act="nav"][data-view="settings"]')?.click()`);
  await sleep(1500);
  say("设置行", await evaluate(`[...document.querySelectorAll('.setting-title')].map(t => t.textContent.trim())`));
  say("Java 模式", await evaluate(`[...document.querySelectorAll('.java-row')].map(r => (r.classList.contains('is-on') ? '✓ ' : '') + r.querySelector('.java-title')?.textContent.trim())`));
  say("Java 来源", await evaluate(`[...document.querySelectorAll('.java-src')].map(s => s.textContent.trim())`));
  console.log("saved", await shot(out));
} else if (step === "java") {
  await evaluate(`document.querySelector('[data-act="nav"][data-view="settings"]')?.click()`);
  await sleep(1200);
  await evaluate(`document.querySelector('[data-act="rescan-java"]')?.click()`);
  await sleep(6500);
  say("重新扫描后", await evaluate(`[...document.querySelectorAll('.java-row')].map(r => (r.classList.contains('is-on') ? '✓ ' : '') + r.querySelector('.java-title')?.textContent.trim() + ' @ ' + r.querySelector('.java-src')?.textContent.trim())`));
  console.log("saved", await shot(out));
}

ws.close();