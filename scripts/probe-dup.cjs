const http = require("http");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
      return;
    }
    if (m.method === "Runtime.exceptionThrown") {
      errors.push(m.params.exceptionDetails.exception?.description ?? "?");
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
    if (r.result?.exceptionDetails) return "ERR " + r.result.exceptionDetails.exception?.description;
    return r.result?.result?.value;
  };
  await send("Runtime.enable");

  await js(`document.querySelector('[data-act="nav"][data-view="plugins"]').click()`);
  await sleep(1500);
  console.log("cards detail:", JSON.stringify(await js(`
    [...document.querySelectorAll('.pcard')].map(e => ({
      id: e.dataset.plugin,
      off: e.classList.contains('is-blocked'),
      parent: e.parentElement?.className,
      title: e.querySelector('.pcard-name')?.textContent ?? e.textContent.slice(0, 20),
    }))`)));
  console.log("scene:", JSON.stringify(await js("window.__TAURI__.core.invoke('lumen_plugins_scan').then(s => s.plugins.map(p=>[p.id,p.enabled]))")));

  await js(`document.querySelector('[data-act="plugin-disable"][data-id="demo.normal"]')?.click()`);
  await sleep(2000);
  console.log("after disable:", JSON.stringify(await js(`
    [...document.querySelectorAll('.pcard')].map(e => [e.dataset.plugin, e.classList.contains('is-blocked')])`)));

  await js(`document.querySelector('[data-act="plugin-enable"][data-id="demo.normal"]')?.click()`);
  await sleep(2000);
  await js(`document.querySelector('[data-act="nav"][data-view="home"]')?.click()`);
  await sleep(1500);
  console.log(
    "home mount:",
    JSON.stringify(await js(`(() => { const el = document.querySelector('[data-mount="home.afterCards"]'); return el ? { kids: el.children.length, html: el.innerHTML.slice(0,120) } : "missing"; })()`)),
  );
  console.log("errors:", errors.slice(-4).join("\n"));
  ws.close();
})();
