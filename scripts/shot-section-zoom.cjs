// 放大截一块区域，确认列表顶上的「推荐」分段真的画出来了
const http = require("http");
const fs = require("fs");
const path = require("path");

const OUT = path.join(process.env.TEMP || ".", "nl-shots-023");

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
  const r = await send("Page.captureScreenshot", {
    format: "png",
    clip: { x: 60, y: 205, width: 900, height: 180, scale: 2 },
  });
  const file = path.join(OUT, "5-section-zoom.png");
  fs.writeFileSync(file, Buffer.from(r.result.data, "base64"));
  console.log("shot:", file);
  ws.close();
})();
