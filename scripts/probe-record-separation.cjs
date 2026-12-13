// 设置页分区 + 没装插件时有没有录制入口
const http = require("http");

function getJson(path) {
  return new Promise((resolve, reject) => {
    http.get(path, (res) => {
      let raw = "";
      res.on("data", (c) => (raw += c));
      res.on("end", () => resolve(JSON.parse(raw)));
    }).on("error", reject);
  });
}

async function session(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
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
    return r.result?.result?.value ?? r.result?.exceptionDetails?.text;
  };
  return { ws, ev };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const targets = await getJson("http://127.0.0.1:9335/json/list");
  const main = targets.find((t) => t.type === "page" && (t.url.includes("tauri://localhost") || t.title.includes("NovaLink")));
  if (!main) throw new Error("找不到主窗口");
  const app = await session(main);

  await app.ev(`document.querySelector('[data-act="nav"][data-view="settings"]').click()`);
  await sleep(900);
  console.log("设置分区:", JSON.stringify(await app.ev(`[...document.querySelectorAll(".set-tab")].map((b) => b.textContent.trim())`)));
  console.log("有录制分区:", await app.ev(`!!document.querySelector('[data-act="set-tab"][data-tab="record"]')`));
  console.log("有录制卡:", await app.ev(`!!document.querySelector('[data-block="recorder"]')`));
  console.log("左栏插件页:", JSON.stringify(await app.ev(`[...document.querySelectorAll(".rail [data-act^=\\"plugin-nav\\"]")].map((b) => b.textContent.trim())`)));
  app.ws.close();
}

main().catch((e) => {
  console.error("probe failed:", e.message);
  process.exit(1);
});
