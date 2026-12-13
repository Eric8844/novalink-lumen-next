/**
 * 连着开 6 张不同的模组卡，各记第一次与第二次出清单的耗时与文字，抓「第一次慢、第二次空」。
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
await sleep(700);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click()`);
await sleep(3500);
// 确保是「全部版本」
await ev(`(() => {
  const sel = document.querySelector('select[data-act="res-game"]');
  if (!sel) return;
  sel.value = '';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
await sleep(4000);

async function openNth(n) {
  const ok = await ev(`(() => {
    const cards = [...document.querySelectorAll('.rcard[data-act="open-res"]')];
    const card = cards[${n}];
    if (!card) return null;
    card.click();
    return card.querySelector('.rcard-t')?.textContent?.trim() ?? card.getAttribute('data-id');
  })()`);
  if (!ok) return { name: `#${n} 不存在` };
  const t0 = Date.now();
  let st = null;
  for (let i = 0; i < 100; i++) {
    await sleep(250);
    st = await ev(`(() => {
      const box = document.querySelector('.res-sheet .res-vers');
      return {
        vers: (box?.innerText ?? '').replace(/\\s+/g, ' ').trim().slice(0, 90),
        rows: box?.querySelectorAll('.vrow').length ?? 0,
        groups: box?.querySelectorAll('.vgroup').length ?? 0,
      };
    })()`);
    const settled = st.rows > 0 || /没拿到|有点慢|没有|还没传/.test(st.vers);
    if (settled) break;
  }
  await ev(`document.querySelector('[data-act="close-res"]')?.click()`);
  await sleep(500);
  return { name: ok, ms: Date.now() - t0, ...st };
}

for (let i = 0; i < 6; i++) {
  const first = await openNth(i);
  const second = await openNth(i);
  console.log(`#${i} ${first.name ?? ""}｜第一次 ${first.ms}ms 行${first.rows} 组${first.groups}「${first.vers}」｜第二次 ${second.ms}ms 行${second.rows} 组${second.groups}「${second.vers}」`);
}

ws.close();
