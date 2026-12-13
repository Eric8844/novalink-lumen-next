/**
 * 真机上验两件事：
 * 1) 整合包分栏没有版本/加载器下拉，只有类型；点「科技」能筛出包；
 * 2) 只有 CurseForge 有货的项目，卡片第一次打开要么很快、要么 10 秒内给一句人话说清楚。
 */
const PORT = 9335;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let page = null;
for (let i = 0; i < 30 && !page; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page" && /^(http|tauri|https)/.test(t.url));
  } catch {
    /* 还没起来 */
  }
  if (!page) await sleep(300);
}
if (!page) {
  console.error("没连上应用窗口");
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.readyState === WebSocket.OPEN ? r() : ws.addEventListener("open", r, { once: true })));
let id = 0;
const pend = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    pend.get(m.id)(m);
    pend.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id;
    pend.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;

await send("Runtime.enable");
await sleep(700);

await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click()`);
await sleep(800);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="modpack"]')?.click()`);
await sleep(6000);

console.log("下拉数量:", await ev(`document.querySelectorAll('.res-filters select').length`));
console.log("类型标签:", await ev(`[...document.querySelectorAll('.res-tags .chip')].map(c => c.textContent.trim()).join(' / ')`));
const all = await ev(`document.querySelectorAll('.rcard[data-act="open-res"]').length`);
console.log("全部类型卡片:", all);

await ev(`document.querySelector('[data-act="res-tag"][data-tag="technology"]')?.click()`);
await sleep(7000);
const tech = await ev(`document.querySelectorAll('.rcard[data-act="open-res"]').length`);
const firstTech = await ev(`document.querySelector('.rcard[data-act="open-res"] .rcard-title')?.textContent?.trim() ?? ''`);
console.log(`筛「科技」后：${tech} 张，第一张「${firstTech}」`);

// 只问 CF 的那条路：直接问内核，看现在多久回
for (const proj of ["cf:60089", "cf:238222"]) {
  const out = await ev(`(async () => {
    const t0 = Date.now();
    try {
      const list = await window.__TAURI__.core.invoke("lumen_res_versions", { id: "${proj}", gameVersion: null, loader: null });
      return { ms: Date.now() - t0, n: list.length };
    } catch (e) { return { ms: Date.now() - t0, err: String(e).slice(0, 80) }; }
  })()`);
  console.log(proj, JSON.stringify(out));
}

ws.close();
