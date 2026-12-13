// 装一个版本，量总耗时、峰值速度、分阶段；装完可选直接起一次看能不能进游戏
// CDP_PORT=9336 MC_ID=1.16.5 LAUNCH=1 node scripts/probe-install-speed.mjs
const port = process.env.CDP_PORT || "9336";
const id = process.env.MC_ID || "1.16.5";
const doLaunch = process.env.LAUNCH === "1";

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === "page" && t.url.includes("5174"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.readyState === 1 ? r() : ws.addEventListener("open", r, { once: true })));
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
});
const run = (expression) =>
  new Promise((resolve) => {
    const n = ++seq;
    waiting.set(n, (m) => resolve(m.result?.result?.value ?? m.result?.exceptionDetails?.exception?.description ?? null));
    ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
const call = (cmd, args = {}) => run(`window.__TAURI__.core.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)})`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const started = Date.now();
await call("lumen_install", { id });
let peak = 0;
let last = null;
const phases = [];
for (;;) {
  await sleep(400);
  const tasks = await call("task_list");
  const row = (tasks || []).find((t) => t.id === `install:${id}`);
  if (row) {
    last = row;
    if (row.speed > peak) peak = row.speed;
    if (!phases.includes(row.phase)) phases.push(row.phase);
  }
  const still = (tasks || []).some((t) => t.id === `install:${id}` && (t.state === "running" || t.state === "pending"));
  if (!still && (last || Date.now() - started > 5000)) break;
  if (Date.now() - started > 9 * 60 * 1000) break;
}
const took = (Date.now() - started) / 1000;
console.log(JSON.stringify({ id, 秒: +took.toFixed(1), 峰值速度MB: +(peak / 1048576).toFixed(2), 阶段: phases, 结果: last && { state: last.state, phase: last.phase, done: last.done, error: last.error } }, null, 1));

if (doLaunch) {
  const versions = await call("lumen_versions");
  const hit = (versions || []).find((v) => v.id === id);
  console.log("版本:", JSON.stringify(hit && { id: hit.id, ready: hit.ready, mc: hit.mc, java: hit.javaMajor, missing: hit.missing.length }));
  console.log("launch:", await run(`window.__TAURI__.core.invoke("lumen_launch",{id:${JSON.stringify(id)}}).then(()=>"ok").catch(e=>"err: "+String(e))`));
  let state = null;
  for (let i = 0; i < 40; i += 1) {
    await sleep(1500);
    state = await call("lumen_game_state");
    if (state?.running) break;
    const tasks = await call("task_list");
    const row = (tasks || []).find((t) => t.id === `launch:${id}`);
    if (row && row.state === "error") { console.log("启动失败:", row.error); break; }
  }
  console.log("游戏:", JSON.stringify(state && { running: state.running, pid: state.pid, crash: state.crash && state.crash.reason }));
  if (!state?.running) {
    const log = String((await call("lumen_game_log", { id })) || "").trim().split("\n");
    console.log("日志尾巴:\n" + log.slice(-8).join("\n"));
  } else {
    await sleep(2500);
    await call("lumen_game_kill");
  }
}
ws.close();
