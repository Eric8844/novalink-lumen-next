/** 诊断：真机上点「停下」到底有没有生效。 */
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
const ev = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) return { err: r.result.exceptionDetails.exception?.description };
  return r.result?.result?.value;
};
await send("Runtime.enable");
await ev(`window.__tasks = []; window.__TAURI__.event.listen('progress://update', (e) => window.__tasks.push(e.payload.map(t => t.id + ':' + t.state + ':' + t.phase)));`);
const vers = await ev(`window.__TAURI__.core.invoke('lumen_res_versions', { id: 'mr:1KVo5zza', gameVersion: null, loader: null }).then(l => (l||[]).map(v => v.id).slice(0, 2))`);
console.log("versions:", JSON.stringify(vers).slice(0, 200));
const vid = Array.isArray(vers) ? vers[0] : null;
await ev(`window.__TAURI__.core.invoke('lumen_pack_install', { projectId: 'mr:1KVo5zza', versionId: ${JSON.stringify(vid)} }).catch(e => String(e))`);
await sleep(4000);
const before = await ev(`({rows: [...document.querySelectorAll('.dock-row')].map(r => r.textContent.replace(/\\s+/g,' ').trim()), tasks: window.__tasks.slice(-2)})`);
console.log("before cancel:", JSON.stringify(before));
await ev(`document.querySelector('.dock-row .dock-x')?.click(), true`);
await sleep(3000);
const after = await ev(`({rows: [...document.querySelectorAll('.dock-row')].map(r => r.textContent.replace(/\\s+/g,' ').trim()), tasks: window.__tasks.slice(-3), snap: null})`);
console.log("after cancel:", JSON.stringify(after));
const snap = await ev(`window.__TAURI__.core.invoke('lumen_tasks').then(l => l.map(t => t.id + ':' + t.state + ':' + t.phase)).catch(e => String(e))`);
console.log("backend tasks:", JSON.stringify(snap));
ws.close();
