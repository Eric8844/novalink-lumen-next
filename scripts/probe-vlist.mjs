/**
 * 探针：分窗列表 + 资源自带图标 + 本地内容开在线卡片。
 * 前提：pnpm dev 已在 5174 跑起来（浏览器模式走 MockCore）。
 * 用法：node scripts/probe-vlist.mjs
 */
import { writeFile } from "node:fs/promises";

const APP = "http://127.0.0.1:5174/";
const PORT = 9411;
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

const { spawn } = await import("node:child_process");
const profile = `${process.env.TEMP}\\nl-lumen-vlist`;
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
    page = list.find((t) => t.type === "page" && t.url.startsWith(APP));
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
let nextId = 0;
const pending = new Map();
const problems = [];
const logs = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === "Runtime.exceptionThrown") problems.push(msg.params.exceptionDetails.text);
  if (msg.method === "Runtime.consoleAPICalled") {
    const line = msg.params.args.map((a) => a.value ?? a.description).join(" ");
    logs.push(`${msg.params.type}: ${line}`);
    if (msg.params.type === "error") problems.push(line);
  }
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const i = ++nextId;
    pending.set(i, resolve);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  return r.result?.result?.value;
};
const shot = async (path) => {
  const r = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  if (r.result?.data) await writeFile(path, Buffer.from(r.result.data, "base64"));
};

await new Promise((r) => ws.addEventListener("open", r));
await send("Runtime.enable");
await send("Page.enable");

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}
const click = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)})?.click()`);
const count = (sel) => evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const text = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)})?.textContent.replace(/\\s+/g, " ").trim() ?? ""`);

await evaluate(`localStorage.removeItem("novalink.lumen.v1")`);
await send("Page.navigate", { url: APP });
await sleep(1800);

/* ---------- 下载页：游戏分栏的分窗列表 ---------- */
await click('[data-act="nav"][data-view="install"]');
await sleep(700);
const shellTotal = await evaluate(`Number(document.querySelector('[data-vlist="remote"]')?.dataset.total ?? -1)`);
const drawn = await count('[data-vlist="remote"] [data-vbody] > .row');
check("游戏分栏有分窗空壳", shellTotal > 0, `total=${shellTotal}`);
// 预览里的远端清单只有十来条，装不满一窗：「只画一段」要等真机那 900 条才看得出来
check("只画可视范围（不整段铺）", drawn > 0 && (shellTotal <= 45 || drawn < shellTotal), `画了 ${drawn} / ${shellTotal}`);
check("每行都记着自己的身份（播过就不再播）", (await count('[data-vlist="remote"] [data-vbody] > .row[data-key]')) === drawn, `${await count('[data-vlist="remote"] [data-vbody] > .row[data-key]')} / ${drawn}`);
await shot(`${process.env.TEMP}\\nl-vlist-game.png`);

const firstRow = await text('[data-vlist="remote"] [data-vbody] > .row:first-child .row-name');
await evaluate(`(() => { const s = document.getElementById("panel"); s.scrollTop = s.scrollHeight - s.clientHeight; return s.scrollTop; })()`);
await sleep(500);
const lastRow = await text('[data-vlist="remote"] [data-vbody] > .row:last-child .row-name');
const afterDrawn = await count('[data-vlist="remote"] [data-vbody] > .row');
check("滚到底部换了一段行", lastRow !== "" && lastRow !== firstRow, `${firstRow} → ${lastRow}`);
check("底部也只画一段", afterDrawn > 0 && (shellTotal <= 45 || afterDrawn < shellTotal), `画了 ${afterDrawn} / ${shellTotal}`);
check("滚动时不播入场动画", (await count('[data-vlist="remote"] .is-new')) === 0, `${await count('[data-vlist="remote"] .is-new')} 行带入场类`);
await shot(`${process.env.TEMP}\\nl-vlist-game-bottom.png`);

/* ---------- 版本页：内核版本小字 ---------- */
await click('[data-act="nav"][data-view="versions"]');
await sleep(700);
check("版本页有分窗空壳", (await count('[data-vlist="versions"]')) === 1);
check("版本行显示内核版本小字", (await count('[data-vlist="versions"] .row-mc')) > 0, `${await count('[data-vlist="versions"] .row-mc')} 个`);
const mcText = await text('[data-vlist="versions"] .row-mc');
check("小字写的是内核版本号", /^\d+\.\d+/.test(mcText), mcText);
await shot(`${process.env.TEMP}\\nl-vlist-versions.png`);

/* ---------- 版本管理：资源图标 + 点一行开在线卡片 ---------- */
await click('[data-vlist="versions"] [data-act="open-manage"]');
await sleep(1500);
let crowCount = 0;
for (const tab of ["mods", "resourcepacks", "shaderpacks"]) {
  await click(`[data-act="manage-tab"][data-kind="${tab}"]`);
  await sleep(900);
  crowCount = await count('[data-vlist="contents"] [data-vbody] > .crow');
  if (crowCount > 0) break;
}
check("管理页内容列表有分窗空壳", (await count('[data-vlist="contents"]')) === 1, `${crowCount} 行`);
check("内容行能看到图标位", (await count('[data-vlist="contents"] .ctile')) === crowCount && crowCount > 0, `${await count('[data-vlist="contents"] .ctile')} 个`);
await shot(`${process.env.TEMP}\\nl-vlist-manage.png`);
await click('[data-vlist="contents"] [data-vbody] > .crow .crow-name');
await sleep(3200);
const cardTitle = await text("#res-layer .res-sheet .res-head-text h2");
check("点本地资源弹出了在线卡片", (await count("#res-layer .res-sheet")) === 1, cardTitle);
check("卡片标题是资源名（不是破折号开头的文件名）", /^[A-Za-z\u4e00-\u9fa5]/.test(cardTitle) && !cardTitle.startsWith("-"), cardTitle);
check("卡片里有版本清单块", (await count("#res-layer [data-block='versions']")) === 1);
await shot(`${process.env.TEMP}\\nl-vlist-rescard.png`);

/* ---------- 下载页筛选默认「全部版本」 ---------- */
await click('[data-act="close-res"]');
await sleep(400);
await click('[data-act="nav"][data-view="install"]');
await sleep(700);
await click('[data-act="dl-tab"][data-tab="mod"]');
await sleep(1200);
const selValue = await evaluate(`document.querySelector('[data-act="res-game"]')?.value ?? "?"`);
check("资源筛选默认是全部版本", selValue === "", `value="${selValue}"`);

/* ---------- 全部版本时点开资源卡：下载栏不再被筛 ---------- */
await click('[data-act="open-res"]');
await sleep(3200);
const vgroups = await count("#res-layer [data-block='versions'] .vgroup");
const vrows = await count("#res-layer [data-block='versions'] .vrow");
check("全部版本时下载栏不被筛（版本不止一组）", vgroups >= 2, `${vgroups} 组 / ${vrows} 行`);
const hintText = await text("#res-layer .res-head-text");
console.log("卡片抬头：", hintText.slice(0, 60));
await shot(`${process.env.TEMP}\\nl-vlist-allversions.png`);
if (problems.length) console.log("运行时问题：\n" + problems.join("\n"));

console.log(`\n${results.filter((r) => r.ok).length}/${results.length} 通过`);
if (problems.length) console.log("运行时问题：\n" + problems.join("\n"));
ws.close();
child.kill();
process.exit(results.every((r) => r.ok) && problems.length === 0 ? 0 : 1);
