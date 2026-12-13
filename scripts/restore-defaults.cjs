// 验收完把内存/线程恢复成出厂默认（自动内存 + 线程数自动），别把测试值留在用户机器上
const http = require("http");
const path = require("path");
const fs = require("fs");

const SETTINGS = path.join(__dirname, "..", "src-tauri", "target", "release", "userdata", "settings.json");

function get(p) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: "127.0.0.1", port: 9335, path: p }, (res) => {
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
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const msg = JSON.parse(e.data);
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

  await ev(`document.querySelector('[data-act="nav"][data-view="settings"]')?.click(); true`);
  await new Promise((r) => setTimeout(r, 1200));

  const auto = await ev(`document.querySelector('[data-act="memory-auto"]')?.checked`);
  if (auto === false) {
    await ev(`document.querySelector('[data-act="memory-auto"]').click(); true`);
    await new Promise((r) => setTimeout(r, 1200));
  }
  const threads = await ev(`(() => {
    const el = document.querySelector('[data-act="download-threads"]');
    if (!el) return null;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    set.call(el, "0");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return el.value;
  })()`);
  await new Promise((r) => setTimeout(r, 1500));

  const saved = JSON.parse(fs.readFileSync(SETTINGS, "utf8"));
  console.log("restored:", JSON.stringify({ memoryAuto: saved.memoryAuto, memoryMb: saved.memoryMb, downloadThreads: saved.downloadThreads }));
  console.log("ui threads input:", threads);
  ws.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
