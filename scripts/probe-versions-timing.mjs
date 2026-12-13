/** 逐个问前几张模组卡的文件清单，看谁慢、谁报错（缓存在 60 秒内会命中，所以先换个词再搜）。 */
const PORT = 9335;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && /^(http|tauri|https)/.test(t.url));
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

await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click()`);
await sleep(800);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click()`);
await sleep(5000);

const ids = await ev(`[...document.querySelectorAll('.rcard[data-act="open-res"]')].slice(0, 4).map(c => c.dataset.id + '|' + (c.querySelector('.rcard-title')?.textContent || '').trim())`);
console.log("卡片:", ids.join("  "));

for (const row of ids) {
  const proj = row.split("|")[0];
  const out = await ev(`(async () => {
    const t0 = Date.now();
    try {
      const l = await window.__TAURI__.core.invoke("lumen_res_versions", { id: "${proj}", gameVersion: null, loader: null });
      return { ms: Date.now() - t0, n: l.length };
    } catch (e) { return { ms: Date.now() - t0, err: String(e).slice(0, 60) }; }
  })()`);
  console.log(proj, JSON.stringify(out));
}
ws.close();
