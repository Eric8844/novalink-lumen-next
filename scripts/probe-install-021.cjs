// 直接调安装命令，看它到底报什么。
const http = require("http");
const PORT = Number(process.env.CDP_PORT || 9335);
const get = (path) =>
  new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port: PORT, path }, (res) => {
      let b = "";
      res.on("data", (c) => (b += c));
      res.on("end", () => resolve(b));
    }).on("error", reject);
  });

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
    hit.resolve(m.result);
  });
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  const run = (expression) =>
    new Promise((resolve) => {
      const id = ++seq;
      pending.set(id, { resolve });
      ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    }).then((r) => (r.exceptionDetails ? { error: r.exceptionDetails.exception?.description } : r.result.value));

  console.log(
    JSON.stringify(
      await run(`(async () => {
        try {
          const view = await window.__TAURI__.core.invoke('lumen_plugin_install', { repo: 'Eric8844/novalink-plugin-demo' });
          return { ok: true, view };
        } catch (e) {
          return { ok: false, error: String(e) };
        }
      })()`),
      null,
      2,
    ),
  );
  process.exit(0);
})();
