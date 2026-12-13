/** 整合包卡片：看详情、版本列表、装成版本按钮到底哪一步断了。 */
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
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="modpack"]')?.click()`);
await sleep(6000);

const cards = await ev(`[...document.querySelectorAll('.rcard[data-act="open-res"]')].slice(0,3).map(c => c.dataset.id + '|' + (c.querySelector('.rcard-title')?.textContent || '').trim())`);
console.log("卡片:", cards.join("  "));
const proj = cards[0].split("|")[0];
console.log("第一张:", cards[0]);

const raw = await ev(`(async () => {
  const t0 = Date.now();
  try {
    const l = await window.__TAURI__.core.invoke("lumen_res_versions", { id: "${proj}", gameVersion: null, loader: null });
    return { ms: Date.now() - t0, n: l.length, sample: l.slice(0,2).map(v => v.name + ' / ' + v.versionNumber) };
  } catch (e) { return { ms: Date.now() - t0, err: String(e) }; }
})()`);
console.log("直接问版本:", JSON.stringify(raw));

await ev(`document.querySelector('.rcard[data-act="open-res"]')?.click()`);
await sleep(9000);
const sheet = await ev(`(() => {
  const s = document.querySelector('.res-sheet');
  if (!s) return { sheet: false };
  const vers = s.querySelector('.res-vers');
  return {
    sheet: true,
    vers: !!vers,
    versText: (vers?.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 160),
    buttons: [...s.querySelectorAll('[data-act]')].map(b => b.dataset.act).slice(0, 20),
  };
})()`);
console.log("抽屉:", JSON.stringify(sheet));
ws.close();
