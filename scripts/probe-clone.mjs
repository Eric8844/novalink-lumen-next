// 找「再装一份」到底在哪个列表里，以及点了会不会有反应。
import { mkdirSync, writeFileSync } from "node:fs";

const PORT = process.env.CDP_PORT ?? "9335";
const OUT = `${process.env.TEMP}\\nl-clone`;
mkdirSync(OUT, { recursive: true });

const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && t.url.startsWith("http://tauri.localhost"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const waiting = new Map();
const errors = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === "Runtime.exceptionThrown") {
    errors.push(msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text ?? "");
  }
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
  if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.exception?.description ?? "" };
  return r.result?.result?.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
await sleep(600);

// 下载页 → 游戏版本
await evaluate(`document.querySelector('[data-act="nav"][data-view="install"]').click()`);
await sleep(800);
const tabs = await evaluate(`[...document.querySelectorAll('[data-act="dl-tab"]')].map(b => ({ tab: b.dataset.tab, on: b.className.includes("is-on") }))`);
const lists = await evaluate(`[...document.querySelectorAll(".list, .vlist, [data-vlist]")].map(el => ({ cls: el.className, rows: el.children.length }))`);
const cloneCount = await evaluate(`document.querySelectorAll('[data-act="clone-version"]').length`);

// 切到「官方库」那一栏（如果存在）
const switched = await evaluate(`(() => {
  const b = [...document.querySelectorAll('[data-act="dl-tab"]')].find(x => /官方|远程|新版/.test(x.textContent));
  if (!b) return null; b.click(); return b.textContent.trim();
})()`);
await sleep(1800);
const afterCount = await evaluate(`document.querySelectorAll('[data-act="clone-version"]').length`);
const hasRows = await evaluate(`document.querySelectorAll('[data-act="clone-version"]').length ? [...document.querySelectorAll('[data-act="clone-version"]')].slice(0,3).map(b => b.dataset.id) : []`);

// 点第一个「再装一份」
const clicked = await evaluate(`(() => {
  const b = document.querySelector('[data-act="clone-version"]');
  if (!b) return false;
  const r = b.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width/2, r.top + r.height/2);
  const reachable = hit ? hit.closest('[data-act="clone-version"]') === b : false;
  if (!reachable) return { reachable: false, hit: hit ? hit.tagName + "." + hit.className : "" };
  b.scrollIntoView({block:"center"}); b.click(); return { reachable: true, id: b.dataset.id };
})()`);
await sleep(2500);
const toast = await evaluate(`document.querySelector("#toast")?.textContent?.trim() ?? ""`);
const versions = await evaluate(`window.__TAURI__.core.invoke("lumen_versions").then(v => v.map(x => x.id))`);

const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
writeFileSync(`${OUT}\\c2.png`, Buffer.from(shot.result.data, "base64"));
console.log(JSON.stringify({ tabs, lists, cloneCount, switched, afterCount, hasRows, clicked, toast, versions, errors: errors.slice(0, 3) }, null, 2));
ws.close();
