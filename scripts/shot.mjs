import { writeFile } from "node:fs/promises";

const port = process.env.CDP_PORT || "9334";
const out = process.argv[2] || "shot.png";

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
if (!page) {
  console.error("没有找到页面目标");
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();

ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});

function send(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

await new Promise((resolve) => ws.addEventListener("open", resolve));
await send("Page.enable");
const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
if (!shot.result?.data) {
  console.error("截图失败", JSON.stringify(shot).slice(0, 300));
  process.exit(1);
}
await writeFile(out, Buffer.from(shot.result.data, "base64"));
const title = (await send("Runtime.evaluate", { expression: "document.title", returnByValue: true })).result?.result?.value;
console.log(`${out}  title=${title}`);
ws.close();