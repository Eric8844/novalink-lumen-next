import fs from "node:fs";
import { spawn } from "node:child_process";
import http from "node:http";

const PORT = 9345;
function get(url) {
  return new Promise((res, rej) => {
    http.get(url, (r) => { let s = ""; r.on("data", (c) => (s += c)); r.on("end", () => res(s)); }).on("error", rej);
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class Cdp {
  constructor(u) { this.u = u; this.id = 0; this.m = new Map(); }
  async open() {
    this.ws = new WebSocket(this.u);
    await new Promise((res, rej) => { this.ws.addEventListener("open", res, { once: true }); this.ws.addEventListener("error", rej, { once: true }); });
    this.ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); const d = this.m.get(m.id); if (d) { this.m.delete(m.id); d(m); } });
  }
  send(method, params = {}) { const id = ++this.id; this.ws.send(JSON.stringify({ id, method, params })); return new Promise((r) => this.m.set(id, r)); }
  async eval(x) { const r = await this.send("Runtime.evaluate", { expression: x, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; }
  async shot(p) { const r = await this.send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(p, Buffer.from(r.result.data, "base64")); }
}

const app = spawn("novalink-lumen-next.exe", [], {
  cwd: "src-tauri\\target\\release",
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
  detached: true, stdio: "ignore",
});
app.unref();

let t = null;
for (let i = 0; i < 40 && !t; i += 1) {
  try {
    const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
    t = list.find((x) => x.type === "page");
  } catch { /* wait */ }
  if (!t) await wait(500);
}
const cdp = new Cdp(t.webSocketDebuggerUrl);
await cdp.open();
await cdp.send("Page.enable");
await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await wait(3000);
await cdp.eval(`document.querySelector('[data-act="welcome-close"]')?.click()`);
await wait(400);

console.log("nav->plugins");
await cdp.eval(`document.querySelector('.nav[data-view="plugins"]')?.click()`);
await wait(6000);
console.log("market cards", await cdp.eval(`document.querySelectorAll('.mcard').length`));

for (const tab of ["manage", "log", "docs"]) {
  const ok = await cdp.eval(`(() => {
    const b = [...document.querySelectorAll('.plug-tabs .set-tab')].find(x => x.dataset.tab === '${tab}');
    if (!b) return 'no-button';
    b.click();
    return 'clicked';
  })()`);
  await wait(1500);
  const info = await cdp.eval(`({
    tab: document.querySelector('.plug-tabs .set-tab.is-on')?.dataset.tab ?? null,
    h2: document.querySelectorAll('.doc h2').length,
    cards: document.querySelectorAll('.plug-card, .pcard').length,
    logRows: document.querySelectorAll('.plug-log-row, .log-row').length,
    ex: !!document.querySelector('[data-act="docs-example"]'),
    bodyHead: document.querySelector('.plug-body')?.innerText?.slice(0, 60) ?? '',
  })`);
  console.log(tab, ok, JSON.stringify(info));
  await cdp.shot(`${process.env.TEMP}\\nl-shots-013\\probe-${tab}.png`);
}
await cdp.send("Browser.close").catch(() => {});
