/**
 * 拍两张交付截图：深色下载页（看筛选胶囊与控件），以及译文简介（看标题/列表都还在）。
 */
import { spawn } from "node:child_process";
import { writeFileSync, copyFileSync } from "node:fs";
import { join } from "node:path";

const PORT = 9348;
const ROOT = "E:\\NovaLink 软件系列\\novalink-lumen-next";
const out = join(ROOT, "docs");
const app = spawn(join(ROOT, "src-tauri", "target", "release", "novalink-lumen-next.exe"), [], {
  stdio: "ignore",
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function attach() {
  for (let i = 0; i < 50; i++) {
    let target = null;
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      target = list.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
    } catch {
      /* 等窗口 */
    }
    if (target) {
      const ws = new WebSocket(target.webSocketDebuggerUrl);
      const pending = new Map();
      let id = 0;
      ws.addEventListener("message", (ev) => {
        const m = JSON.parse(ev.data);
        if (m.id && pending.has(m.id)) {
          pending.get(m.id)(m);
          pending.delete(m.id);
        }
      });
      const send = (method, params = {}) =>
        new Promise((res) => {
          const n = ++id;
          pending.set(n, res);
          ws.send(JSON.stringify({ id: n, method, params }));
        });
      const evaluate = async (expression) => {
        const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
        if (r.error) throw new Error(r.error.message);
        return r.result?.result?.value;
      };
      await new Promise((r) => ws.addEventListener("open", r));
      await send("Runtime.enable");
      await send("Page.enable");
      await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
      for (let t = 0; t < 20; t++) {
        const ready = await evaluate(`document.readyState === "complete" && !!document.querySelector(".shell, .panel")`).catch(() => false);
        if (ready) return { send, evaluate, close: () => ws.close() };
        await sleep(300);
      }
      ws.close();
    }
    await sleep(400);
  }
  throw new Error("连不上编辑器窗口");
}

const { send, evaluate, close } = await attach();
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  const p = join(process.env.TEMP, `${name}.png`);
  writeFileSync(p, Buffer.from(r.result.data, "base64"));
  return p;
};
/** 点一个元素：界面块可能正在被替换，找不到就等一会儿再点 */
async function click(selector, tries = 14) {
  for (let i = 0; i < tries; i++) {
    const ok = await evaluate(
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`,
    ).catch(() => false);
    if (ok) return true;
    await sleep(250);
  }
  return false;
}
async function waitFor(expression, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await evaluate(expression).catch(() => false)) return true;
    await sleep(250);
  }
  return false;
}
const closeViewer = async () => {
  await click(".viewer-x", 2);
  await sleep(250);
};
await sleep(1500);

/* 1) 深色下载页 */
await click('[data-act="nav"][data-view="settings"]');
await sleep(600);
await click('[data-act="set-tab"][data-tab="look"]');
await sleep(500);
console.log("切深色:", await click('[data-act="theme"][data-theme-id="dark"]'));
await sleep(800);
await click('[data-act="nav"][data-view="install"]');
await sleep(700);
await click('[data-act="dl-tab"][data-tab="mod"]');
await waitFor(`document.querySelectorAll(".rcards .rcard").length > 0`, 30000);
await sleep(900);
await closeViewer();
const dark = await shot("shot-dark-download");
copyFileSync(dark, join(out, "preview-dark-download.png"));
console.log("深色下载页:", dark);

/* 2) 回浅色，开一份模组、翻译简介 */
await click('[data-act="nav"][data-view="settings"]');
await sleep(600);
await click('[data-act="set-tab"][data-tab="look"]');
await sleep(500);
await click('[data-act="theme"][data-theme-id="light"]');
await sleep(700);
await click('[data-act="nav"][data-view="install"]');
await sleep(800);
await click('[data-act="dl-tab"][data-tab="mod"]');
await waitFor(`document.querySelectorAll(".rcards .rcard").length > 0`, 30000);
await sleep(700);
let opened = false;
for (let i = 0; i < 5 && !opened; i++) {
  await click(".rcards .rcard");
  opened = await waitFor(`!!document.querySelector("#res-layer .res-desc-body")`, 4000);
}
await sleep(1500);
await closeViewer();
await click('[data-act="translate-desc"]');
await waitFor(`/[\\u4e00-\\u9fa5]/.test(document.querySelector("#res-layer .res-desc-body")?.textContent || "")`, 45000);
await sleep(1000);
await closeViewer();
// 滚到简介那块，让标题、列表和正文同时入镜
await evaluate(`(() => {
  const body = document.querySelector("#res-layer .res-desc-body");
  if (body) body.scrollIntoView({ block: "start" });
})()`);
await sleep(700);
const zh = await shot("shot-desc-zh");
copyFileSync(zh, join(out, "preview-desc-zh.png"));
console.log("译文简介:", zh);

close();
app.kill();
process.exit(0);
