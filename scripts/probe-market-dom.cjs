// 切到插件页，等商店渲染稳定，再读 DOM 看它是骨架、错误还是空。
const http = require("http");
const PORT = Number(process.env.CDP_PORT || 9335);

const get = (path) =>
  new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port: PORT, path }, (res) => {
        let b = "";
        res.on("data", (c) => (b += c));
        res.on("end", () => resolve(b));
      })
      .on("error", reject);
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
    const hit = pending.get(m.id);
    if (!hit) return;
    pending.delete(m.id);
    hit.resolve(m.result);
  });
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  const run = (expression) =>
    new Promise((resolve) => {
      const id = ++seq;
      pending.set(id, { resolve });
      ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    }).then((r) => (r.exceptionDetails ? { error: r.exceptionDetails.exception?.description } : r.result.value));

  await run(`document.querySelector('[data-act="nav"][data-view="plugins"]').click(); true`);
  await sleep(1500);
  for (let i = 0; i < 12; i += 1) {
    const snap = await run(`({
      tab: document.querySelector('.plug-tabs .set-tab.is-on')?.textContent.trim(),
      text: (document.querySelector('[data-block="plugbody"]')?.textContent || '').replace(/\\s+/g, ' ').slice(0, 220),
      cards: document.querySelectorAll('.mcard').length,
      skel: document.querySelectorAll('.mcard.is-skel').length,
      empty: document.querySelector('.plug-empty')?.textContent.trim() || '',
      cls: document.querySelector('[data-block="plugbody"]')?.className,
    })`);
    console.log(i, JSON.stringify(snap));
    if (snap && (snap.cards > 0 || snap.empty)) break;
    await sleep(1500);
  }
  process.exit(0);
})();
