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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
      pend.set(id, (r) => resolve(r.exceptionDetails ? "ERR " + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text) : r.result.value));
      ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: x, awaitPromise: true, returnByValue: true } }));
    });
  console.log("cards:", await run(`Array.from(document.querySelectorAll('.rcard')).slice(0,3).map((c) => ({ cls: c.className, id: c.dataset.id, act: c.dataset.act, name: (c.textContent||'').trim().slice(0, 40) }))`));
  console.log("tabs:", await run(`Array.from(document.querySelectorAll('.mtab')).map((t) => t.dataset.tab + '|' + t.className)`));
  console.log("head:", await run(`document.querySelector('.head-title')?.textContent`));
  process.exit(0);
})();
