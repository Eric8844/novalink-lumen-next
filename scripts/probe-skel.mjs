/**
 * 探针：列表的等待状态由骨架承担（列表行没有入场动画）。
 *
 * 用户 10052 的决定：列表行不再播滑入动画，加载中的等待改用骨架扫光。
 * 这里验四件事：
 *   1. 切分栏、取数据的那段时间里，列表位置上是骨架行而不是空白；
 *   2. 骨架确实在动（扫光在跑），不是几块死灰；
 *   3. 数据到了，骨架撤掉换成真行；
 *   4. 行本身没有入场动画类，滚动只画一窗、也不会自己往下滑。
 *
 * 前提：pnpm dev 在 5174 跑着。用 ?stress=600 让浏览器预览也有长列表。
 * 用法：node scripts/probe-skel.mjs
 */
import { writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";

const APP = "http://127.0.0.1:5174/?stress=600&slow=900";
const PORT = 9416;
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const profile = `${process.env.TEMP}\\nl-lumen-skel`;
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
let nextId = 0;
const pending = new Map();
const problems = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === "Runtime.exceptionThrown") {
    const d = msg.params.exceptionDetails;
    problems.push(d.exception?.description ?? d.text);
  }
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
    const i = ++nextId;
    pending.set(i, resolve);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) problems.push(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
  return r.result?.result?.value;
};
const shot = async (path) => {
  const r = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  if (r.result?.data) await writeFile(path, Buffer.from(r.result.data, "base64"));
};
const click = async (selector) => {
  await evaluate(
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (el) el.click(); return !!el; })()`,
  );
};
const count = async (selector) => Number(await evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`));

await new Promise((r) => ws.addEventListener("open", r));
await send("Runtime.enable");
await send("Page.enable");

await evaluate(`localStorage.removeItem("novalink.lumen.v1")`);
await send("Page.reload", { ignoreCache: false });
await sleep(1200);

const results = [];
const GRID = '[data-block="res-grid"]';
const check = (name, ok, extra = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
};

/* ---------- 下载页：切模组分栏，取数据期间应该是骨架 ---------- */
await click('[data-act="nav"][data-view="install"]');
await sleep(700);
const total = Number(await evaluate(`document.querySelector('[data-vlist="remote"]')?.dataset.total ?? 0`));
check("长列表确实很长", total > 300, `total=${total}`);

await click('[data-act="dl-tab"][data-tab="mod"]');
await sleep(150);
const whileLoading = await count(`${GRID} .rcard-skel`);
check("取数据时列表位置是骨架行", whileLoading >= 4, `${whileLoading} 张骨架卡`);

const shimmer = await evaluate(
  `(() => {
     const el = document.querySelector(${JSON.stringify(`${GRID} .rcard-skel .rcard-ic`)});
     if (!el) return null;
     const cs = getComputedStyle(el);
     return { name: cs.animationName, pos: cs.backgroundPosition, image: cs.backgroundImage.includes("gradient") };
   })()`,
);
check("骨架带扫光动画", !!shimmer && shimmer.name.includes("skel") && shimmer.image, `animation-name=${shimmer?.name ?? "无"}`);
const posA = shimmer?.pos ?? "";
await sleep(160);
const posB = await evaluate(
  `(() => { const el = document.querySelector(${JSON.stringify(`${GRID} .rcard-skel .rcard-ic`)}); return el ? getComputedStyle(el).backgroundPosition : ""; })()`,
);
check("骨架的扫光真的在走", posA !== "" && posA !== posB, `${posA} → ${posB}`);
await shot(`${process.env.TEMP}\\nl-skel-loading.png`);

const arrived = await (async () => {
  const until = Date.now() + 7000;
  while (Date.now() < until) {
    if ((await count(`${GRID} .rcard-skel`)) === 0 && (await count(`${GRID} .rcard`)) > 0) return true;
    await sleep(150);
  }
  return false;
})();
check("数据到了骨架撤掉换成真卡", arrived, `骨架 ${await count(`${GRID} .rcard-skel`)} 张 / 真卡 ${await count(`${GRID} .rcard`)} 张`);

/* ---------- 行没有入场动画；滚动只画一窗、不自激 ---------- */
await click('[data-act="dl-tab"][data-tab="game"]');
await sleep(900);
await evaluate(`document.querySelector(".panel").scrollBy({ top: 400, behavior: "instant" })`);
await sleep(200);
check("滚动时新行没有入场动画", (await count("#list-region .is-new")) === 0, `${await count("#list-region .is-new")} 行带入场类`);

const rows = await count('[data-vlist="remote"] [data-vbody] > .row');
check("只画视口加缓冲", rows > 0 && rows <= 40, `rows=${rows}`);

await evaluate(`document.querySelector(".panel").scrollTop = 900`);
await sleep(1600);
const y = Number(await evaluate(`document.querySelector(".panel").scrollTop`));
check("滚动不会自己往下滑", y === 900, `900 -> ${y}`);
await shot(`${process.env.TEMP}\\nl-skel-list.png`);

/* ---------- 深色主题下骨架不闪白 ---------- */
await click('[data-act="nav"][data-view="settings"]');
await sleep(400);
await click('[data-act="set-tab"][data-tab="look"]');
await sleep(300);
await click('[data-act="theme"][data-theme-id="dark"]');
await sleep(400);
const darkOn = await evaluate(`document.documentElement.dataset.theme ?? document.body.dataset.theme ?? ""`);
check("深色主题已经生效", darkOn === "dark", `theme=${darkOn || "未设置"}`);
await click('[data-act="nav"][data-view="install"]');
await sleep(600);
await click('[data-act="dl-tab"][data-tab="mod"]');
await sleep(400);
// 换个分类：缓存键变了才会重新取数据，否则直接命中缓存、看不到骨架
await evaluate(
  `(() => { const t = [...document.querySelectorAll('[data-act="res-tag"]')].find((b) => !b.classList.contains("is-on")); if (t) t.click(); return !!t; })()`,
);
await sleep(200);
const darkSkel = await evaluate(
  `(() => { const el = document.querySelector(${JSON.stringify(`${GRID} .rcard-skel .rcard-ic`)}); if (!el) return null; const img = getComputedStyle(el).backgroundImage; return { img, bright: img.includes("255, 255, 255") }; })()`,
);
check("深色主题的骨架取自主题色", !!darkSkel && !darkSkel.bright, darkSkel ? "无纯白填充" : "没抓到骨架");
await shot(`${process.env.TEMP}\\nl-skel-dark.png`);

if (problems.length) console.log("\n运行时错误：\n" + problems.join("\n"));
check("没有运行时错误", problems.length === 0);

const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} 通过`);
ws.close();
child.kill();
process.exit(passed === results.length ? 0 : 1);
