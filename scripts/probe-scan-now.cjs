const http = require("http");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (path) =>
  new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port: 9335, path }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve(JSON.parse(body)));
      })
      .on("error", reject);
  });

(async () => {
  const list = await get("/json/list");
  const hit = list.find((t) => t.type === "page" && /tauri\.localhost/.test(t.url ?? ""));
  if (!hit) throw new Error("no target");
  const ws = new WebSocket(hit.webSocketDebuggerUrl);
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
      const myId = (id += 1);
      pending.set(myId, resolve);
      ws.send(JSON.stringify({ id: myId, method, params: params ?? {} }));
    });
  const evalJs = async (expression) => {
    const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (res.result?.exceptionDetails) return { error: res.result.exceptionDetails.exception?.description };
    return res.result?.result?.value;
  };

  const scene = await evalJs("window.__TAURI__.core.invoke('lumen_plugins_scan')");
  console.log("scene:", JSON.stringify(scene).slice(0, 1200));
  const log = await evalJs("window.__TAURI__.core.invoke('lumen_plugin_log')");
  console.log("log:", JSON.stringify(log).slice(0, 600));
  const view = await evalJs("document.querySelector('.head-title')?.textContent");
  console.log("title:", view);
  ws.close();
  await sleep(50);
})();
