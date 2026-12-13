/**
 * 启动一个版本，盯着顶部「正在运行」和游戏进程，再点强制关闭。
 * 用法：node scripts/run-watch.mjs [版本 id] [秒数]
 */
import { writeFile } from "node:fs/promises";

const [id = "26.4-rc-1", seconds = "25"] = process.argv.slice(2);
const targets = await (await fetch("http://127.0.0.1:9334/json/list")).json();
const page = targets.filter((t) => t.type === "page")[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const i = ++nextId;
    pending.set(i, resolve);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const evaluate = async (expression) =>
  (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await new Promise((r) => ws.addEventListener("open", r));
await send("Page.enable");

await evaluate(`(() => {
  const q = document.querySelector('#q');
  if (q && q.value) { q.value = ""; q.dispatchEvent(new Event("input", { bubbles: true })); }
  document.querySelector('[data-act="nav"][data-view="versions"]')?.click();
})()`);
await sleep(600);
await evaluate(`document.querySelector('#list-region .row[data-id="' + ${JSON.stringify(id)} + '"] [data-act="launch"]')?.click()`);
await sleep(300);
await evaluate(`document.querySelector('.toast')?.remove()`);

let shot = false;
for (let i = 0; i < Number(seconds) * 2; i++) {
  const state = await evaluate(`(() => {
    const row = document.querySelector('#list-region .row.is-live') || document.querySelector('.running-bar');
    return {
      banner: document.querySelector('.running-bar')?.textContent.replace(/\\s+/g, ' ').trim().slice(0, 60) ?? null,
      live: !!document.querySelector('#list-region .row.is-live'),
      dock: document.querySelector('#dock')?.hidden === false ? document.querySelector('#dock').textContent.replace(/\\s+/g, ' ').trim().slice(0, 60) : null,
      toast: document.querySelector('.toast')?.textContent.trim() ?? null,
      crash: document.querySelector('.crash')?.textContent.replace(/\\s+/g, ' ').trim().slice(0, 80) ?? null,
    };
  })()`);
  if (i % 2 === 0) console.log(`${i / 2}s`, JSON.stringify(state));
  if (!shot && state.live) {
    const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
    await writeFile(`../_shots/run-live.png`, Buffer.from(png.result.data, "base64"));
    shot = true;
  }
  await sleep(500);
}

const pid = await evaluate(`window.__TAURI__.core.invoke("lumen_game_state").then(s => s.pid).catch(() => null)`);
console.log("pid:", pid, "game state:", JSON.stringify(await evaluate(`window.__TAURI__.core.invoke("lumen_game_state")`)));

if (pid) {
  console.log("强制关闭…");
  console.log(JSON.stringify(await evaluate(`window.__TAURI__.core.invoke("lumen_game_kill").catch(e => "ERR " + e)`)));
  await sleep(1500);
  console.log("关掉之后:", JSON.stringify(await evaluate(`window.__TAURI__.core.invoke("lumen_game_state")`)));
  console.log("toast:", await evaluate(`document.querySelector('.toast')?.textContent.trim() ?? '-'`));
  const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  await writeFile(`../_shots/run-killed.png`, Buffer.from(png.result.data, "base64"));
}

ws.close();