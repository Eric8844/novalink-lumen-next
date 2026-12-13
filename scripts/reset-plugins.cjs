const http = require("http");

const get = (path) =>
  new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port: 9335, path }, (res) => {
        let b = "";
        res.on("data", (c) => (b += c));
        res.on("end", () => resolve(JSON.parse(b)));
      })
      .on("error", reject);
  });

(async () => {
  const list = await get("/json/list");
  const target = list.find((t) => t.type === "page" && /tauri\.localhost/.test(t.url ?? ""));
  if (!target) throw new Error("没找到启动器窗口");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  const send = (method, params) =>
    new Promise((resolve) => {
      const i = (id += 1);
      pending.set(i, resolve);
      ws.send(JSON.stringify({ id: i, method, params: params ?? {} }));
    });
  const js = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) return "ERR: " + r.result.exceptionDetails.exception?.description;
    return r.result?.result?.value;
  };

  const scene = await js("window.__TAURI__.core.invoke('lumen_plugins_scan')");
  for (const p of scene.plugins ?? []) console.log(p.id, p.enabled, p.disabledReason ?? "");
  console.log("heal report:", (scene.report ?? []).join(" | "));

  const fixed = await js(
    "window.__TAURI__.core.invoke('lumen_plugin_set_enabled', { id: 'demo.normal', enabled: true })",
  );
  console.log("re-enable demo.normal:", fixed ? "ok" : fixed);

  ws.close();
})();
