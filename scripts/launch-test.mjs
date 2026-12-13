// 只测启动：点第 N 个版本的播放键，等 Java 起来，抓日志与进度
const port = process.env.CDP_PORT || "9334";
const id = process.argv[2];
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((r) => { const n = ++nextId; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
await new Promise((r) => ws.addEventListener("open", r));
await send("Runtime.enable");
const ev = async (e) => {
  const res = await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true });
  if (res.result?.exceptionDetails) throw new Error(res.result.exceptionDetails.exception?.description);
  return res.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log("点击启动:", id);
console.log("按钮存在:", await ev(`(() => { const b = document.querySelector('[data-id="${id}"] [data-act="launch"]'); if (!b) return false; b.click(); return true; })()`));

for (let i = 0; i < 12; i++) {
  await sleep(1500);
  const state = await ev(`({
    dock: document.querySelector('.dock')?.className || '',
    rows: [...document.querySelectorAll('.dock-row')].map(r => r.textContent.replace(/\\s+/g,' ').trim()),
    toast: document.querySelector('.toast')?.textContent?.trim() || ''
  })`);
  console.log(`  [${(i + 1) * 1.5}s]`, JSON.stringify(state));
  if (state.toast && !state.rows.length) break;
}
ws.close();