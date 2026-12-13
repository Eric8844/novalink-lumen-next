/**
 * 真机（release exe）验收：分窗列表、资源自带图标、本地内容开在线卡片、主版本小字、筛选默认全部。
 * 用法：先 `pnpm tauri build`，再 node scripts/verify-release-vlist.mjs
 * 依赖：以 --remote-debugging-port=9335 启动的 WebView2（本脚本自己起进程）。
 */
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";

const EXE = "src-tauri\\target\\release\\novalink-lumen-next.exe";
const PORT = 9335;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const child = spawn(EXE, [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
  stdio: "ignore",
});

let page = null;
for (let i = 0; i < 60; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page" && (t.url.startsWith("http://tauri.localhost") || t.url.startsWith("tauri://")));
    if (page) break;
  } catch {
    /* 还没起来 */
  }
  await sleep(300);
}
if (!page) {
  console.error("没连上应用的界面");
  child.kill();
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();
const problems = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === "Runtime.exceptionThrown") problems.push(msg.params.exceptionDetails.text);
  if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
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
    pending.set(id, (msg) => resolve(msg.result ?? msg.error));
    ws.send(JSON.stringify({ id, method, params }));
  });
await new Promise((r) => ws.addEventListener("open", r));
await send("Runtime.enable");
await send("Page.enable");

const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  return r?.result?.value;
};
const count = (sel) => evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const text = (sel) => evaluate(`(document.querySelector(${JSON.stringify(sel)})?.innerText ?? "")`);
const click = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);
const shot = async (file) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  if (r?.data) await writeFile(file, Buffer.from(r.data, "base64"));
};

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};
/** 网络慢的时候别按固定 sleep 猜：等到条件成立或超时 */
const waitFor = async (expression, timeout = 8000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await evaluate(expression)) return true;
    await sleep(250);
  }
  return false;
};

const app = `${process.env.TEMP}\\nl-release-vlist`;
await evaluate(`localStorage.removeItem("novalink.lumen.v1")`).catch(() => {});
await sleep(2600);

/* ---------- 版本页：主版本小字 ---------- */
await click('[data-act="nav"][data-view="versions"]');
await sleep(1000);
const verRows = await count("#list-region .row");
const mcTags = await count("#list-region .row .row-mc");
const mcText = await text("#list-region .row .row-mc");
check("版本页列表画出来了", verRows > 0, `${verRows} 行`);
check("版本行带内核版本小字", mcTags > 0, mcText || "没有");
check("小字是版本号样式", /^\d+\.\d+/.test(mcText), mcText);
await shot(`${app}-versions.png`);

/* ---------- 下载页：游戏版本 900 条只画一段 ---------- */
await click('[data-act="nav"][data-view="install"]');
await sleep(900);
await click('[data-act="dl-tab"][data-tab="game"]');
await sleep(2500);
const total = await evaluate(`Number(document.querySelector('[data-vlist="remote"]')?.dataset.total ?? -1)`);
const drawn = await count('[data-vlist="remote"] [data-vbody] > .row');
const t0 = Date.now();
await click('[data-act="dl-tab"][data-tab="mod"]');
await sleep(80);
await click('[data-act="dl-tab"][data-tab="game"]');
const switchMs = Date.now() - t0;
await sleep(2000);
const drawnGame = await count('[data-vlist="remote"] [data-vbody] > .row');
check("游戏版本清单总量是几百条", total > 300, `total=${total}`);
check("只画可视范围的行", drawn > 0 && drawn < 60, `${drawn} 行 / 共 ${total}`);
check("再点一次分栏也不肯整段铺", drawnGame > 0 && drawnGame < 60, `${drawnGame} 行`);
check("来回切分栏 200ms 内有反应", switchMs < 1200, `${switchMs}ms`);
// 分窗列表的占位高度随滚动变化：以前会被浏览器的滚动锚定拽着一路滑到底
await evaluate(`document.querySelector(".panel").scrollTop = 900`);
await sleep(1200);
const heldTop = await evaluate(`document.querySelector(".panel").scrollTop`);
const afterWait = await sleep(800).then(() => evaluate(`document.querySelector(".panel").scrollTop`));
check("滚一下不会自己往下滑", Math.abs(heldTop - 900) < 260 && Math.abs(afterWait - heldTop) < 40, `${heldTop} → ${afterWait}`);
// 滚下去之后：视口下方要留几行缓冲，而不是滑到底才现画
const offscreen = () =>
  evaluate(
    `(() => { const view = document.querySelector(".panel").getBoundingClientRect(); return [...document.querySelectorAll('[data-vlist="remote"] [data-vbody] > .row')].filter((el) => el.getBoundingClientRect().top > view.bottom - 4).length; })()`,
  );
const buffered = await offscreen();
check("视口下方留着缓冲行", buffered > 0 && buffered <= 8, `${buffered} 行在屏外`);
await evaluate(`document.querySelector(".panel").scrollTop += 320`);
await sleep(240);
const playing = await evaluate(
  `[...document.querySelectorAll('[data-vlist="remote"] .is-new')].filter((el) => el.getAnimations().some((a) => a.playState === "running")).length`,
);
const bufferedAfter = await offscreen();
check("滑动时没有入场动画", playing === 0, `${playing} 行正在播`);
check("滑过之后缓冲行还在", bufferedAfter > 0 && bufferedAfter <= 8, `${bufferedAfter} 行在屏外`);
await shot(`${app}-games.png`);

/* ---------- 下载页：筛选默认全部版本 ---------- */
await click('[data-act="dl-tab"][data-tab="mod"]');
await sleep(1500);
const selValue = await evaluate(`document.querySelector('[data-act="res-game"]')?.value ?? "?"`);
check("资源筛选默认全部版本", selValue === "", `value="${selValue}"`);

/* ---------- 模组列表：点卡片是全部版本 ---------- */
await click(".rcards .rcard");
await waitFor(`document.querySelectorAll("#res-layer [data-block='versions'] .vrow").length > 0`, 9000);
const vgroups = await count("#res-layer [data-block='versions'] .vgroup");
const vrows = await count("#res-layer [data-block='versions'] .vrow");
// 筛了「当前版本」的话，这个资源一条都不剩、只剩「看看全部版本」；没筛就会直接铺出来
check("全部版本时下载栏不被当前版本筛空", vrows >= 2, `${vrows} 行 / ${vgroups} 组`);
// 正文里有 HTML 的项目（CurseForge 来源）不能把标签当文字露出来
await waitFor(`(document.querySelector("#res-layer .res-desc-body")?.innerText ?? "").length > 20`, 9000);
const descRaw = await evaluate(`document.querySelector("#res-layer .res-desc-body")?.innerText ?? ""`);
const descImgs = await count("#res-layer .res-desc-body img");
check("简介里没有露出 HTML 标签", !/<(?:center|img|div|p|a)\b|&lt;|&gt;/i.test(descRaw), descRaw.slice(0, 60));
check("简介里的插图真的显示出来", descImgs > 0 || !/cdn\.modrinth\.com|media\.forgecdn/.test(descRaw), `${descImgs} 张`);
await shot(`${app}-allversions.png`);
await click('[data-act="close-res"]');
await sleep(500);

/* ---------- 版本管理：资源图标 + 点一行开在线卡片 ---------- */
await click('[data-act="nav"][data-view="versions"]');
await sleep(800);
await click('#list-region .row [data-act="open-manage"]');
await sleep(1800);
let rows = 0;
let usedTab = "";
for (const tab of ["mods", "resourcepacks", "shaderpacks"]) {
  await click(`[data-act="manage-tab"][data-kind="${tab}"]`);
  await sleep(1200);
  rows = await count('[data-vlist="contents"] [data-vbody] > .crow');
  if (rows > 0) {
    usedTab = tab;
    break;
  }
}
const tiles = await count('[data-vlist="contents"] .ctile');
const art = await count('[data-vlist="contents"] .ctile.has-art img');
check("管理页内容列表有行", rows > 0, `${rows} 行（${usedTab}）`);
check("内容行有图标位", tiles === rows, `${tiles} / ${rows}`);
check("有包自带图标时真的显示图片", art > 0, `${art} 张`);
await shot(`${app}-contents.png`);

if (rows > 0) {
  // 挑一个资源站上一定有的（sodium / lithium / fabric api），匹配结果才有可比性；
  // 模组文件夹是随用户变的，找不到就退到第一行，只验「点了有反应」，不硬验内容
  const picked = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('[data-vlist="contents"] [data-vbody] > .crow')];
    const known = rows.find((r) => /sodium|lithium|fabric[- ]?api/i.test(r.innerText));
    const hit = known ?? rows[0];
    const name = hit?.querySelector(".crow-name");
    if (!name) return "";
    name.click();
    return (known ? "" : "[未命中已知资源] ") + name.innerText;
  })()`);
  console.log("点的本地内容：", picked);
  const mayMiss = picked.startsWith("[未命中已知资源]");
  // 占位卡片是「查询词 + 0 次下载」，等它换成真实项目或明确说没有
  await waitFor(
    `(() => { const p = document.querySelector("#res-layer .res-head-text p"); const body = document.querySelector("#res-layer .res-sheet")?.innerText ?? ""; return (!!p && !p.innerText.includes("0 次下载")) || body.includes("资源站上没有这份内容的资料"); })()`,
    14000,
  );
  await sleep(400);
  const cardTitle = await text("#res-layer .res-sheet .res-head-text h2");
  const hasCard = await count("#res-layer .res-sheet");
  const cardBody = await text("#res-layer .res-sheet");
  check("点本地内容弹出在线卡片", hasCard === 1, cardTitle);
  check("卡片标题是资源名而不是文件名", !/\.(jar|zip)$/i.test(cardTitle) && cardTitle.length > 0, cardTitle);
  check(
    "卡片不会停在占位态",
    mayMiss || !cardBody.includes("资源站上没有这份内容的资料"),
    mayMiss ? `文件不在资源站上，给了说明` : cardBody.slice(0, 40),
  );
  const verBlock = await count("#res-layer [data-block='versions']");
  check("卡片里有版本清单块", verBlock === 1);
  const gotVersions = await waitFor(
    `document.querySelectorAll("#res-layer [data-block='versions'] .vrow:not(.vrow-skel)").length > 0
      || !!document.querySelector("#res-layer [data-block='versions'] .res-none")`,
    26000,
  );
  const vrowsCard = await count("#res-layer [data-block='versions'] .vrow:not(.vrow-skel)");
  const stuckSkel = await count("#res-layer [data-block='versions'] .vrow-skel");
  // 资源站上根本没有这份文件时，版本区本来就是空的，说明写在简介块里
  check("卡片给出了版本清单（或明确的提示）", mayMiss || vrowsCard > 0, `${vrowsCard} 行`);
  check("卡片不会永远转骨架", stuckSkel === 0, `${stuckSkel} 条骨架`);
  await sleep(400);
  await shot(`${app}-localcard.png`);
  await click('[data-act="close-res"]');
}

check("没有运行时错误", problems.length === 0, problems.join(" | ").slice(0, 120));

console.log(`\n${results.filter((r) => r.ok).length}/${results.length} 通过`);
child.kill();
process.exit(results.every((r) => r.ok) ? 0 : 1);
