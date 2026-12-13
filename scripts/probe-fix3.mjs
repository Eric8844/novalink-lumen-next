// 验两件：再装一份有按钮且点了真的多出一份；图片背景下左侧栏是圆角。
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";

const PORT = process.env.CDP_PORT ?? "9335";
const OUT = `${process.env.TEMP}\\nl-fix3`;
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
const send = (method, params = {}) => {
  const id = ++seq;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
};
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.exception?.description ?? "" };
  return r.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
await sleep(800);

await evaluate(`document.querySelector('[data-act="nav"][data-view="install"]').click()`);
await sleep(1400);
const cloneBtn = await evaluate(`(() => {
  const b = document.querySelector('[data-act="clone-version"]');
  return b ? { id: b.dataset.id, label: b.textContent.trim() } : null;
})()`);
const before = await evaluate(`window.__TAURI__.core.invoke("lumen_versions").then(v => v.length)`);
await evaluate(`(() => { const b = document.querySelector('[data-act="clone-version"]'); if (b) b.click(); return !!b; })()`);
await sleep(3200);
const after = await evaluate(`window.__TAURI__.core.invoke("lumen_versions").then(v => v.length)`);
const toast = await evaluate(`document.querySelector("#toast")?.textContent?.trim() ?? ""`);

const media = `${process.env.APPDATA}\\com.novalink.lumennext\\media\\probe-bg.png`;
mkdirSync(`${process.env.APPDATA}\\com.novalink.lumennext\\media`, { recursive: true });
copyFileSync("E:\\NovaLink 软件系列\\novalink-lumen-next\\docs\\preview-background.png", media);
await evaluate(`window.__TAURI__.core.invoke("lumen_appearance", { bgKind: "image", bgPath: ${JSON.stringify(media)} })`);
await sleep(2600);
const corners = await evaluate(`(() => {
  const rail = document.querySelector(".rail");
  const cs = getComputedStyle(rail);
  return { radius: cs.borderRadius, border: cs.borderTopWidth, hasBg: document.documentElement.classList.contains("has-bg"),
    bgWait: !!document.querySelector("#bg-wait") };
})()`);
const png = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
writeFileSync(`${OUT}\\f1-bg-corner.png`, Buffer.from(png.result.data, "base64"));
console.log(JSON.stringify({ cloneBtn, before, after, toast, corners }, null, 2));
ws.close();
