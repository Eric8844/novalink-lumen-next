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
    if (m.method === "Runtime.consoleAPICalled") {
      logs.push("console." + m.params.type + ": " + m.params.args.map((a) => a.value ?? a.description).join(" "));
    }
    if (m.method === "Runtime.exceptionThrown") {
      logs.push("EXCEPTION: " + m.params.exceptionDetails.exception?.description);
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
  await send("Log.enable");

  console.log("click rail:", await js(`(() => { const el = [...document.querySelectorAll('.rail [data-act="nav"]')].find(e => e.dataset.view === 'plugins'); if (!el) return 'missing'; el.click(); return 'ok'; })()`));
  await sleep(2000);
  console.log("h1 after:", JSON.stringify(await js("[...document.querySelectorAll('.panel h1')].map(e=>e.textContent.trim())")));
  console.log("pcards:", await js("document.querySelectorAll('.pcard').length"));
  console.log("panel classes:", await js("document.querySelector('.panel')?.className"));
  console.log("hash:", await js("location.hash"));
  console.log("logs:\n" + logs.slice(-12).join("\n"));
  ws.close();
  await sleep(50);
})();
