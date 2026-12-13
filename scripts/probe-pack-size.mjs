/** 同一个整合包：整份 vs 按版本筛的小份，看是不是载荷体积的问题。 */
const PORT = Number(process.env.CDP_PORT || 9335);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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

const ask = async (label, args) => {
  const out = await ev(`(async () => {
    const t0 = Date.now();
    try {
      const l = await window.__TAURI__.core.invoke("lumen_res_versions", ${JSON.stringify(args)});
      return { ms: Date.now() - t0, n: l.length };
    } catch (e) { return { ms: Date.now() - t0, err: String(e).slice(0, 70) }; }
  })()`);
  console.log(label, JSON.stringify(out));
};

await ask("整份:", { id: "mr:1KVo5zza", gameVersion: null, loader: null });
await ask("筛 1.21.1:", { id: "mr:1KVo5zza", gameVersion: "1.21.1", loader: null });
await ask("筛 1.20.1:", { id: "mr:1KVo5zza", gameVersion: "1.20.1", loader: null });
await ask("小模组整份:", { id: "mr:P7dR8mSH", gameVersion: null, loader: null });
ws.close();
