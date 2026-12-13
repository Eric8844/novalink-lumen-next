// 观察横向菜单底板的起始位置：点一次分栏，按帧采样底板相对菜单条的左偏移
import { spawn } from "node:child_process";
import path from "node:path";

const EXE = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const PORT = 9352;
const app = spawn(EXE, [], {
  stdio: "ignore",
  cwd: process.cwd(),
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
});
process.on("exit", () => { try { app.kill(); } catch {} });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findTarget() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
      if (page) return page;
    } catch {}
    await sleep(500);
  }
  throw new Error("没等到窗口");
}

const target = await findTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (e) => {
  const msg = JSON.parse(e.data);
  const slot = waiting.get(msg.id);
  if (!slot) return;
  waiting.delete(msg.id);
  if (msg.result?.exceptionDetails) slot.reject(new Error(msg.result.exceptionDetails.text));
  else slot.resolve(msg.result?.result?.value);
});
function evaluate(expr) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: expr, returnByValue: true, awaitPromise: true } }));
  });
}
async function waitFor(expr, timeout = 60000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(expr)) return;
    await sleep(250);
  }
  throw new Error("等不到 " + expr);
}

await waitFor("!!document.querySelector('[data-act=\"nav\"]')");
await sleep(700);
await evaluate(`(() => { const b = document.querySelector('.welcome-close'); if (b) b.click(); return true; })()`);
await sleep(300);
await evaluate(`(() => { document.querySelector('[data-act="nav"][data-view="install"]').click(); return true; })()`);
await waitFor("!!document.querySelector('.mtabs .tabs-ind')");
await sleep(900);

const result = await evaluate(`(async () => {
  const tabs = [...document.querySelectorAll('.mtabs .mtab')];
  const goal = tabs.find((t) => t.textContent.includes('光影')) ?? tabs[tabs.length - 1];
  const goalLeftAt = (() => { const bar = document.querySelector('.mtabs').getBoundingClientRect(); return Math.round(goal.getBoundingClientRect().left - bar.left); })();
  goal.click();
  const samples = [];
  const started = performance.now();
  while (performance.now() - started < 400) {
    const bar = document.querySelector('.mtabs')?.getBoundingClientRect();
    const ink = document.querySelector('.mtabs .tabs-ind')?.getBoundingClientRect();
    samples.push({
      t: Math.round(performance.now() - started),
      off: bar && ink ? Math.round(ink.left - bar.left) : null,
      w: ink ? Math.round(ink.width) : null,
    });
    await new Promise((res) => requestAnimationFrame(res));
  }
  return { goalLeftAt, samples };
})()`);

console.log("目标偏移：", result.goalLeftAt, "px");
console.log("采样：", result.samples.map((s) => `${s.t}ms:${s.off}/${s.w}`).join("  "));
ws.close();
try { app.kill(); } catch {}
process.exit(0);
