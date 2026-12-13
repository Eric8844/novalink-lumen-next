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
  const logs = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
      return;
    }
    if (m.method === "Runtime.exceptionThrown") logs.push("EXC: " + m.params.exceptionDetails.exception?.description);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      logs.push("ERR: " + m.params.args.map((a) => a.value ?? a.description).join(" "));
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
  await send("Runtime.enable");

  await js(`document.querySelector('[data-act="nav"][data-view="plugins"]').click()`);
  await sleep(1500);
  console.log("cards:", JSON.stringify(await js("[...document.querySelectorAll('.pcard')].map(e=>[e.dataset.plugin,e.classList.contains('is-blocked')])")));
  console.log("click disable:", await js(`(() => { const b = document.querySelector('[data-act="plugin-disable"][data-id="demo.normal"]'); if (!b) return 'missing'; b.click(); return 'ok'; })()`));
  await sleep(2500);
  console.log("scene:", JSON.stringify(await js("window.__TAURI__.core.invoke('lumen_plugins_scan').then(s => s.plugins.filter(p=>p.id==='demo.normal').map(p=>[p.enabled,p.disabledReason]))")));
  console.log("cards after:", JSON.stringify(await js("[...document.querySelectorAll('.pcard')].map(e=>[e.dataset.plugin,e.classList.contains('is-blocked')])")));
  console.log("title:", await js("document.querySelector('.head-title')?.textContent"));
  console.log("logs:", logs.slice(-6).join("\n"));
  ws.close();
  await sleep(50);
})();
