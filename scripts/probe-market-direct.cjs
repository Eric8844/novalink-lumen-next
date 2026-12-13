// 直接问一次商店，看耗时、条数与错误
const http = require("http");
const PORT = Number(process.env.CDP_PORT || 9335);
const get = (p) =>
  new Promise((res, rej) => {
    http.get({ host: "127.0.0.1", port: PORT, path: p }, (r) => {
      let b = "";
      r.on("data", (c) => (b += c));
      r.on("end", () => res(b));
    }).on("error", rej);
  });

(async () => {
  const list = JSON.parse(await get("/json/list"));
  const page = list.find((t) => t.type === "page" && /tauri\.localhost/.test(t.url));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let seq = 0;
  const pend = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    const h = pend.get(m.id);
    if (h) {
      pend.delete(m.id);
      h(m.result);
    }
  });
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  const run = (x) =>
    new Promise((resolve) => {
      const id = ++seq;
      pend.set(id, (r) => resolve(r.exceptionDetails ? "ERR " + r.exceptionDetails.exception?.description : r.result.value));
      ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: x, awaitPromise: true, returnByValue: true } }));
    });

  console.log(
    "market:",
    await run(`(async () => {
      const t0 = performance.now();
      try {
        const list = await window.__TAURI__.core.invoke('lumen_plugin_market', { refresh: true });
        return { ms: Math.round(performance.now() - t0), n: list.length, items: list.map((m) => m.id + ' ' + m.name) };
      } catch (e) {
        return { ms: Math.round(performance.now() - t0), error: String(e) };
      }
    })()`),
  );
  process.exit(0);
})();
