// 看商店这次到底拿回了什么：条数、错误、以及缓存文件时间。
const http = require("http");
const PORT = Number(process.env.CDP_PORT || 9335);

function get(path) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port: PORT, path }, (res) => {
        let b = "";
        res.on("data", (c) => (b += c));
        res.on("end", () => resolve(b));
      })
      .on("error", reject);
  });
}

(async () => {
  const list = JSON.parse(await get("/json/list"));
  const page = list.find((t) => t.type === "page" && /tauri\.localhost/.test(t.url));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    const hit = pending.get(m.id);
    if (!hit) return;
    pending.delete(m.id);
    m.error ? hit.reject(new Error(m.error.message)) : hit.resolve(m.result);
  });
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  const send = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const run = async (expr) => {
    const res = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    return res.exceptionDetails
      ? { error: res.exceptionDetails.exception?.description }
      : res.result.value;
  };

  const out = await run(`
    (async () => {
      const started = Date.now();
      let items = null, error = '';
      try { items = await window.__TAURI__.core.invoke('lumen_plugin_market', { refresh: true, query: '' }); }
      catch (e) { error = String(e); }
      return { ms: Date.now() - started, count: items ? items.length : -1, error, first: items && items[0] };
    })()
  `);
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
})().catch((e) => {
  console.log("err", e.message);
  process.exit(1);
});
