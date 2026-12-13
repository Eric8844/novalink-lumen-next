/**
 * 插件界面为什么白屏：先问宿主拿到 iframe 地址，再在页面里真去取一次，看它是不是被拦在外面。
 */
import { spawn } from "node:child_process";
import { join } from "node:path";

const PORT = 9343;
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

await sleep(2500);
console.log("asset url:", await evaluate('window.__TAURI__.core.invoke("lumen_plugin_asset", { id: "eric8844.recorder", entry: "ui/home.html" }).catch(e=>"ERR "+e)'));
console.log(
  "fetch:",
  await evaluate(
    'window.__TAURI__.core.invoke("lumen_plugin_asset", { id: "eric8844.recorder", entry: "ui/home.html" }).then(u=>fetch(u).then(r=>r.status+" "+String(r.headers.get("content-type"))).catch(e=>"ERR "+e)).catch(e=>"ERR "+e)'
  )
);
console.log("iframe:", await evaluate('document.querySelector(\'[data-plugin-frame][data-plugin-slot="home"] iframe\')?.src ?? "no iframe"'));
ws.close();
app.kill();
