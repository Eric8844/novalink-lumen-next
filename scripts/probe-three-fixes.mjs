/** 复核三件事：整合包说的「带的组件」、查看器切图不重建 img、深色下查看器底色跟着变。 */
const PORT = Number(process.env.CDP_PORT || 9336);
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
const ev = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  return r.result?.result?.value;
};
const click = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.click(), true`);

await send("Runtime.enable");
await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click(), true`);
await sleep(1200);
await ev(`[...document.querySelectorAll('.mtab[data-act="dl-tab"]')].find((b) => b.textContent.includes('整合包'))?.click(), true`);
await sleep(3000);
await click('.rcard[data-act="open-res"]');
await sleep(12000);
const pack = await ev(`(() => {
  const head = document.querySelector('.res-sheet .deps-head')?.textContent.trim();
  const kinds = [...document.querySelectorAll('.res-sheet .dep-kind')].slice(0, 4).map((e) => e.textContent.trim());
  return { head, kinds, deps: document.querySelectorAll('.res-sheet .dep').length };
})()`);
await click('[data-act="close-res"]');
await sleep(800);

// 查看器：拿简介里的截图（多张开）
await ev(`[...document.querySelectorAll('.mtab[data-act="dl-tab"]')].find((b) => b.textContent.includes('模组'))?.click(), true`);
await sleep(2600);
await click('.rcard[data-act="open-res"]');
await sleep(9000);
const viewer = await ev(`(async () => {
  const imgs = [...document.querySelectorAll('.res-desc-body img')];
  if (!imgs.length) return { skipped: '没有简介图片' };
  imgs[0].click();
  await new Promise((r) => setTimeout(r, 900));
  const stage = document.querySelector('.viewer-stage img');
  if (!stage) return { skipped: '查看器没打开' };
  window.__firstImg = stage;
  const nav = document.querySelector('.viewer-nav.next');
  const before = { count: document.querySelector('.viewer-count')?.textContent, bg: getComputedStyle(document.querySelector('.viewer')).backgroundColor };
  nav?.click();
  await new Promise((r) => setTimeout(r, 900));
  const after = document.querySelector('.viewer-stage img');
  const same = after === window.__firstImg;
  const now = { count: document.querySelector('.viewer-count')?.textContent, bg: getComputedStyle(document.querySelector('.viewer')).backgroundColor, src: (after?.getAttribute('src') || '').slice(-28) };
  return { same, before, now };
})()`);
console.log(JSON.stringify({ pack, viewer }, null, 1));
ws.close();
