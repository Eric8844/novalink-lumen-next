/**
 * 看一眼插件页与整合包入口：市场卡片、已装列表、版本页的导入按钮。
 * 前提：pnpm dev 在 5174 跑着。用法：node scripts/shot-plugins.mjs
 */
import { writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";

const APP = "http://127.0.0.1:5174/";
const PORT = 9433;
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const profile = `${process.env.TEMP}\\nl-lumen-plugins`;
const shots = `${process.env.TEMP}\\nl-plugin-shots`;

const child = spawn(
  edge,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "--disable-gpu",
    "--no-first-run",
    "--window-size=1180,820",
    APP,
  ],
  { stdio: "ignore" },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page = null;
for (let i = 0; i < 40; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page" && t.url.startsWith("http://127.0.0.1:5174/"));
    if (page) break;
  } catch {
    /* 还没起来 */
  }
  await sleep(250);
}
if (!page) {
  console.error("没连上浏览器");
  child.kill();
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => {
  if (ws.readyState === WebSocket.OPEN) resolve();
  else ws.addEventListener("open", resolve, { once: true });
});
let nextId = 0;
const pending = new Map();
const problems = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === "Runtime.exceptionThrown") {
    const d = msg.params.exceptionDetails;
    problems.push(d.exception?.description ?? d.text);
  }
  if (msg.method === "Runtime.consoleAPICalled" && (msg.params.type === "error")) {
    problems.push(msg.params.args.map((a) => a.value ?? a.description).join(" "));
  }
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
const evaluate = async (expression) => {
  const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  return res.result?.result?.value;
};
const click = async (selector) => {
  const ok = await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.click();
    return true;
  })()`);
  await sleep(420);
  return ok;
};
const shot = async (name) => {
  const res = await send("Page.captureScreenshot", { format: "png" });
  if (!res.result?.data) return `${name}: 没截到`;
  await writeFile(`${shots}\\${name}.png`, Buffer.from(res.result.data, "base64"));
  return `${shots}\\${name}.png`;
};

await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
await sleep(1500);

const out = [];
await click('[data-act="nav"][data-view="plugins"]');
await sleep(700);
out.push(await shot("p1-market"));

await click('[data-act="plugin-tab"][data-tab="manage"]');
await sleep(500);
out.push(await shot("p2-manage"));

await click('[data-act="nav"][data-view="versions"]');
await sleep(600);
const hasImport = await evaluate(`!!document.querySelector('[data-act="import-pack"]')`);
out.push(`版本页有导入入口: ${hasImport}`);
out.push(await shot("p3-versions"));

await click('[data-act="nav"][data-view="install"]');
await sleep(500);
await click('[data-act="dl-tab"][data-tab="modpack"]');
await sleep(900);
const cards = await evaluate(`document.querySelectorAll('.rcard').length`);
const first = await evaluate(`document.querySelector('.rcard')?.getAttribute('data-id') ?? ''`);
out.push(`整合包卡片: ${cards} 张，第一张 ${first}`);
if (first) {
  await click(`[data-act="open-res"][data-id="${first}"]`);
  await sleep(1200);
  const foot = await evaluate(`document.querySelector('[data-block="foot"] .btn-primary')?.textContent?.trim() ?? ''`);
  out.push(`详情底部按钮: ${foot}`);
  out.push(await shot("p4-pack-sheet"));
}

out.push(`运行时错误: ${problems.length ? problems.slice(0, 3).join(" | ") : "无"}`);
console.log(out.join("\n"));
ws.close();
child.kill();
