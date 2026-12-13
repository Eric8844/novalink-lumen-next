/**
 * 看一眼插件市场的搜索：输入 → 结果 → 清空，顺便量一下卡片数与输入框里的字有没有丢。
 * 前提：pnpm dev 在 5174 跑着。用法：node scripts/shot-search.mjs
 */
import { writeFile, mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";

const APP = "http://127.0.0.1:5174/";
const PORT = 9434;
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const profile = `${process.env.TEMP}\\nl-lumen-search`;
const shots = `${process.env.TEMP}\\nl-search-shots`;
await mkdir(shots, { recursive: true });

const child = spawn(
  edge,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "--disable-gpu",
    "--no-first-run",
    "--window-size=1180,820",
    APP,
  ],
  { stdio: "ignore" },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page = null;
for (let i = 0; i < 40; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page" && t.url.startsWith("http://127.0.0.1:5174/"));
    if (page) break;
  } catch {
    /* 还没起来 */
  }
  await sleep(250);
}
if (!page) {
  console.error("没连上浏览器");
  child.kill();
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => {
  if (ws.readyState === WebSocket.OPEN) resolve();
  else ws.addEventListener("open", resolve, { once: true });
});
let nextId = 0;
const pending = new Map();
const problems = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === "Runtime.exceptionThrown") {
    const d = msg.params.exceptionDetails;
    problems.push(d.exception?.description ?? d.text);
  }
  if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
    problems.push(msg.params.args.map((a) => a.value ?? a.description).join(" "));
  }
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++nextId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  return res.result?.result?.value;
};
const click = async (selector) => {
  const ok = await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.click();
    return true;
  })()`);
  await sleep(420);
  return ok;
};
const shot = async (name) => {
  const res = await send("Page.captureScreenshot", { format: "png" });
  if (!res.result?.data) return `${name}: 没截到`;
  await writeFile(`${shots}\\${name}.png`, Buffer.from(res.result.data, "base64"));
  return `${shots}\\${name}.png`;
};
// 走一遍真实输入：先聚焦、再逐个字符打进去，才能验证光标与中文
const typeInto = async (selector, text) => {
  await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.focus();
    el.select();
    return true;
  })()`);
  await send("Input.insertText", { text });
  await sleep(200);
};

await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
await sleep(1600);

const out = [];
await click('[data-act="nav"][data-view="plugins"]');
await sleep(900);
out.push(`搜索框: ${await evaluate(`!!document.querySelector('#plug-q')`)}`);
out.push(`初始卡片: ${await evaluate(`document.querySelectorAll('.pcard:not(.pcard-skel)').length`)}`);
out.push(await shot("s1-all"));

await typeInto("#plug-q", "备份");
await sleep(1000);
out.push(`输入框里的字: ${await evaluate(`document.querySelector('#plug-q')?.value ?? ''`)}`);
out.push(`搜完卡片: ${await evaluate(`document.querySelectorAll('.pcard:not(.pcard-skel)').length`)}`);
out.push(`结果行: ${await evaluate(`document.querySelector('.plug-result')?.textContent?.trim() ?? ''`)}`);
out.push(await shot("s2-hit"));

await typeInto("#plug-q", "qqq");
await sleep(1100);
out.push(`搜不到时的空态: ${await evaluate(`document.querySelector('.plug-empty p')?.textContent?.trim() ?? ''`)}`);
out.push(await shot("s3-empty"));

await click('[data-act="plugin-search-clear"]');
await sleep(900);
out.push(`清空后输入框: ${await evaluate(`document.querySelector('#plug-q')?.value ?? ''`)}`);
out.push(`清空后卡片: ${await evaluate(`document.querySelectorAll('.pcard:not(.pcard-skel)').length`)}`);
out.push(await shot("s4-cleared"));

out.push(`运行时错误: ${problems.length ? problems.slice(0, 3).join(" | ") : "无"}`);
console.log(out.join("\n"));
ws.close();
child.kill();
