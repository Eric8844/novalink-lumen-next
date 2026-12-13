/**
 * 临时：深色主题下扫一遍可见元素的对比度，把「看不清」的地方列出来。
 */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const PORT = 9338;
const ROOT = "E:\\NovaLink 软件系列\\novalink-lumen-next";
const exe = join(ROOT, "src-tauri", "target", "release", "novalink-lumen-next.exe");
const app = spawn(exe, [], {
  stdio: "ignore",
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target = null;
for (let i = 0; i < 80; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    target = list.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
    if (target) break;
  } catch {
    /* 等窗口 */
  }
  await sleep(300);
}
if (!target) {
  console.error("没连上");
  app.kill();
  process.exit(1);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
let nextId = 0;
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const i = ++nextId;
    pending.set(i, resolve);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  return r.result?.result?.value;
};
const shot = async (file) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  const p = join(process.env.TEMP, file);
  writeFileSync(p, Buffer.from(r.result.data, "base64"));
  return p;
};
await new Promise((r) => ws.addEventListener("open", r));
await send("Runtime.enable");
await send("Page.enable");
await sleep(1600);

const audit = `(() => {
  const parse = (c) => {
    const m = c.match(/rgba?\\(([^)]+)\\)/);
    if (!m) return null;
    const p = m[1].split(",").map((x) => parseFloat(x));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const lum = ({ r, g, b }) => {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => {
    const l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const bgOf = (el) => {
    let node = el;
    while (node && node !== document.documentElement) {
      const cs = getComputedStyle(node);
      if (cs.backgroundImage !== "none" && !cs.backgroundImage.includes("linear-gradient")) {
        const c = parse(cs.backgroundColor);
        if (c && c.a > 0.5) return c;
      }
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0.5) return c;
      node = node.parentElement;
    }
    return parse(getComputedStyle(document.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
  };
  const out = [];
  const seen = new Set();
  for (const el of document.querySelectorAll("body *")) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (!own) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity) < 0.6) continue;
    const box = el.getBoundingClientRect();
    if (box.width < 4 || box.height < 4) continue;
    const fg = parse(cs.color);
    if (!fg) continue;
    const bg = bgOf(el);
    const r = ratio(fg, bg);
    if (r >= 3.2) continue;
    const key = el.className + "|" + el.tagName + "|" + Math.round(r * 10);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      sel: el.tagName.toLowerCase() + (el.className ? "." + String(el.className).split(" ").filter(Boolean).join(".") : ""),
      text: el.textContent.trim().slice(0, 24),
      fg: cs.color,
      bg: "rgb(" + Math.round(bg.r) + "," + Math.round(bg.g) + "," + Math.round(bg.b) + ")",
      ratio: Math.round(r * 100) / 100,
    });
  }
  return JSON.stringify(out.slice(0, 40));
})()`;

console.log("当前主题:", await evaluate(`document.documentElement.getAttribute("data-theme")`));
await evaluate(`document.querySelector('[data-act="nav"][data-view="settings"]').click()`);
await sleep(600);
await evaluate(`document.querySelector('[data-act="set-tab"][data-tab="look"]').click()`);
await sleep(500);
await evaluate(`document.querySelector('[data-act="theme"][data-theme-id="dark"]').click()`);
await sleep(700);
console.log("主题:", await evaluate(`document.documentElement.getAttribute("data-theme")`));
console.log("设置页问题:", await evaluate(audit));

await evaluate(`document.querySelector('[data-act="nav"][data-view="install"]').click()`);
await sleep(900);
console.log("下载页问题:", await evaluate(audit));
console.log("下载页:", await shot("dark-download.png"));

// 打开第一张资源卡，看抽屉
await evaluate(`document.querySelector('.rcard [data-act="open-res"]')?.click()`);
await sleep(3500);
console.log("抽屉问题:", await evaluate(audit));
console.log("抽屉:", await shot("dark-sheet.png"));

app.kill();
process.exit(0);
