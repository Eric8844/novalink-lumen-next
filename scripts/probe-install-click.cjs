// 点商店里的「安装」，把过程中的异常、toast、以及最终的插件列表都打出来。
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
    call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }).then((r) =>
      r.exceptionDetails ? { error: r.exceptionDetails.exception?.description } : r.result.value,
    );

  await call("Runtime.enable");

  // 先删掉可能已经装上的 demo.market，保证从「安装」开始
  await run(`window.__TAURI__.core.invoke('lumen_plugin_remove', { id: 'demo.market' }).catch(() => null)`);

  await run(`document.querySelector('[data-act="nav"][data-view="plugins"]').click(); true`);
  await sleep(1200);
  console.log("before:", await run(`Array.from(document.querySelectorAll('.mcard:not(.is-skel) [data-act="plugin-install"]')).map((b) => b.dataset.repo)`));
  console.log("click:", await run(`(() => {
    const b = document.querySelector('.mcard:not(.is-skel) [data-act="plugin-install"]');
    if (!b) return 'no button';
    b.click();
    return 'clicked ' + b.dataset.repo;
  })()`));

  for (let i = 0; i < 10; i += 1) {
    await sleep(1500);
    const snap = await run(`({
      toast: document.querySelector('.toast.is-on')?.textContent.trim() || '',
      cards: document.querySelectorAll('.mcard').length,
      tab: document.querySelector('.plug-tabs .set-tab.is-on')?.textContent.trim(),
      ids: null,
    })`);
    const ids = await run(
      `window.__TAURI__.core.invoke('lumen_plugins_scan').then((s) => s.plugins.map((p) => p.id))`,
    );
    console.log(i, JSON.stringify({ ...snap, ids }));
    if (ids.includes("demo.market")) break;
  }
  process.exit(0);
})();
