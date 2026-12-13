// 试装一个老版本，看它到底卡在哪一步
const PORT = process.env.CDP_PORT || "9335";
const ID = process.env.MC_ID || "1.8.9";
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && t.url.includes("index.html")) || list.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  const w = waiting.get(m.id);
  if (!w) return;
  waiting.delete(m.id);
  m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result);
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
await send("Runtime.enable");
const run = async (expression) => {
  const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (res.exceptionDetails) return { error: res.exceptionDetails.exception?.description || res.exceptionDetails.text };
  return res.result.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const before = await run(`window.__TAURI__.core.invoke("lumen_contents", { kind: "mod", id: null })`);
console.log("game dir ok:", !before || before.error ? JSON.stringify(before).slice(0, 120) : "是");

console.log(`开始装 ${ID} ...`);
const started = Date.now();
const r = await run(
  `window.__TAURI__.core.invoke("lumen_install", { id: ${JSON.stringify(ID)}, loader: null, loaderVersion: null, fabricApi: null, wantedName: null }).then(() => "ok").catch((e) => "ERR: " + (e && e.message ? e.message : e))`,
);
console.log("install 返回:", r, `（${Date.now() - started}ms）`);

for (let i = 0; i < 60; i += 1) {
  await sleep(1000);
  const tasks = await run(`window.__TAURI__.core.invoke("task_list")`);
  const t = Array.isArray(tasks) ? tasks.find((x) => x.id && x.id.startsWith("install:")) : null;
  if (!t) {
    console.log(`  [${i + 1}s] 没有 install 任务了`);
    break;
  }
  console.log(`  [${i + 1}s] ${t.state} ${t.phase || ""} ${Math.round((t.done / Math.max(t.total, 1)) * 100)}% ${t.error || ""}`);
  if (t.state === "error" || t.state === "done" || t.state === "cancelled") {
    if (t.error) console.log("错误：", t.error);
    break;
  }
}

const versions = await run(`window.__TAURI__.core.invoke("lumen_versions")`);
const hit = Array.isArray(versions) ? versions.find((v) => v.id === ID) : null;
console.log("版本列表里有它吗:", hit ? JSON.stringify({ id: hit.id, ready: hit.ready, missing: hit.missing, sizeMb: hit.sizeMb }) : "没有");
ws.close();
