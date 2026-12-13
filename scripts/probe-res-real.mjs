/** 真机：开一张整合包卡看文件清单，量第一次/第二次耗时与空态文案。 */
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

const openOnce = async (label) => {
  const out = await ev(`(async () => {
    const t0 = Date.now();
    const card = document.querySelector('.rcard[data-act="open-res"]');
    if (!card) return { err: "没有卡片" };
    const proj = card.dataset.id;
    card.click();
    let rows = 0, text = "";
    for (let i = 0; i < 120; i++) {
      await new Promise(r => setTimeout(r, 250));
      rows = document.querySelectorAll('.res-sheet .res-vers .vrow').length;
      text = (document.querySelector('.res-sheet .res-vers')?.textContent || "").replace(/\\s+/g, " ").trim();
      if (rows > 0 || /还没有|没有|稍后再试|取得有点慢/.test(text)) break;
    }
    const ms = Date.now() - t0;
    const install = !!document.querySelector('[data-act="pack-install"]');
    document.querySelector('[data-act="close-res"]')?.click();
    await new Promise(r => setTimeout(r, 400));
    return { proj, ms, rows, install, head: text.slice(0, 70) };
  })()`);
  console.log(label, JSON.stringify(out));
};

await openOnce("第一次");
await sleep(500);
await openOnce("第二次");
ws.close();
