const http = require("http");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const list = await new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port: 9335, path: "/json/list" }, (res) => {
        let b = "";
        res.on("data", (c) => (b += c));
        res.on("end", () => resolve(JSON.parse(b)));
      })
      .on("error", reject);
  });
  const hit = list.find((t) => t.type === "page" && /tauri\.localhost/.test(t.url ?? ""));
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
      const i = (id += 1);
      pending.set(i, resolve);
      ws.send(JSON.stringify({ id: i, method, params: params ?? {} }));
    });
  const js = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    return r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description;
  };

  console.log("panel count:", await js("document.querySelectorAll('.panel').length"));
  console.log("pcard ids:", JSON.stringify(await js("[...document.querySelectorAll('.pcard')].map(e=>e.dataset.plugin)")));
  console.log("plug-body count:", await js("document.querySelectorAll('.plug-body').length"));
  console.log(
    "disable buttons:",
    JSON.stringify(await js("[...document.querySelectorAll('[data-act=\"plugin-disable\"]')].map(e=>e.dataset.id)")),
  );
  console.log("enable buttons:", JSON.stringify(await js("[...document.querySelectorAll('[data-act=\"plugin-enable\"]')].map(e=>e.dataset.id)")));
  console.log("demo card text:", await js("document.querySelector('.nl-demo-card')?.innerText?.slice(0,80)"));
  ws.close();
  await sleep(50);
})();
