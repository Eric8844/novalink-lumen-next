// 切视图、读列表、截图：node scripts/inspect.mjs <view> [out.png]
import { writeFileSync } from "node:fs";

const port = process.env.CDP_PORT || "9334";
const view = process.argv[2] || "versions";
const out = process.argv[3];

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((r) => {
    const n = ++nextId;
    pending.set(n, r);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
await new Promise((r) => ws.addEventListener("open", r));
await send("Runtime.enable");

const ev = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
  return r.result?.result?.value;
};

await ev(`document.querySelector('[data-act="nav"][data-view="${view}"]')?.click(); true`);
await new Promise((r) => setTimeout(r, 2600));

const rows = await ev(
  `[...document.querySelectorAll('#list-region .row')].slice(0, 8).map(r => (r.dataset.id || '?') + ' | ' + (r.querySelector('.row-meta')?.textContent?.trim() || ''))`,
);
console.log(rows.join("\n"));
console.log("总行数:", await ev("document.querySelectorAll('#list-region .row').length"));

if (out) {
  const shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  writeFileSync(out, Buffer.from(shot.result.data, "base64"));
  console.log("截图:", out);
}
ws.close();