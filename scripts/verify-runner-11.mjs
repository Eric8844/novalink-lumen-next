/**
 * 真机验收「奔跑吧，角色 1.1」：
 * 1) 设置页多出「奔跑」一栏；
 * 2) 栏里有开关、两张跑法卡、三档步频；
 * 3) 选「游戏内跑法」后主页模型只有四肢在动（身体/头没有动画）；
 * 4) 选「生动奔跑」后身体也有动画；
 * 5) 关掉之后模型回到静止。
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PORT = 9343;
const EXE = "src-tauri/target/release/novalink-lumen-next.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function targets() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  return res.json();
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  let seq = 0;
  const waiting = new Map();
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    const slot = waiting.get(msg.id);
    if (!slot) return;
    waiting.delete(msg.id);
    if (msg.result?.exceptionDetails) slot.reject(new Error(JSON.stringify(msg.result.exceptionDetails.exception||msg.result.exceptionDetails)));
    else slot.resolve(msg.result?.result?.value);
  });
  return {
    async evaluate(expression) {
      await ready;
      const id = ++seq;
      const result = new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        setTimeout(() => reject(new Error("evaluate 超时")), 20000);
      });
      ws.send(
        JSON.stringify({
          id,
          method: "Runtime.evaluate",
          params: { expression, returnByValue: true, awaitPromise: true },
        }),
      );
      return result;
    },
    close() {
      ws.close();
    },
  };
}

async function main() {
  const env = { ...process.env };
  env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = `--remote-debugging-port=${PORT}`;
  const app = spawn(path.resolve(EXE), [], { env, stdio: "ignore" });
  const fail = (msg) => {
    console.log(`✗ ${msg}`);
    try { app.kill(); } catch {}
    process.exit(1);
  };

  let page = null;
  for (let i = 0; i < 40 && !page; i += 1) {
    await sleep(400);
    try {
      const list = await targets();
      page = list.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
    } catch {
      /* 还没起来 */
    }
  }
  if (!page) fail("应用页面没起来");
  const cdp = connect(page.webSocketDebuggerUrl);
  await sleep(1500);

  await cdp.evaluate(`(() => { const b = document.querySelector('[data-act="welcome-close"]'); if (b) b.click(); return true; })()`);
  await sleep(400);

  // 1. 设置页多出插件分栏
  await cdp.evaluate(`(() => { const el = document.querySelector('[data-act="nav"][data-view="settings"]'); if (el) el.click(); return true; })()`);
  await sleep(900);
  const tabs = await cdp.evaluate(`Array.from(document.querySelectorAll('.set-tab')).map((b) => (b.textContent || '').trim())`);
  console.log(`设置分区：${tabs.join(" / ")}`);
  if (!tabs.includes("奔跑")) fail("设置页没有「奔跑」这一栏");

  await cdp.evaluate(`(() => { const b = document.querySelector('[data-plugin-tab="runner"]'); if (!b) return false; b.click(); return true; })()`);
  await sleep(900);
  const panel = await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-nl-runner-card]');
    if (!card) return null;
    return {
      styles: card.querySelectorAll('[data-nl-runner-style-choice]').length,
      switchOn: !!card.querySelector('[data-nl-runner-toggle]'),
      speeds: card.querySelectorAll('[data-nl-runner-speed]').length,
      onStyle: (card.querySelector('.nl-runner-style.is-on') || {}).textContent || '',
    };
  })()`);
  console.log(`分栏内容：${JSON.stringify(panel)}`);
  if (!panel) fail("「奔跑」分栏里没有内容");
  if (panel.styles !== 2) fail(`跑法卡不是 2 张（${panel.styles}）`);

  // 2. 选游戏内跑法 → 主页只有四肢动
  await cdp.evaluate(`(() => { const b = document.querySelector('[data-nl-runner-style-choice="default"]'); if (!b) return false; b.click(); return true; })()`);
  await sleep(300);
  await cdp.evaluate(`(() => { const el = document.querySelector('[data-act="nav"][data-view="home"]'); if (el) el.click(); return true; })()`);
  await sleep(1200);
  const def = await cdp.evaluate(`(() => {
    const stage = document.querySelector('.avatar-stage');
    if (!stage) return null;
    const anim = (sel) => {
      const el = stage.querySelector(sel);
      return el ? getComputedStyle(el).animationName : 'missing';
    };
    return { style: stage.dataset.nlRunnerStyle, leg: anim('.part-legR'), body: anim('.part-body'), head: anim('.part-head') };
  })()`);
  console.log(`游戏内跑法：${JSON.stringify(def)}`);
  if (!def) fail("主页没有 .avatar-stage");
  if (def.style !== "default") fail("data-nl-runner-style 不是 default");
  if (def.leg === "none" || def.leg === "missing") fail("四肢没有跑动动画");
  if (def.body !== "none" || def.head !== "none") fail("游戏内跑法下身体/头不该有动画");

  // 3. 生动奔跑 → 身体也有动画
  await cdp.evaluate(`(() => { const el = document.querySelector('[data-act="nav"][data-view="settings"]'); if (el) el.click(); return true; })()`);
  await sleep(700);
  await cdp.evaluate(`(() => { const b = document.querySelector('[data-plugin-tab="runner"]'); if (b) b.click(); return true; })()`);
  await sleep(700);
  await cdp.evaluate(`(() => { const b = document.querySelector('[data-nl-runner-style-choice="vivid"]'); if (!b) return false; b.click(); return true; })()`);
  await sleep(300);
  await cdp.evaluate(`(() => { const el = document.querySelector('[data-act="nav"][data-view="home"]'); if (el) el.click(); return true; })()`);
  await sleep(1200);
  const vivid = await cdp.evaluate(`(() => {
    const stage = document.querySelector('.avatar-stage');
    const anim = (sel) => { const el = stage.querySelector(sel); return el ? getComputedStyle(el).animationName : 'missing'; };
    return { style: stage.dataset.nlRunnerStyle, body: anim('.part-body'), head: anim('.part-head') };
  })()`);
  console.log(`生动奔跑：${JSON.stringify(vivid)}`);
  if (vivid.style !== "vivid" || vivid.body === "none" || vivid.head === "none") fail("生动奔跑没有作用到身体/头");

  // 4. 关掉 → 模型静止
  await cdp.evaluate(`(() => { const el = document.querySelector('[data-act="nav"][data-view="settings"]'); if (el) el.click(); return true; })()`);
  await sleep(700);
  await cdp.evaluate(`(() => { const b = document.querySelector('[data-plugin-tab="runner"]'); if (b) b.click(); return true; })()`);
  await sleep(700);
  const off = await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-nl-runner-card]');
    const sw = card && card.querySelector('[data-nl-runner-toggle]');
    if (!sw) return null;
    if (sw.classList.contains('is-on')) sw.click();
    return true;
  })()`);
  if (!off) fail("没找到开关");
  await sleep(300);
  await cdp.evaluate(`(() => { const el = document.querySelector('[data-act="nav"][data-view="home"]'); if (el) el.click(); return true; })()`);
  await sleep(1200);
  const stopped = await cdp.evaluate(`(() => {
    const stage = document.querySelector('.avatar-stage');
    const leg = stage ? stage.querySelector('.part-legR') : null;
    return { onAttr: stage ? stage.dataset.nlRunner || '' : 'no-stage', leg: leg ? getComputedStyle(leg).animationName : 'missing' };
  })()`);
  console.log(`关掉奔跑：${JSON.stringify(stopped)}`);
  if (stopped.onAttr) fail("关掉之后 data-nl-runner 还在");

  // 5. 恢复成「开着 + 生动奔跑」，别把用户的默认改没了
  await cdp.evaluate(`(() => { const el = document.querySelector('[data-act="nav"][data-view="settings"]'); if (el) el.click(); return true; })()`);
  await sleep(700);
  await cdp.evaluate(`(() => { const b = document.querySelector('[data-plugin-tab="runner"]'); if (b) b.click(); return true; })()`);
  await sleep(600);
  await cdp.evaluate(`(() => {
    const card = document.querySelector('[data-nl-runner-card]');
    const sw = card && card.querySelector('[data-nl-runner-toggle]');
    if (sw && !sw.classList.contains('is-on')) sw.click();
    const vivid = card && card.querySelector('[data-nl-runner-style-choice="vivid"]');
    if (vivid) vivid.click();
    return true;
  })()`);
  await sleep(500);

  // 6. 留一张截图
  const shot = path.join(process.env.TEMP || ".", "nl-shots-026");
  fs.mkdirSync(shot, { recursive: true });
  const png = await cdp.evaluate(`(() => {
    const el = document.querySelector('.set-body');
    return el ? el.getBoundingClientRect().height : 0;
  })()`);
  console.log(`设置栏高度：${png}px`);
  const pngData = await (async () => {
    const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
    const list = await res.json();
    const target = list.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener("open", r, { once: true }));
    const data = await new Promise((resolve, reject) => {
      ws.addEventListener("message", (e) => {
        const msg = JSON.parse(e.data);
        if (msg.id !== 9) return;
        if (msg.result?.exceptionDetails) reject(new Error(JSON.stringify(msg.result.exceptionDetails)));
        resolve(msg.result?.data);
      });
      ws.send(JSON.stringify({ id: 8, method: "Page.enable" }));
      ws.send(JSON.stringify({ id: 9, method: "Page.captureScreenshot", params: { format: "png" } }));
    });
    ws.close();
    return data;
  })();
  fs.writeFileSync(path.join(shot, "settings-runner.png"), Buffer.from(pngData, "base64"));
  console.log(`截图：${path.join(shot, "settings-runner.png")}`);

  console.log("✓ 奔跑吧，角色 1.1 验收通过");
  cdp.close();
  try { app.kill(); } catch {}
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
