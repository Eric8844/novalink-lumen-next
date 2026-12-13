// 看背景层到底画了什么：.bg 里是 img 还是 video、有没有加载成功、
// 以及 shell 的面板是不是把整块盖住了。
import { mkdirSync, writeFileSync } from "node:fs";

const PORT = process.env.CDP_PORT ?? "9335";
const OUT = `${process.env.TEMP}\\nl-verify`;
mkdirSync(OUT, { recursive: true });

const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && t.url.startsWith("http://tauri.localhost"));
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

const info = await evaluate(`(() => {
  const bg = document.querySelector(".bg");
  const media = document.querySelector(".bg-media");
  const shade = document.querySelector(".bg-shade");
  const shell = document.querySelector(".shell");
  return {
    html: bg ? bg.outerHTML.slice(0, 260) : "(no .bg)",
    mediaTag: media ? media.tagName : "",
    mediaSrc: media ? (media.getAttribute("src") || "").slice(0, 90) : "",
    mediaComplete: media ? media.complete : null,
    mediaW: media ? media.naturalWidth : null,
    shade: shade ? getComputedStyle(shade).background : "",
    hasBgClass: document.documentElement.className,
    shellBg: getComputedStyle(shell).backgroundColor,
    bodyBg: getComputedStyle(document.body).backgroundColor,
  };
})()`);

const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
writeFileSync(`${OUT}\\v5-bg.png`, Buffer.from(shot.result.data, "base64"));
console.log(JSON.stringify(info, null, 2));
ws.close();
