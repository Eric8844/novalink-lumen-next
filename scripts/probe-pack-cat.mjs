/** 核对整合包的类型筛选到底有没有传到资源站：同一页，无类型 vs 科技。 */
const PORT = 9335;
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

for (const cat of [null, "technology", "adventure"]) {
  const out = await ev(`(async () => {
    const t0 = Date.now();
    try {
      const page = await window.__TAURI__.core.invoke("lumen_res_search", {
        kind: "modpack", query: "", gameVersion: null, loader: null, offset: 0, category: ${cat === null ? "null" : `"${cat}"`},
      });
      return { ms: Date.now() - t0, total: page.total, first: page.items.slice(0, 3).map(i => i.title + ' [' + (i.categories || []).join(',') + ']') };
    } catch (e) { return { ms: Date.now() - t0, err: String(e).slice(0, 120) }; }
  })()`);
  console.log(`category=${cat}`, JSON.stringify(out));
}
ws.close();
