// 看商店页此刻的真实状态：卡片数、错误文案、状态字段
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
      pend.set(id, (r) =>
        resolve(r.exceptionDetails ? "ERR " + r.exceptionDetails.exception?.description : r.result.value),
      );
      ws.send(
        JSON.stringify({
          id,
          method: "Runtime.evaluate",
          params: { expression: x, awaitPromise: true, returnByValue: true },
        }),
      );
    });

  await run(`document.querySelector('[data-act="nav"][data-view="plugins"]').click(); true`);
  for (let i = 0; i < 8; i += 1) {
    await sleep(1500);
    const snap = await run(`({
      tab: document.querySelector('.plug-tabs .set-tab.is-on')?.textContent.trim(),
      cards: document.querySelectorAll('.mcard').length,
      skel: document.querySelectorAll('.mcard.is-skel').length,
      body: (document.querySelector('[data-block="plugbody"]')?.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 160),
    })`);
    console.log(i, JSON.stringify(snap));
  }
  process.exit(0);
})();
