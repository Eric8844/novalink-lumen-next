/**
 * 真机验证：从插件商店装一个插件，卡片上要有进度、进度页里要能看到这一条。
 *
 * 安装通常在 1 秒内结束，所以点击之后用 50ms 的间隔连续取样，
 * 记下是否出现过 [data-mprog]、阶段文字是什么、进度页是否列出这一条。
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PORT = 9341;
const EXE = "src-tauri/target/release/novalink-lumen-next.exe";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function targets() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  return res.json();
}

async function evaluate(wsUrl, expression) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  const result = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("evaluate 超时")), 15000);
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== 1) return;
      clearTimeout(timer);
      if (msg.result?.exceptionDetails) reject(new Error(msg.result.exceptionDetails.text));
      else resolve(msg.result?.result?.value);
    });
    ws.send(
      JSON.stringify({
        id: 1,
        method: "Runtime.evaluate",
        params: { expression, returnByValue: true, awaitPromise: true },
      }),
    );
  });
  ws.close();
  return result;
}

const helper = `
(() => {
  const q = (sel) => document.querySelector(sel);
  const qa = (sel) => Array.from(document.querySelectorAll(sel));
  return {
    click: (sel) => { const el = q(sel); if (!el) return false; el.click(); return true; },
    clickText: (sel, text) => {
      const el = qa(sel).find((n) => (n.textContent || "").includes(text));
      if (!el) return false; el.click(); return true;
    },
  };
})()
`;

async function main() {
  const save = path.join(process.env.TEMP || ".", "nl-progress");
  fs.mkdirSync(save, { recursive: true });

  const env = { ...process.env };
  env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = `--remote-debugging-port=${PORT}`;
  const app = spawn(path.resolve(EXE), [], { env, detached: false, stdio: "ignore" });
  const fail = (msg) => {
    console.log(`✗ ${msg}`);
    try { app.kill(); } catch {}
    process.exit(1);
  };

  let list = [];
  for (let i = 0; i < 40; i += 1) {
    await sleep(400);
    try {
      list = await targets();
      if (list.some((t) => t.type === "page" && t.url.includes("tauri.localhost"))) break;
    } catch {
      /* 还没起来 */
    }
  }
  const page = list.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
  if (!page) fail("没有找到应用的页面");
  await sleep(1200);

  const ev = (expr) => evaluate(page.webSocketDebuggerUrl, expr);

  if (await ev(`(() => { const b = document.querySelector('[data-act="welcome-close"]'); if (b) b.click(); return true; })()`)) {
    await sleep(400);
  }

  // 1. 进插件页 → 商店
  if (!(await ev(`(() => { const el = document.querySelector('[data-act="nav"][data-view="plugins"]'); if (!el) return false; el.click(); return true; })()`))) {
    fail("找不到「插件」导航");
  }
  await sleep(700);
  await ev(`(() => { const el = document.querySelector('[data-act="plugin-tab"][data-tab="market"]'); if (el) el.click(); return true; })()`);
  await sleep(1200);

  const cards = await ev(`document.querySelectorAll('.mcard').length`);
  console.log(`商店卡片：${cards}`);
  if (!cards) fail("商店没有卡片，没法验证");

  // 2. 点第一个能点的按钮（装过的会显示「重装」，走的还是同一条下载+解包的路）
  const clicked = await ev(`(() => {
    const btn = Array.from(document.querySelectorAll('[data-act="plugin-install"]'))
      .find((b) => !b.disabled);
    if (!btn) return null;
    btn.click();
    return btn.getAttribute('data-repo');
  })()`);
  if (!clicked) fail("商店里没有可点的安装按钮");
  console.log(`开始安装：${clicked}`);

  // 3. 连续取样：卡片上的进度条、进度页
  const seen = [];
  let progSeen = false;
  let phases = new Set();
  let progressPageSeen = false;
  for (let i = 0; i < 60; i += 1) {
    const snap = await ev(`(() => {
      const el = document.querySelector('[data-mprog]');
      return {
        prog: !!el,
        phase: el ? (el.querySelector('.mcard-phase')?.textContent || '') : '',
        width: el ? (el.querySelector('.mcard-bar > span')?.style.width || '') : '',
      };
    })()`);
    if (snap?.prog) {
      progSeen = true;
      if (snap.phase) phases.add(snap.phase);
    }
    seen.push(snap?.width || "-");
    if (i === 6) {
      // 安装还在跑的话，切到进度页看一眼有没有这一条
      await ev(`(() => { const el = document.querySelector('[data-act="nav"][data-view="progress"]'); if (el) el.click(); return true; })()`);
      await sleep(300);
      progressPageSeen = await ev(`(() => {
        const rows = Array.from(document.querySelectorAll('.hist-live-row, .hist-row'));
        return rows.some((r) => (r.textContent || '').includes('安装插件'));
      })()`);
      await ev(`(() => { const el = document.querySelector('[data-act="nav"][data-view="plugins"]'); if (el) el.click(); return true; })()`);
      await sleep(300);
    }
    await sleep(120);
  }

  console.log(`卡片进度条出现过：${progSeen}`);
  console.log(`阶段文字：${[...phases].join(" | ") || "(无)"}`);
  console.log(`进度页出现过「安装插件」：${progressPageSeen}`);

  // 4. 装完之后：卡片变「重装」，历史里有记录
  await sleep(1500);
  await ev(`(() => { const el = document.querySelector('[data-act="nav"][data-view="progress"]'); if (el) el.click(); return true; })()`);
  await sleep(600);
  const hist = await ev(`(() => {
    const rows = Array.from(document.querySelectorAll('.hist-row, .hist-live-row'));
    return rows.filter((r) => (r.textContent || '').includes('安装插件')).length;
  })()`);
  console.log(`进度页里「安装插件」条目：${hist}`);

  await ev(`(() => { const el = document.querySelector('[data-act="nav"][data-view="plugins"]'); if (el) el.click(); return true; })()`);
  await sleep(600);
  const after = await ev(`(() => {
    const card = document.querySelector('[data-mprog]');
    const buttons = Array.from(document.querySelectorAll('[data-act="plugin-install"]')).map((b) => (b.textContent || '').trim());
    return { stuck: !!card, buttons };
  })()`);
  console.log(`装完后还有进度条：${after?.stuck}`, after?.buttons?.slice(0, 6)?.join(","));

  const ok = progSeen && phases.size > 0 && hist >= 1 && !after?.stuck;
  console.log(ok ? "✓ 插件安装进度链路走通" : "✗ 插件安装进度链路不完整");
  try { app.kill(); } catch {}
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
