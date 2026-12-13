/** 筛一个项目不支持的版本，看空态说的是人话还是又冒出个假版本号。 */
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
await sleep(600);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click()`);
await sleep(3000);

const opts = await ev(`[...document.querySelectorAll('select[data-act="res-game"] option')].map(o => o.value).slice(0, 12)`);
console.log("下拉候选:", JSON.stringify(opts));
console.log("下拉数量:", await ev(`document.querySelectorAll('select[data-act="res-game"] option').length`));

const out = await ev(`(async () => {
  const card = document.querySelector('.rcard[data-act="open-res"]');
  card.click();
  await new Promise(r => setTimeout(r, 7000));
  const sel = document.querySelector('select[data-act="res-game"]');
  const pick = [...sel.options].find(o => o.value === '1.7.10') || [...sel.options][1];
  sel.value = pick.value;
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise(r => setTimeout(r, 8000));
  const text = (document.querySelector('.res-sheet .res-vers')?.textContent || "").replace(/\\s+/g, " ").trim();
  return { picked: pick.value, rows: document.querySelectorAll('.res-sheet .res-vers .vrow').length, text: text.slice(0, 120) };
})()`);
console.log("筛过之后:", JSON.stringify(out));
ws.close();
