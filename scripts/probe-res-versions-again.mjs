/**
 * 复现「资源卡里的版本清单」问题：第一次慢、第二次空。
 * 走真实内核：下载 → 模组 → 版本筛成全部 → 开卡片 → 读版本面板耗时与文字。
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
await sleep(800);

// 下载 → 模组
await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click()`);
await sleep(900);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click()`);
await sleep(4000);

const before = await ev(`(() => {
  const sel = document.querySelector('[data-act="res-game"]');
  return { version: sel?.value ?? null, cards: document.querySelectorAll('.rcard').length };
})()`);
console.log("进入下载页后：", JSON.stringify(before));

// 明确筛成「全部版本」
await ev(`(() => {
  const sel = document.querySelector('[data-act="res-game"]');
  if (!sel) return 'no-select';
  sel.value = 'all';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  return sel.value;
})()`);
await sleep(4500);
console.log("筛成全部版本后卡片:", await ev(`document.querySelectorAll('.rcard').length`));
console.log("筛选值:", await ev(`document.querySelector('[data-act="res-game"]')?.value ?? ''`));

async function openFirst(tag) {
  await ev(`document.querySelector('.rcard')?.click()`);
  const t0 = Date.now();
  let state = null;
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    state = await ev(`(() => {
      const box = document.querySelector('.res-vers');
      const txt = box?.textContent?.replace(/\\s+/g, ' ').trim() ?? '';
      return { txt: txt.slice(0, 120), rows: document.querySelectorAll('.vrow').length, busy: /没拿到|有点慢/.test(txt) };
    })()`);
    if (state && (state.rows > 0 || state.busy)) break;
  }
  console.log(`${tag} 用时 ${Date.now() - t0}ms → 行数 ${state?.rows} ｜ ${state?.txt}`);
  return state;
}

await openFirst("第一次开卡");
await ev(`document.querySelector('[data-act="close-res"]')?.click()`);
await sleep(700);
await openFirst("第二次开卡");
await ev(`document.querySelector('[data-act="close-res"]')?.click()`);
await sleep(500);
await openFirst("第三次开卡");

ws.close();
