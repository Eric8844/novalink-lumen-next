/**
 * 追一下插件卡片为什么没挂上 iframe：直接看容器里到底被写成了什么，顺便试试 plugin_asset。
 */
import { spawn } from "node:child_process";
import { join } from "node:path";

const PORT = 9342;
const PLUGIN = "eric8844.recorder";
const ROOT = "E:\\NovaLink 软件系列\\novalink-lumen-next";
const exe = join(ROOT, "src-tauri", "target", "release", "novalink-lumen-next.exe");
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

await send("Page.enable");
await send("Runtime.enable");
await sleep(2500);

console.log(
  "asset:",
  await evaluate(`window.__TAURI__.core.invoke("lumen_plugin_asset", { id: ${JSON.stringify(PLUGIN)}, entry: "ui/home.html" }).then(v=>String(v)).catch(e=>"ERR "+e)`)
);
console.log(
  "host text:",
  await evaluate('document.querySelector(\'[data-plugin-frame][data-plugin-slot="home"]\')?.textContent?.trim().slice(0,200) ?? "missing"')
);
console.log(
  "host html:",
  await evaluate('document.querySelector(\'[data-plugin-frame][data-plugin-slot="home"]\')?.outerHTML?.slice(0,300) ?? "missing"')
);
console.log("frames:", await evaluate('document.querySelectorAll("[data-plugin-frame]").length'));
console.log("iframe count:", await evaluate('document.querySelectorAll("iframe").length'));
console.log(
  "asset:",
  await evaluate(`window.__TAURI__.core.invoke("plugin_asset", { pluginId: ${JSON.stringify(PLUGIN)}, path: "ui/home.html" }).then(v=>String(v)).catch(e=>"ERR "+e)`)
);
console.log(
  "slots html:",
  await evaluate('document.querySelector(\'[data-block="plugslots"]\')?.innerHTML?.slice(0, 700) ?? "missing"')
);
console.log("toasts:", await evaluate('Array.from(document.querySelectorAll(".set-toast, .toast, .plug-note")).map(e=>e.textContent.trim()).join(" | ").slice(0,400)'));
console.log("manage rows:", await evaluate('Array.from(document.querySelectorAll(".prow")).map(r=>r.textContent.replace(/\\s+/g," ").trim().slice(0,90)).join(" || ")'));

console.log("== 设置 → 游戏 tab 里的录制卡片 ==");
await evaluate('document.querySelector(\'[data-act="nav"][data-view="settings"]\').click()');
await sleep(1200);
console.log(
  "tabs:",
  await evaluate('Array.from(document.querySelectorAll("[data-act=\\"set-tab\\"]")).map(b=>b.dataset.tab+":"+b.textContent.trim()).join(",")')
);
await evaluate('(()=>{const b=Array.from(document.querySelectorAll("[data-act=\\"set-tab\\"]")).find(x=>x.dataset.tab==="game"); if(b) b.click(); return !!b;})()');
await sleep(1200);
console.log("recorder card:", await evaluate('document.querySelector(\'[data-block="recorder"]\')?.textContent?.replace(/\\s+/g," ").trim().slice(0,500) ?? "missing"'));
console.log("audio chips:", await evaluate('document.querySelectorAll(\'[data-act="rec-audio"]\').length'));

ws.close();
app.kill();
