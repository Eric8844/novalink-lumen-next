// 在跑着的正式版里截一张资源详情（推荐行置顶）
const http = require("http");
const fs = require("fs");
const path = require("path");

const OUT = path.join(process.env.TEMP || ".", "nl-shots-023");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

(async () => {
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

  const box = await ev(`(() => {
    const el = document.querySelector('.res-sheet .vpin');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.max(0, r.left - 12), y: Math.max(0, r.top - 56), width: r.width + 24, height: 260 };
  })()`);
  console.log("box:", JSON.stringify(box));
  const r = await send("Page.captureScreenshot", {
    format: "png",
    clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 2 },
  });
  const file = path.join(OUT, "8-vpin-app.png");
  fs.writeFileSync(file, Buffer.from(r.result.data, "base64"));
  console.log("shot:", file);
  ws.close();
})();
