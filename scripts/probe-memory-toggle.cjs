// 临时探针：点一下内存「自动」开关，看 DOM、配置文件和提示到底怎么变
const fs = require("fs");
const path = require("path");

const SETTINGS = path.join(__dirname, "..", "src-tauri", "target", "release", "userdata", "settings.json");

function get(p) {
  return new Promise((resolve, reject) => {
    const req = require("http").get({ host: "127.0.0.1", port: 9335, path: p }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve(body));
    });
    req.on("error", reject);
  });
}

async function main() {
  const list = JSON.parse(await get("/json/list"));
  const page = list.find((t) => t.type === "page" && /tauri\.localhost/.test(t.url));
  if (!page) throw new Error("没连上应用页面");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  const send = (method, params) =>
    new Promise((resolve) => {
      const n = ++id;
      pending.set(n, resolve);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    return r.result?.result?.value;
  };

  if (!(await ev(`Boolean(document.querySelector('[data-act="memory-auto"]'))`))) {
    await ev(`document.querySelector('[data-act="nav"][data-view="settings"]')?.click(); true`);
    await new Promise((r) => setTimeout(r, 1500));
  }
  console.log("before:", await ev(`JSON.stringify({
    checked: document.querySelector('[data-act="memory-auto"]')?.checked,
    disabled: document.querySelector('[data-act="memory-mb"]')?.disabled,
    value: document.querySelector('[data-act="memory-mb"]')?.value,
  })`));
  await ev(`document.querySelector('[data-act="memory-auto"]').click(); true`);
  await new Promise((r) => setTimeout(r, 1800));
  console.log("after:", await ev(`JSON.stringify({
    checked: document.querySelector('[data-act="memory-auto"]')?.checked,
    disabled: document.querySelector('[data-act="memory-mb"]')?.disabled,
    value: document.querySelector('[data-act="memory-mb"]')?.value,
    toast: document.querySelector('.toast')?.textContent?.trim() || '',
  })`));
  console.log("file:", fs.existsSync(SETTINGS) ? (fs.readFileSync(SETTINGS, "utf8").match(/"memoryAuto":[^,]*/) || ["?"])[0] : "(none)");
  ws.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
