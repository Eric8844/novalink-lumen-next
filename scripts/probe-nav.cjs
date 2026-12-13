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

  console.log("url:", await js("location.hash + ' | ' + location.search"));
  console.log("nav count:", await js("document.querySelectorAll('[data-act=\"nav\"]').length"));
  console.log(
    "nav targets:",
    JSON.stringify(await js("[...document.querySelectorAll('[data-act=\"nav\"]')].map(e => e.dataset.view)")),
  );
  console.log("title now:", await js("document.querySelector('.head-title')?.textContent"));
  console.log("click:", await js(`(() => { const el = document.querySelector('[data-act="nav"][data-view="plugins"]'); if (!el) return 'missing'; el.click(); return 'clicked'; })()`));
  await sleep(1500);
  console.log("title after:", await js("document.querySelector('.head-title')?.textContent"));
  console.log("rail active:", await js("document.querySelector('.rail .nav.is-on')?.textContent"));
  ws.close();
  await sleep(50);
})();
