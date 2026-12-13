const http = require("http");
function get(p) {
  return new Promise((res, rej) =>
    http
      .get({ host: "127.0.0.1", port: 9335, path: p }, (r) => {
        let b = "";
        r.on("data", (c) => (b += c));
        r.on("end", () => res(b));
      })
      .on("error", rej),
  );
}
(async () => {
  const list = JSON.parse(await get("/json/list"));
  const app = list.find((t) => /^http:\/\/tauri\.localhost/.test(t.url));
  const ws = new WebSocket(app.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pend = new Map();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    const h = pend.get(m.id);
    if (h) {
      pend.delete(m.id);
      h(m.result);
    }
  });
  const ev = (expr) =>
    new Promise((r) => {
      const i = ++id;
      pend.set(i, (x) => r(x));
      ws.send(
        JSON.stringify({ id: i, method: "Runtime.evaluate", params: { expression: expr, awaitPromise: true, returnByValue: true } }),
      );
    });
  const out = await ev(`(() => {
    const all = Array.from(document.querySelectorAll("[data-act=nav]"));
    return all.map((a) => {
      const chain = [];
      let el = a.parentElement;
      while (el && chain.length < 4) { chain.push(el.className || el.tagName); el = el.parentElement; }
      return a.dataset.view + " @ " + chain.join(" < ");
    });
  })()`);
  console.log(out.result.value.join("\n"));
  process.exit(0);
})();
