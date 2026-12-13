/** 真机：模组分栏开第一张卡，确认行数与「不会再报一个假版本号」。 */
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
await sleep(700);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click()`);
await sleep(2500);
console.log("模组卡:", await ev(`document.querySelectorAll('.rcard[data-act="open-res"]').length`));
console.log("版本下拉值:", JSON.stringify(await ev(`document.querySelector('select[data-act="res-game"]')?.value ?? null`)));

const out = await ev(`(async () => {
  const t0 = Date.now();
  const card = document.querySelector('.rcard[data-act="open-res"]');
  card.click();
  let rows = 0, text = "";
  for (let i = 0; i < 120; i++) {
    await new Promise(r => setTimeout(r, 250));
    rows = document.querySelectorAll('.res-sheet .res-vers .vrow').length;
    text = (document.querySelector('.res-sheet .res-vers')?.textContent || "").replace(/\\s+/g, " ").trim();
    if (rows > 0) break;
  }
  const hint = text.slice(0, 60);
  return { ms: Date.now() - t0, rows, hint, hasFake262: /26\\.2/.test(text) };
})()`);
console.log("模组开卡:", JSON.stringify(out));

const empty = await ev(`(async () => {
  const sel = document.querySelector('select[data-act="res-game"]');
  sel.value = '1.7.10';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise(r => setTimeout(r, 6000));
  const text = (document.querySelector('.res-sheet .res-vers')?.textContent || "").replace(/\\s+/g, " ").trim();
  return { state: sel.value, text: text.slice(0, 90) };
})()`);
console.log("筛 1.7.10 后:", JSON.stringify(empty));
ws.close();
