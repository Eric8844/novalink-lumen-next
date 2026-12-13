// 问一下当前环境：游戏目录、Java、隔离设置
const port = process.env.CDP_PORT || "9336";
const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.url.includes("5174"));
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.readyState === 1 ? r() : ws.addEventListener("open", r, { once: true })));
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && waiting.has(msg.id)) {
    waiting.get(msg.id)(msg);
    waiting.delete(msg.id);
  }
});
const run = (expression) =>
  new Promise((resolve) => {
    const n = ++seq;
    waiting.set(n, (m) => resolve(m.result?.result?.value ?? m.result?.exceptionDetails?.text ?? null));
    ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
const env = await run('window.__TAURI__.core.invoke("lumen_env")');
console.log(JSON.stringify({ game: env.game, java: env.java, isolatedDefault: env.isolatedDefault, account: env.account && env.account.name }, null, 1));
const versions = await run('window.__TAURI__.core.invoke("lumen_versions")');
console.log("versions:", JSON.stringify((versions || []).map((v) => [v.id, v.ready, v.javaMajor])));
ws.close();
