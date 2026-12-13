// 设一张图片背景，再重新载入，确认界面在背景之上（.shell 有 z-index、.bg 在下面），
// 顺手截一张给文档用。
import { mkdirSync, writeFileSync } from "node:fs";

const PORT = process.env.CDP_PORT ?? "9335";
const OUT = `${process.env.TEMP}\\nl-verify`;
mkdirSync(OUT, { recursive: true });

const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && t.url.startsWith("http://tauri.localhost"));
if (!page) throw new Error("没找到启动器窗口");

const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && waiting.has(msg.id)) {
    waiting.get(msg.id)(msg);
    waiting.delete(msg.id);
  }
});
await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
function send(method, params = {}) {
  const id = ++seq;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "evaluate failed");
  return r.result?.result?.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });

const image = process.argv[2];
await evaluate(
  `window.__TAURI__.core.invoke("lumen_appearance", { bgKind: "image", bgPath: ${JSON.stringify(image)}, bgDim: 35 })`,
);
await sleep(1200);
await send("Page.reload");
await sleep(5000);

const info = await evaluate(`(() => {
  const bg = document.querySelector(".bg");
  const shell = document.querySelector(".shell");
  const title = document.querySelector(".head h1") || document.querySelector(".rail-note");
  return {
    hasBg: !!bg,
    bgImage: bg ? getComputedStyle(bg).backgroundImage.slice(0, 48) : "",
    bgZ: bg ? getComputedStyle(bg).zIndex : "",
    shellZ: shell ? getComputedStyle(shell).zIndex : "",
    titleVisible: title ? title.getBoundingClientRect().height > 0 : false,
  };
})()`);

const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
writeFileSync(`${OUT}\\v4-bg.png`, Buffer.from(shot.result.data, "base64"));
console.log(JSON.stringify(info, null, 2));
ws.close();
