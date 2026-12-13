/** 复核「停下」：发一个整合包装安装，等行出现后点 X，看任务是不是几秒内收尾。 */
const PORT = Number(process.env.CDP_PORT || 9336);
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
  return r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description;
};
await send("Runtime.enable");

// 不等待：直接发起
await ev(`(() => { window.__done = null; window.__TAURI__.core.invoke('lumen_pack_install', { projectId: 'mr:1KVo5zza', versionId: 'uEkz53eA' }).then(() => window.__done = 'ok').catch((e) => window.__done = 'err:' + String(e)); return 'started'; })()`);
await sleep(7000);
const row = await ev(`(() => { const r = document.querySelector('.dock-row'); return r ? { text: r.textContent.replace(/\\s+/g, ' ').trim(), hasX: !!r.querySelector('.dock-x') } : null; })()`);
const clicked = await ev(`(() => { const b = document.querySelector('.dock-row .dock-x'); if (!b) return 'no row'; b.click(); return 'clicked'; })()`);
await sleep(1600);
const afterClick = await ev(`({ rows: document.querySelectorAll('.dock-row').length, toast: document.querySelector('.toast')?.textContent || '' })`);
await sleep(5000);
const settled = await ev(`window.__TAURI__.core.invoke('task_list').then(l => l.map(t => t.id + ':' + t.state + ':' + t.phase + ':' + t.done + '/' + t.total)).catch(e => 'err:' + e)`);
console.log(JSON.stringify({ row, clicked, afterClick, settled, done: await ev("window.__done") }, null, 1));
ws.close();
