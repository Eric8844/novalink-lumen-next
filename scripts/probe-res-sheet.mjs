/**
 * 资源卡版本清单：开卡 → 看 .res-sheet 里的版本区到底显示什么、多久出来。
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
let nextId = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((r) => {
    const id = ++nextId;
    pending.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;

await send("Runtime.enable");
await sleep(600);

await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click()`);
await sleep(800);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click()`);
await sleep(3500);

console.log("筛选项:", await ev(`(() => {
  const sel = document.querySelector('select[data-act="res-game"]');
  return sel ? [...sel.options].slice(0, 3).map(o => o.value + '=' + o.textContent.trim()) : null;
})()`));

async function openCard(tag) {
  await ev(`document.querySelector('.rcard[data-act="open-res"]')?.click()`);
  const t0 = Date.now();
  let last = "";
  for (let i = 0; i < 80; i++) {
    await sleep(300);
    const st = await ev(`(() => {
      const sheet = document.querySelector('.res-sheet');
      const box = sheet?.querySelector('.res-vers');
      return {
        open: !!sheet,
        title: sheet?.querySelector('.res-head-t b')?.textContent?.trim() ?? '',
        vers: (box?.innerText ?? '').replace(/\\s+/g, ' ').trim().slice(0, 160),
        rows: box?.querySelectorAll('.vrow').length ?? 0,
        groups: box?.querySelectorAll('.vgroup').length ?? 0,
      };
    })()`);
    last = JSON.stringify(st);
    if (st.open && (st.rows > 0 || /没拿到|有点慢|没有|没搜到/.test(st.vers))) {
      console.log(`${tag} ${Date.now() - t0}ms → ${last}`);
      return;
    }
  }
  console.log(`${tag} 超时未出 → ${last}`);
}

await openCard("第一次开卡");
await ev(`document.querySelector('[data-act="close-res"]')?.click()`);
await sleep(600);
await openCard("第二次开卡");
await ev(`document.querySelector('[data-act="close-res"]')?.click()`);
await sleep(600);
await openCard("第三次开卡");

ws.close();
