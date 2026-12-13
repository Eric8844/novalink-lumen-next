import { writeFile } from "node:fs/promises";
const PORT = 9335;
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page");
if (!page) { console.error("no page"); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.readyState === WebSocket.OPEN ? r() : ws.addEventListener("open", r, { once: true })));
let id = 0; const pending = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const click = (sel) => evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return "missing"; e.click(); return "ok";})()`);
const shot = async (name) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  const p = `${process.env.TEMP}\\nlreal\\${name}.png`;
  await writeFile(p, Buffer.from(r.result.data, "base64"));
  return p;
};
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
await sleep(1500);
console.log("nav:", await click('[data-act="nav"][data-view="plugins"]'));
await sleep(9000);
console.log("tabs:", await evaluate(`document.querySelectorAll(".plug-tabs .set-tab").length`));
console.log("cards:", await evaluate(`document.querySelectorAll(".pcard").length`));
console.log("skeletons:", await evaluate(`document.querySelectorAll(".pcard-skel").length`));
console.log("error:", await evaluate(`document.querySelector(".plug-empty, .plug-note")?.textContent?.trim().slice(0,120) ?? ""`));
console.log("first:", await evaluate(`document.querySelector(".pcard")?.textContent?.replace(/\\s+/g," ").trim().slice(0,120) ?? ""`));
console.log("shot1:", await shot("q1-plugins-market"));
console.log("manage:", await click('[data-act="plugin-tab"][data-tab="manage"]'));
await sleep(1200);
console.log("rows:", await evaluate(`document.querySelectorAll(".prow").length`));
console.log("shot2:", await shot("q2-plugins-manage"));
console.log("nav install:", await click('[data-act="nav"][data-view="install"]'));
await sleep(1200);
console.log("dl-tab modpack:", await click('[data-act="dl-tab"][data-tab="modpack"]'));
await sleep(6000);
console.log("pack cards:", await evaluate(`document.querySelectorAll(".rcard").length`));
console.log("shot3:", await shot("q3-modpack"));
console.log("errs:", await evaluate(`window.__errs ? window.__errs.length : "n/a"`));
ws.close();
