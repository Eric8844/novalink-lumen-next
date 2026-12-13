// 真机验证：切账号 / 打开应用时皮肤有没有真的从服务器拉下来并贴到人物模型上
const PORT = process.env.CDP_PORT || "9336";

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === "page" && t.url.includes("5174")) || targets.find((t) => t.type === "page");
if (!page) throw new Error("没找到页面");

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  if (ws.readyState === WebSocket.OPEN) return resolve();
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});

let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  const done = waiting.get(msg.id);
  if (done) {
    waiting.delete(msg.id);
    done(msg);
  }
});
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
  return r.result?.result?.value;
}

const out = {};
out.before = await evaluate(`(async () => {
  const env = await window.__TAURI__.core.invoke("lumen_env");
  const a = env.account;
  const parts = [...document.querySelectorAll(".avatar-stage i.face")].slice(0, 1);
  const bg = parts[0] ? parts[0].style.backgroundImage : "";
  return {
    kind: a ? a.kind : null,
    name: a ? a.name : null,
    skinBytes: a && a.skin ? a.skin.length : 0,
    slim: a ? a.slim : null,
    modelHasImage: /data:image\\/png/.test(bg),
  };
})()`);

const t0 = Date.now();
out.refreshed = await evaluate(`(async () => {
  const env = await window.__TAURI__.core.invoke("lumen_account_refresh_skin", { id: null });
  const a = env.account;
  return { kind: a ? a.kind : null, name: a ? a.name : null, skinBytes: a && a.skin ? a.skin.length : 0, slim: a ? a.slim : null };
})()`);
out.refreshMs = Date.now() - t0;

await new Promise((r) => setTimeout(r, 800));
out.after = await evaluate(`(() => {
  const parts = [...document.querySelectorAll(".avatar-stage i.face")];
  const bg = parts[0] ? parts[0].style.backgroundImage : "";
  const m = bg.match(/base64,([A-Za-z0-9+/=]{40})/);
  return { parts: parts.length, modelHasImage: /data:image\\/png/.test(bg), sample: m ? m[1].slice(0, 24) : "" };
})()`);

console.log(JSON.stringify(out, null, 2));
ws.close();
