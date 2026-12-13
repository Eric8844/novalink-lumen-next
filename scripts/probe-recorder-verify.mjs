/**
 * 收尾验证：插件主页卡片到底画成什么样、侧边栏「录制」点开的那一页长什么样。
 *
 *   node scripts/probe-recorder-verify.mjs
 *
 * 截图落在 %TEMP%\nlrec\，按元素裁切，省得整屏里找不着。
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PORT = 9344;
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
  } catch {}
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
const send = (method, params = {}, sessionId) =>
  new Promise((res) => {
    const id = ++nextId;
    pending.set(id, res);
    ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  const bad = r.result?.exceptionDetails;
  if (bad) return `[js error] ${bad.exception?.description || bad.text}`;
  return r.result?.result?.value;
};
const shot = async (name, clip) => {
  const r = await send("Page.captureScreenshot", clip ? { format: "png", clip } : { format: "png" });
  const p = join(SHOTS, `${name}.png`);
  writeFileSync(p, Buffer.from(r.result.data, "base64"));
  return p;
};
/** 把元素滚进视野再截它自己，省得被窗口砍掉一半。 */
const shotOf = async (selector, name) => {
  const rect = await evaluate(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)}); if(!e) return null; e.scrollIntoView({block:"center"}); const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height};})()`
  );
  if (!rect) return "missing";
  await sleep(600);
  const again = await evaluate(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)}); const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height};})()`
  );
  const clip = { x: Math.max(0, again.x), y: Math.max(0, again.y), width: again.width, height: again.height, scale: 1 };
  return shot(name, clip);
};

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
await sleep(3000);

console.log("nav home:", await evaluate('(()=>{const b=document.querySelector(\'[data-act="nav"][data-view="home"]\'); if(!b) return "missing"; b.click(); return "ok";})()'));
await sleep(2500);

const host = `[data-plugin-frame][data-plugin-slot="home"]`;
console.log("slots html length:", await evaluate(`document.querySelector('[data-block="plugslots"]')?.innerHTML?.length ?? -1`));
console.log("toasts:", await evaluate('Array.from(document.querySelectorAll(".set-toast, .toast")).map(e=>e.textContent.trim()).join(" | ").slice(0,300)'));
console.log("iframe src:", await evaluate(`document.querySelector('${host} iframe')?.src ?? "no iframe"`));
console.log("card text:", await evaluate(`document.querySelector('${host}')?.parentElement?.parentElement?.textContent?.replace(/\\s+/g," ").trim().slice(0,200) ?? "missing"`));
console.log("home builtin card:", await evaluate('document.querySelector(\'[data-block="recorder-home"]\')?.textContent?.replace(/\\s+/g," ").trim().slice(0,120) ?? "gone"'));
console.log("card shot:", await shotOf(host, "v1-home-plugin-card"));

console.log("nav plugin page:", await evaluate(`(()=>{const b=document.querySelector('[data-act="plugin-nav"][data-plugin="${PLUGIN}"]'); if(!b) return "missing"; b.click(); return "ok";})()`));
await sleep(3000);
console.log("page iframe src:", await evaluate('document.querySelector(\'[data-plugin-frame]\')?.querySelector("iframe")?.src ?? "no iframe"'));
console.log("sidebar on:", await evaluate(`document.querySelector('[data-act="plugin-nav"][data-plugin="${PLUGIN}"]')?.className ?? ""`));
console.log("page shot:", await shot("v2-plugin-page"));

// 直接进插件页的 iframe 里调一遍宿主方法，比猜按钮坐标可靠
await send("Target.setDiscoverTargets", { discover: true });
await sleep(500);
const allTargets = (await send("Target.getTargets")).result.targetInfos;
const pluginTarget = allTargets.find((t) => t.url.includes("plugins") && t.url.includes("page.html"));
if (pluginTarget) {
  const { sessionId } = (await send("Target.attachToTarget", { targetId: pluginTarget.targetId, flatten: true })).result;
  const inPlugin = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
    const bad = r.result?.exceptionDetails;
    if (bad) return `[js error] ${bad.exception?.description || bad.text}`;
    return r.result?.result?.value;
  };
  await sleep(600);
  console.log("插件页标题:", await inPlugin("document.title"));
  console.log(
    "插件页 record.state:",
    JSON.stringify(
      await inPlugin(
        `window.lumen.call("record.state").then(v=>({playing:v.state.playing,recording:v.state.recording,audio:v.settings.audio,devices:v.devices})).catch(e=>({error:String(e.message||e)}))`,
      ),
    ),
  );
  console.log(
    "插件页 record.start(无游戏):",
    JSON.stringify(
      await inPlugin(`window.lumen.call("record.start",{audio:"system",fps:60}).then(()=>"ok").catch(e=>String(e.message||e))`),
    ),
  );
  console.log(
    "插件页 record.stop(没在录):",
    JSON.stringify(await inPlugin(`window.lumen.call("record.stop").then(()=>"ok").catch(e=>String(e.message||e))`)),
  );
  await sleep(900);
  console.log("插件页问题行:", await inPlugin(`document.querySelector(".problem")?.textContent?.trim() ?? "(无)"`));
  const r2 = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(SHOTS, "v5-plugin-after-calls.png"), Buffer.from(r2.result.data, "base64"));
} else {
  console.log("插件页 iframe 不在 target 列表里：", allTargets.map((t) => `${t.type} ${t.url.slice(0, 60)}`).join(" / "));
}

// 在插件页里点一次「开始录制」：没有游戏在跑，应该看到一句能读懂的话，而不是白屏或英文报错
const frameRect = await evaluate(
  `(()=>{const f=document.querySelector('[data-plugin-frame][data-plugin-slot="page"] iframe') || document.querySelector('.plugin-page-host iframe'); if(!f) return null; const r=f.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height};})()`
);
if (frameRect) {
  const x = Math.round(frameRect.x + frameRect.w - 62);
  const y = Math.round(frameRect.y + 42);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  await sleep(2500);
  console.log("click at:", x, y);
  console.log("page shot after start:", await shot("v4-plugin-start"));
} else {
  console.log("click: 没找到插件页 iframe");
}
console.log("full shot:", await shot("v3-full"));

console.log("shots in:", SHOTS);
ws.close();
app.kill();
