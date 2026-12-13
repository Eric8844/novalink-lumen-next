// 一次性排查：安装详情里加载器选中态与 Fabric API 一栏
const PORT = 9361;
const APP = "http://127.0.0.1:5174/";
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const { spawn } = await import("node:child_process");
const child = spawn(edge, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${process.env.TEMP}\\nl-probe2`, "--disable-gpu", "--no-first-run", "--window-size=1180,780", APP], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page = null;
for (let i = 0; i < 40; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page" && t.url.startsWith(APP));
    if (page) break;
  } catch {}
  await sleep(250);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (x) => (await send("Runtime.evaluate", { expression: x, returnByValue: true, awaitPromise: true })).result?.result?.value;
await new Promise((r) => ws.addEventListener("open", r));
await send("Runtime.enable");
await sleep(1500);
await ev(`document.querySelector('[data-act="nav"][data-view="install"]').click()`);
await sleep(700);
await ev(`document.querySelector("#list-region [data-act='open-sheet']").click()`);
await sleep(3000);
console.log("loaders:", JSON.stringify(await ev(`[...document.querySelectorAll(".loader")].map(b => ({ name: b.querySelector(".loader-name").textContent, on: b.classList.contains("is-on"), off: b.classList.contains("is-off"), disabled: b.disabled }))`), null, 1));
console.log("loader-ver count:", await ev(`document.querySelectorAll("#loader-ver option").length`));
console.log("api-ver count:", await ev(`document.querySelectorAll("#api-ver").length`));
console.log("api field:", await ev(`document.querySelector(".field:has(#api-ver)") ? "yes" : "no"`));
console.log("fields:", JSON.stringify(await ev(`[...document.querySelectorAll(".field")].map(f => f.textContent.replace(/\\s+/g," ").trim().slice(0,60))`)));
console.log("store.sheet:", JSON.stringify(await ev(`(() => { const s = window.__store; return s && s.sheet ? { loader: s.sheet.loader, lv: s.sheet.loaderVersion, api: s.sheet.apiVersions?.length, apiPick: s.sheet.api, err: s.sheet.error } : "no store"; })()`)));
ws.close(); child.kill(); process.exit(0);