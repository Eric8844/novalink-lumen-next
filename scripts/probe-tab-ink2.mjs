// 设置页与插件页的横向菜单：切换时底板应当从上一栏滑过去
import { spawn } from "node:child_process";
import path from "node:path";

const EXE = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const PORT = 9353;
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

async function sample(barSel, tabText, label) {
  await waitFor(`!!document.querySelector('${barSel} .tabs-ind')`);
  await sleep(700);
  const r = await evaluate(`(async () => {
    const tabs = [...document.querySelectorAll('${barSel} .mtab, ${barSel} .set-tab, ${barSel} .plug-tab')];
    const goal = tabs.find((t) => t.textContent.includes('${tabText}'));
    if (!goal) return { error: '找不到 ' + '${tabText}' };
    const bar0 = document.querySelector('${barSel}').getBoundingClientRect();
    const goalLeft = Math.round(goal.getBoundingClientRect().left - bar0.left);
    goal.click();
    const samples = [];
    const started = performance.now();
    while (performance.now() - started < 300) {
      const bar = document.querySelector('${barSel}')?.getBoundingClientRect();
      const ink = document.querySelector('${barSel} .tabs-ind')?.getBoundingClientRect();
      samples.push(bar && ink ? Math.round(ink.left - bar.left) : null);
      await new Promise((res) => requestAnimationFrame(res));
    }
    return { goalLeft, samples };
  })()`);
  console.log(`\n[${label}] 目标偏移 ${r.goalLeft}px，前 12 帧：`, JSON.stringify(r.samples.slice(0, 12)));
}

await waitFor("!!document.querySelector('[data-act=\"nav\"]')");
await sleep(700);
await evaluate(`(() => { const b = document.querySelector('.welcome-close'); if (b) b.click(); return true; })()`);
await sleep(300);

await evaluate(`(() => { document.querySelector('[data-act="nav"][data-view="settings"]').click(); return true; })()`);
await sample(".set-tabs", "账号", "设置：通用 → 账号");

await evaluate(`(() => { document.querySelector('[data-act="nav"][data-view="plugins"]').click(); return true; })()`);
await sample(".plug-tabs", "日志", "插件：商店 → 日志");

ws.close();
try { app.kill(); } catch {}
process.exit(0);
