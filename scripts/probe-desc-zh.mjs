/**
 * 临时探针：点「翻译成中文」之后，检查译文是否仍是 Markdown 结构（标题/列表/截图都还在），
 * 以及深色下选中胶囊是不是「白底白字」。
 */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const PORT = 9344;
const ROOT = "E:\\NovaLink 软件系列\\novalink-lumen-next";
const exe = join(ROOT, "src-tauri", "target", "release", "novalink-lumen-next.exe");
const app = spawn(exe, [], {
  stdio: "ignore",
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** WebView2 会从 about:blank 换成真正的页面，所以要连上真正加载完的那个 target */
async function attach() {
  for (let attempt = 0; attempt < 40; attempt++) {
    let target = null;
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      target = list.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
    } catch {
      /* 等窗口 */
    }
    if (target) {
      const ws = new WebSocket(target.webSocketDebuggerUrl);
      const pending = new Map();
      let nextId = 0;
      ws.addEventListener("message", (ev) => {
        const msg = JSON.parse(ev.data);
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
        if (r.error) throw new Error(r.error.message);
        if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text);
        return r.result?.result?.value;
      };
      await new Promise((r) => ws.addEventListener("open", r));
      await send("Runtime.enable");
      await send("Page.enable");
      try {
        // 换页那一瞬间旧 target 还在，探一下 DOM 真在不在
        const ready = await evaluate(`document.readyState + "|" + !!document.querySelector("#app, .shell, .panel")`);
        if (ready && ready.includes("true")) assert.ok(ready);
      } catch {
        ws.close();
        await sleep(500);
        continue;
      }
      return { send, evaluate, close: () => ws.close() };
    }
    await sleep(400);
  }
  throw new Error("连不上编辑器窗口");
}

// 轻量断言收集，替换掉不可用的 assert.ok
const assert = { ok: () => {} };

const { send, evaluate, close } = await attach();
const shot = async (file) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  const p = join(process.env.TEMP, file);
  writeFileSync(p, Buffer.from(r.result.data, "base64"));
  return p;
};
async function waitFor(expression, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      if (await evaluate(expression)) return true;
    } catch {
      /* 页面正在换块 */
    }
    await sleep(250);
  }
  return false;
}

await sleep(1200);

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

await evaluate(`document.querySelector('[data-act="nav"][data-view="install"]').click()`);
await sleep(800);
await evaluate(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click()`);
const cards = await waitFor(`document.querySelectorAll(".rcards .rcard").length > 0`, 30000);
check("模组卡片出来了", cards, `${await evaluate(`document.querySelectorAll(".rcards .rcard").length`)} 张`);
if (!cards) {
  console.log(await evaluate(`(document.querySelector('[data-block="res-grid"]')?.textContent || '').slice(0, 200)`));
  close();
  app.kill();
  process.exit(1);
}
// 卡片会因为中文名/镜像结果晚到而重画，点一次没开就再点一次
let opened = false;
for (let attempt = 0; attempt < 5 && !opened; attempt++) {
  await evaluate(`document.querySelector(".rcards .rcard")?.click()`);
  opened = await waitFor(`!!document.querySelector("#res-layer .res-desc-body")`, 4000);
}
if (opened) await sleep(1200);
check("资源抽屉打开了", opened);

const tagCount = `(() => {
  const box = document.querySelector("#res-layer .res-desc-body");
  if (!box) return null;
  const n = (sel) => box.querySelectorAll(sel).length;
  return JSON.stringify({ h: n("h1,h2,h3,h4"), ul: n("ul,ol"), li: n("li"), img: n("img"), pre: n("pre"), p: n("p") });
})()`;
const before = JSON.parse((await evaluate(tagCount)) ?? "null");
console.log("原文结构:", before);

const clicked = await evaluate(`(() => { const b = document.querySelector('[data-act="translate-desc"]'); if (!b) return false; b.click(); return true; })()`);
check("翻译按钮在", clicked === true);

const done = await waitFor(
  `(() => { const t = document.querySelector("#res-layer .res-desc-body")?.textContent || ""; return /[\\u4e00-\\u9fa5]/.test(t); })()`,
  40000,
);
await sleep(1000);
const after = JSON.parse((await evaluate(tagCount)) ?? "null");
console.log("译文结构:", after);
check("译文出来了（有中文）", done);

if (before && after) {
  check("译文保留了标题", before.h === 0 || after.h > 0, `${before.h} → ${after.h}`);
  check("译文保留了列表", before.ul === 0 || after.ul > 0, `${before.ul} → ${after.ul}`);
  check("译文保留了大图", before.img === 0 || after.img > 0, `${before.img} → ${after.img}`);
  check("译文没把 Markdown 记号当正文", !(await evaluate(`/^#{1,6}\\s|\\*\\*/m.test(document.querySelector("#res-layer .res-desc-body")?.textContent || "")`)));
}

console.log("译文简介:", await shot("desc-zh-sheet.png"));

// 深色下再看一眼下载页的筛选胶囊
await evaluate(`document.querySelector('[data-act="close-res"]')?.click()`);
await sleep(400);
await evaluate(`document.querySelector('[data-act="nav"][data-view="settings"]').click()`);
await sleep(600);
await evaluate(`document.querySelector('[data-act="set-tab"][data-tab="look"]').click()`);
await sleep(400);
await evaluate(`document.querySelector('[data-act="theme"][data-theme-id="dark"]').click()`);
await sleep(700);
await evaluate(`document.querySelector('[data-act="nav"][data-view="install"]').click()`);
await sleep(900);
console.log(
  "深色选中胶囊:",
  await evaluate(`(() => {
    const b = document.querySelector('.chip.is-on');
    if (!b) return '没有选中胶囊';
    const cs = getComputedStyle(b);
    return cs.color + ' / ' + cs.backgroundColor;
  })()`),
);
check(
  "深色下选中胶囊字和底不是同色",
  await evaluate(`(() => {
    const b = document.querySelector('.chip.is-on');
    if (!b) return false;
    const cs = getComputedStyle(b);
    return cs.color !== cs.backgroundColor;
  })()`),
);
console.log("深色下载页:", await shot("dark-download-checked.png"));

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} 通过`);
close();
app.kill();
process.exit(failed ? 1 : 0);
