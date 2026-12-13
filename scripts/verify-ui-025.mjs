/**
 * 0.2.5 真机验收：下载页胶囊分栏 + 自定义下拉 + 设置横栏滑块 + 内存开关。
 * 需要应用带 --remote-debugging-port=9337 启动。
 */
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import path from "node:path";

const PORT = 9337;
const OUT = path.join(process.env.TEMP, "nl-shots-025");
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && t.url.startsWith("http://tauri.localhost"));
if (!page) throw new Error("没找到应用页面");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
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
    const i = ++nextId;
    pending.set(i, resolve);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const ev = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) console.log("eval 报错:", r.result.exceptionDetails.text);
  return r.result?.result?.value;
};
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(r.result.data, "base64"));
  console.log("shot:", path.join(OUT, `${name}.png`));
};
const check = (name, ok, extra = "") => console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);

await send("Runtime.enable");
await send("Page.enable");
await sleep(1500);

// 有新版本说明就先关掉，别挡着后面要看的界面
await ev(`document.querySelector('[data-act="welcome-close"]')?.click(); true`);
await sleep(600);

// 1) 下载页
await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click(); true`);
await sleep(700);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click(); true`);
for (let i = 0; i < 40; i++) {
  if (await ev(`Boolean(document.querySelector('[data-act="res-game"]'))`)) break;
  await sleep(300);
}
await sleep(800);
const dl = await ev(`(() => {
  const tabs = document.querySelector('.mtabs');
  const btn = document.querySelector('.res-filters .dd .dd-btn');
  return {
    radius: tabs ? getComputedStyle(tabs).borderRadius : null,
    ind: Boolean(tabs?.querySelector('.tabs-ind')),
    recSec: document.querySelectorAll('.rcards-sec').length,
    cards: document.querySelectorAll('.rcards .rcard').length,
    ddH: btn ? getComputedStyle(btn).height : null,
  };
})()`);
check("下载页分栏是胶囊", dl.radius === "999px", dl.radius);
check("分栏有滑动底板", dl.ind === true);
check("列表没有推荐分段", dl.recSec === 0);
check("下载页有卡片", dl.cards > 0, `${dl.cards} 张`);
check("筛选下拉是 32px 胶囊", dl.ddH === "32px", dl.ddH);
await shot("r1-download-real");

// 2) 下拉动画与选择
await ev(`document.querySelector('[data-act="res-game"]')?.closest('.dd')?.querySelector('.dd-btn')?.click(); true`);
await sleep(400);
const pop = await ev(`(() => {
  const p = document.querySelector('.dd-pop');
  return { opacity: getComputedStyle(p).opacity, radius: getComputedStyle(p).borderRadius, opts: p.querySelectorAll('.dd-opt').length };
})()`);
check("浮层展开到位", pop.opacity === "1", `${pop.opts} 项`);
check("浮层圆角跟面板一套", pop.radius === "14px", pop.radius);
await shot("r2-dropdown-real");
const picked = await ev(`(() => {
  const dd = document.querySelector('[data-act="res-game"]').closest('.dd');
  const opt = [...dd.querySelectorAll('.dd-opt')].find((b) => b.dataset.value && b.dataset.value !== '');
  opt?.click();
  return opt?.textContent;
})()`);
await sleep(900);
const after = await ev(`(() => {
  const dd = document.querySelector('[data-act="res-game"]').closest('.dd');
  return { label: dd.querySelector('.dd-label').textContent, value: dd.querySelector('select').value, open: dd.classList.contains('is-open') };
})()`);
check("选中后按钮文案跟着变", !!picked && after.label.includes(picked.split(" ")[0]), `${after.label}`);
check("选中后浮层收起", after.open === false);

// 3) 设置横栏与内存开关
await ev(`document.querySelector('[data-act="nav"][data-view="settings"]')?.click(); true`);
await sleep(700);
await ev(`document.querySelector('[data-act="set-tab"][data-tab="general"]')?.click(); true`);
await sleep(700);
const st = await ev(`(() => {
  const tabs = document.querySelector('.set-tabs');
  const ind = tabs?.querySelector('.tabs-ind');
  return {
    radius: tabs ? getComputedStyle(tabs).borderRadius : null,
    width: tabs ? Math.round(tabs.getBoundingClientRect().width) : 0,
    ind: Boolean(ind),
    indW: ind ? Math.round(ind.getBoundingClientRect().width) : 0,
    switch: Boolean(document.querySelector('[data-act="memory-auto"].switch')),
    num: document.querySelector('[data-act="memory-mb"]')?.className,
  };
})()`);
check("设置横栏是胶囊", st.radius === "999px", st.radius);
check("设置横栏收成内容宽", st.width < 700, `${st.width}px`);
check("设置横栏有滑动底板", st.ind === true, `底板 ${st.indW}px`);
check("内存「自动」是胶囊开关", st.switch === true);
check("内存输入用统一输入框", String(st.num).includes("set-num"), String(st.num));
await shot("r3-settings-real");

const before = await ev(`document.querySelector('.set-tabs .tabs-ind')?.style.transform`);
await ev(`document.querySelector('[data-act="set-tab"][data-tab="game"]')?.click(); true`);
await sleep(700);
const afterTab = await ev(`(() => {
  const ind = document.querySelector('.set-tabs .tabs-ind');
  const on = document.querySelector('.set-tab.is-on');
  return { tf: ind?.style.transform, label: on?.textContent };
})()`);
check("切分区时底板移动", before !== afterTab.tf, `${before} → ${afterTab.tf}`);
check("选中项跟着换", String(afterTab.label).includes("游戏"), String(afterTab.label));

// 4) 内存开关写盘
await ev(`document.querySelector('[data-act="set-tab"][data-tab="general"]')?.click(); true`);
await sleep(500);
const beforeAuto = await ev(`document.querySelector('[data-act="memory-auto"]')?.getAttribute('aria-checked')`);
await ev(`document.querySelector('[data-act="memory-auto"]')?.click(); true`);
await sleep(1200);
const afterAuto = await ev(`(() => ({
  aria: document.querySelector('[data-act="memory-auto"]')?.getAttribute('aria-checked'),
  disabled: document.querySelector('[data-act="memory-mb"]')?.disabled,
}))()`);
const settingsFile = path.resolve("src-tauri/target/release/userdata/settings.json");
let fileJson = null;
try {
  fileJson = JSON.parse(readFileSync(settingsFile, "utf8"));
} catch {}
check("内存开关点一下会翻", beforeAuto !== String(afterAuto.aria), `${beforeAuto} → ${afterAuto.aria}`);
check("关掉自动后输入框可编辑", beforeAuto === "true" ? afterAuto.disabled === false : true, String(afterAuto.disabled));
check("开关写进了设置文件", fileJson ? fileJson.memoryAuto === (afterAuto.aria === "true") : false, JSON.stringify(fileJson?.memoryAuto));
await shot("r4-settings-toggled");

if (afterAuto.aria === "false") {
  await ev(`document.querySelector('[data-act="memory-auto"]')?.click(); true`);
  await sleep(1200);
}
const restored = await ev(`document.querySelector('[data-act="memory-auto"]')?.getAttribute('aria-checked')`);
check("恢复成自动", restored === "true", String(restored));

console.log("OUT", OUT);
ws.close();
