// 点导航时抓页面里的异常，看插件页到底哪一步抛错。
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const list = JSON.parse(await get("/json/list"));
  const page = list.find((t) => t.type === "page" && /tauri\.localhost/.test(t.url));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      console.log("EXCEPTION:", d.exception?.description || d.text);
    }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      console.log("CONSOLE:", m.params.args.map((a) => a.value ?? a.description).join(" "));
    }
    const hit = pending.get(m.id);
    if (!hit) return;
    pending.delete(m.id);
    hit.resolve(m.result);
  });
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  const call = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++seq;
      pending.set(id, { resolve });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const run = (expression) =>
    call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }).then(
      (r) => (r.exceptionDetails ? { error: r.exceptionDetails.exception?.description } : r.result.value),
    );

  await call("Runtime.enable");
  await run(`document.querySelector('[data-act="welcome-close"]')?.click(); true`);
  await sleep(400);
  console.log("click:", await run(`(() => {
    const el = document.querySelector('[data-act="nav"][data-view="plugins"]');
    if (!el) return 'no nav';
    el.click();
    return 'clicked ' + el.dataset.view;
  })()`));
  await sleep(1500);
  console.log("title:", await run(`document.querySelector('.head-title')?.textContent.trim()`));
  process.exit(0);
})();
