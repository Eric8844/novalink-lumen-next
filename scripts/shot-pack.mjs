/** 拍两张：整合包分栏（只有类型标签）与筛「科技」之后的一屏。 */
import { writeFile, mkdir } from "node:fs/promises";

const PORT = 9436;
const out = `${process.env.TEMP}\\nl-pack-shots`;
await mkdir(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const edge = `${process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)"}\\Microsoft\\Edge\\Application\\msedge.exe`;
const { spawn } = await import("node:child_process");
const child = spawn(edge, [
  "--headless=new",
  "--remote-debugging-port=" + PORT,
  `--user-data-dir=${process.env.TEMP}\\nl-edge-pack`,
  "--no-first-run",
  "about:blank",
]);

let page = null;
for (let i = 0; i < 40 && !page; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page");
  } catch {
    /* 还没起来 */
  }
  if (!page) await sleep(250);
}
if (!page) {
  console.error("没连上浏览器");
  child.kill();
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.readyState === WebSocket.OPEN ? r() : ws.addEventListener("open", r, { once: true })));
let id = 0;
const pend = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    pend.get(m.id)(m);
    pend.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id;
    pend.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;

await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: "http://127.0.0.1:5174" });
await sleep(2500);

await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click()`);
await sleep(600);
await ev(`document.querySelector('[data-act="dl-tab"][data-tab="modpack"]')?.click()`);
await sleep(2200);
console.log("下拉数量:", await ev(`document.querySelectorAll('.sel select').length`));
console.log("类型标签:", await ev(`[...document.querySelectorAll('.res-tags .chip')].map(c => c.textContent.trim()).join(' / ')`));
console.log("卡片:", await ev(`document.querySelectorAll('.rcard').length`));

const shot = async (name) => {
  const res = await send("Page.captureScreenshot", { format: "png" });
  await writeFile(`${out}\\${name}.png`, Buffer.from(res.result.data, "base64"));
  console.log(`${out}\\${name}.png`);
};
await shot("p1-modpack");

await ev(`document.querySelector('[data-act="res-tag"][data-tag="technology"]')?.click()`);
await sleep(1800);
console.log("筛科技后卡片:", await ev(`document.querySelectorAll('.rcard').length`));
await shot("p2-tech");

ws.close();
child.kill();
