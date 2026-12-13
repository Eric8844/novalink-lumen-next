/**
 * 真机验证：插件市场能不能搜到「游戏录制」、能不能一键装上、装完的界面是不是活的。
 *
 *   node scripts/probe-recorder-plugin.mjs
 *
 * 截图落在 %TEMP%\nlrec\。只连本地已经构建好的 exe，不碰打包流程。
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PORT = 9341;
const PLUGIN = "eric8844.recorder";
const ROOT = "E:\\NovaLink 软件系列\\novalink-lumen-next";
const SHOTS = join(process.env.TEMP || ".", "nlrec");
const exe = join(ROOT, "src-tauri", "target", "release", "novalink-lumen-next.exe");

mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const app = spawn(exe, [], {
  stdio: "ignore",
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
});

let target = null;
for (let i = 0; i < 100; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    target = list.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
    if (target) break;
  } catch {
    /* 窗口还没起来 */
  }
  await sleep(300);
}
if (!target) {
  console.error("没连上窗口");
  app.kill();
  process.exit(1);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.readyState === WebSocket.OPEN ? r() : ws.addEventListener("open", r, { once: true })));
const pending = new Map();
let nextId = 0;
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((res) => {
    const id = ++nextId;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });

const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  const bad = r.result?.exceptionDetails;
  if (bad) return `[js error] ${bad.exception?.description || bad.text}`;
  return r.result?.result?.value;
};
const click = (sel) => evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return "missing"; e.click(); return "ok";})()`);
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  const p = join(SHOTS, `${name}.png`);
  writeFileSync(p, Buffer.from(r.result.data, "base64"));
  return p;
};
const waitFor = async (expression, ms = 20000, step = 400) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await evaluate(expression)) return true;
    await sleep(step);
  }
  return false;
};

/** 把子 iframe 的正文读出来：宿主页面跨域拿不到，但 CDP 能给它开一个隔离世界。 */
const frames = async () => {
  const tree = await send("Page.getFrameTree");
  const walk = (node, out = []) => {
    out.push(node.frame);
    for (const child of node.childFrames || []) walk(child, out);
    return out;
  };
  return walk(tree.result.frameTree);
};
const frameText = async (match) => {
  const frame = (await frames()).find((f) => f.url && f.url.includes(match));
  if (!frame) return `[没有这个 frame][${(await frames()).map((f) => f.url).join(" , ")}]`;
  const world = await send("Page.createIsolatedWorld", { frameId: frame.id, worldName: "probe" });
  const contextId = world.result?.executionContextId;
  if (!contextId) return "[开不了隔离世界]";
  const r = await send("Runtime.evaluate", {
    expression: "document.body ? document.body.innerText.replace(/\\s+/g,' ').trim().slice(0,400) : '[没 body]'",
    contextId,
    returnByValue: true,
  });
  return r.result?.result?.value ?? "[读不到]";
};

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
await sleep(2500);

console.log("== 1. 插件市场 ==");
console.log("nav:", await click('[data-act="nav"][data-view="plugins"]'));
await sleep(800);
const tabbed = await click('[data-act="plugin-tab"][data-tab="market"]');
if (tabbed === "ok") await sleep(500);
const loaded = await waitFor('document.querySelectorAll(".pcard:not(.pcard-skel)").length > 0', 30000);
console.log("cards loaded:", loaded);
console.log("cards:", await evaluate('document.querySelectorAll(".pcard:not(.pcard-skel)").length'));
console.log("error:", await evaluate('document.querySelector(".plug-empty")?.textContent?.replace(/\\s+/g," ").trim().slice(0,160) ?? ""'));
console.log(
  "ours:",
  await evaluate(`(()=>{const b=document.querySelector('[data-act="plugin-install"][data-id="${PLUGIN}"]'); if(!b) return "missing"; return b.closest(".pcard").textContent.replace(/\\s+/g," ").trim().slice(0,160);})()`)
);
console.log("shot market:", await shot("r1-market"));

console.log("== 2. 一键安装 ==");
const bridge = await send("Runtime.evaluate", {
  expression: `(()=>{const b=document.querySelector('[data-act="plugin-install"][data-id="${PLUGIN}"]'); b.click(); return "clicked";})()`,
  returnByValue: true,
});
console.log("install click:", bridge.result?.result?.value ?? bridge.result?.exceptionDetails?.text);
const installed = await waitFor(
  `!!document.querySelector('[data-act="plugin-remove"][data-id="${PLUGIN}"]') || /装好|已装|already/i.test(document.querySelector(".set-toast, .toast")?.textContent || "")`,
  90000,
  1000
);
console.log("installed:", installed);
console.log("toast:", await evaluate('document.querySelector(".set-toast, .toast")?.textContent?.replace(/\\s+/g," ").trim() ?? ""'));

await click('[data-act="plugin-tab"][data-tab="manage"]');
await sleep(1500);
console.log(
  "manage row:",
  await evaluate(`(()=>{const r=document.querySelector('[data-act="plugin-remove"][data-id="${PLUGIN}"]')?.closest(".prow"); return r ? r.textContent.replace(/\\s+/g," ").trim().slice(0,180) : "missing";})()`)
);
console.log("shot manage:", await shot("r2-manage"));

console.log("== 3. 插件自己的页面 ==");
const opened = await evaluate(`(()=>{const b=document.querySelector('[data-act="plugin-open"][data-id="${PLUGIN}"]'); if(!b) return "missing"; b.click(); return "ok";})()`);
console.log("open:", opened);
await sleep(3500);
console.log("page frames:", (await frames()).map((f) => f.url).join(" , "));
console.log("page frame text:", await frameText("page.html"));
console.log("shot page:", await shot("r3-plugin-page"));

console.log("== 4. 主页卡片 ==");
console.log("home nav:", await click('[data-act="nav"][data-view="home"]'));
await sleep(3000);
console.log(
  "home slot:",
  await evaluate(`(()=>{const f=document.querySelector('[data-plugin-frame][data-plugin-slot="home"]') || document.querySelectorAll('[data-plugin-frame]'); return f && f.length !== undefined ? Array.from(f).map(x=>x.dataset.pluginId+":"+!!x.querySelector("iframe")).join(",") : (f ? f.dataset.pluginId+":"+!!f.querySelector("iframe") : "missing");})()`)
);
console.log("home frame text:", await frameText("home.html"));
console.log("shot home:", await shot("r4-home-card"));

console.log("== 5. 启动器自己的录制设置 ==");
console.log("settings nav:", await click('[data-act="nav"][data-view="settings"]'));
await sleep(1500);
console.log(
  "game tab:",
  await evaluate('(()=>{const b=Array.from(document.querySelectorAll(\'[data-act="set-tab"]\')).find(x=>x.dataset.tab==="game"); if(!b) return "missing"; b.click(); return "ok";})()')
);
await sleep(1500);
console.log(
  "recorder card:",
  await evaluate(`(()=>{const c=document.querySelector('[data-block="recorder"]'); return c ? c.textContent.replace(/\\s+/g," ").trim().slice(0,420) : "missing";})()`)
);
console.log("audio chips:", await evaluate('document.querySelectorAll(\'[data-act="rec-audio"]\').length'));
console.log("shot settings:", await shot("r5-settings"));

console.log("shots in:", SHOTS);
ws.close();
app.kill();
