/** 直接问内核：CF 项目的版本清单两次各要多久、回来多少条。 */
const PORT = 9335;
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && /^(http|tauri|https)/.test(t.url));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.readyState === WebSocket.OPEN ? r() : ws.addEventListener("open", r, { once: true })));
let id = 0;
const pend = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    pend.get(m.id)(m);
    pend.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id;
    pend.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send("Runtime.enable");

const targets = process.argv.slice(2);
for (const proj of targets) {
  for (let round = 1; round <= 2; round++) {
    const out = await ev(`(async () => {
      const t0 = Date.now();
      try {
        const list = await window.__TAURI__.core.invoke("lumen_res_versions", { id: "${proj}", gameVersion: null, loader: null });
        return { ms: Date.now() - t0, n: list.length, sample: list.slice(0, 2).map(v => (v.source ?? "modrinth") + " " + (v.gameVersions[0] ?? "?")) };
      } catch (e) { return { ms: Date.now() - t0, err: String(e).slice(0, 160) }; }
    })()`);
    console.log(`${proj} 第${round}次`, JSON.stringify(out));
  }
}
ws.close();
