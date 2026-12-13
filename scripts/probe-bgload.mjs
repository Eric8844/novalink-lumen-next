// 背景加载反馈：先设一张很大的图，重新载入后高频看一眼「正在准备背景」有没有出现过，
// 再确认加载完它收起来、右上角三个按钮点得到。
import { mkdirSync, writeFileSync } from "node:fs";

const PORT = process.env.CDP_PORT ?? "9335";
const OUT = `${process.env.TEMP}\\nl-bgload`;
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
  try {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    return r.result?.result?.value;
  } catch {
    return undefined;
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
await sleep(400);

const image = process.argv[2];
await evaluate(
  `window.__TAURI__.core.invoke("lumen_appearance", { bgKind: "image", bgPath: ${JSON.stringify(image)}, bgDim: 30 })`,
);
await sleep(900);

// 重新载入，然后马上一路盯着提示条
await send("Page.reload");
const seen = [];
for (let i = 0; i < 45; i += 1) {
  const snap = await evaluate(`(() => {
    const wait = document.getElementById("bg-wait");
    const bg = document.getElementById("bg");
    if (!wait || !bg) return null;
    return { hidden: wait.hidden, text: wait.querySelector(".bg-wait-t")?.textContent ?? "",
      loading: bg.classList.contains("is-loading"), hasMedia: !!bg.querySelector(".bg-media") };
  })()`);
  if (snap?.hasMedia && !snap.hidden) seen.push(`${i * 70}ms ${snap.text}`);
  await sleep(70);
}

const after = await evaluate(`(() => {
  const wait = document.getElementById("bg-wait");
  const bg = document.getElementById("bg");
  const close = document.querySelector('[data-win="close"]');
  const r = close?.getBoundingClientRect();
  const hit = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
  return {
    hintHidden: wait?.hidden ?? null,
    hintText: wait?.querySelector(".bg-wait-t")?.textContent ?? "",
    loading: bg?.classList.contains("is-loading") ?? null,
    mediaLoaded: bg?.querySelector(".bg-media") instanceof HTMLImageElement
      ? bg.querySelector(".bg-media").naturalWidth > 0 : null,
    titlebarZ: getComputedStyle(document.querySelector(".titlebar")).zIndex,
    closeHittable: hit ? hit.closest('[data-win="close"]') !== null : false,
  };
})()`);

const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
writeFileSync(`${OUT}\\b2-bg.png`, Buffer.from(shot.result.data, "base64"));

await evaluate(`window.__TAURI__.core.invoke("lumen_appearance", { bgKind: "none" })`);
console.log(JSON.stringify({ sawHint: seen.slice(0, 6), samples: seen.length, after }, null, 2));
ws.close();
