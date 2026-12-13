import fs from "node:fs";
import { spawn } from "node:child_process";
import http from "node:http";

/**
 * 截 0.1.3 的几个主要界面（首页 / 更新日志 / 插件商店 / 设置），顺便量一下关键几何。
 * 用法：node scripts/shot-013.mjs
 */
const PORT = 9344;
const OUT = `${process.env.TEMP}\\nl-shots-013`;

function get(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let raw = "";
        res.on("data", (c) => (raw += c));
        res.on("end", () => resolve(raw));
      })
      .on("error", reject);
  });
}

async function target() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const list = JSON.parse(await get(`http://127.0.0.1:${PORT}/json/list`));
      const hit = list.find((t) => t.type === "page" && /tauri\.localhost|127\.0\.0\.1/.test(t.url));
      if (hit) return hit;
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("CDP 没起来");
}

class Cdp {
  constructor(url) {
    this.url = url;
    this.id = 0;
    this.waiting = new Map();
  }
  async open() {
    this.ws = new WebSocket(this.url);
    await new Promise((res, rej) => {
      this.ws.addEventListener("open", res, { once: true });
      this.ws.addEventListener("error", rej, { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      const done = this.waiting.get(msg.id);
      if (done) {
        this.waiting.delete(msg.id);
        done(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = (this.id += 1);
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res) => this.waiting.set(id, res));
  }
  async eval(expression) {
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result?.result?.value;
  }
  async shot(name) {
    const r = await this.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(`${OUT}\\${name}.png`, Buffer.from(r.result.data, "base64"));
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const app = spawn("novalink-lumen-next.exe", [], {
    cwd: "src-tauri\\target\\release",
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` },
    detached: true,
    stdio: "ignore",
  });
  app.unref();

  const t = await target();
  const cdp = new Cdp(t.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send("Page.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await wait(2500);

  // 首启可能会先弹「这一版改了什么」，先关掉再看主页
  const welcome = await cdp.eval(`!!document.querySelector('.welcome-layer.is-on')`);
  if (welcome) {
    await cdp.eval(`document.querySelector('[data-act="welcome-close"]')?.click()`);
    await wait(600);
  }
  await cdp.shot("01-home");

  const geo = await cdp.eval(`(() => {
    const q = (s) => document.querySelector(s);
    const box = (el) => el ? { w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) } : null;
    return {
      view: q('.nav.is-on')?.dataset.view ?? null,
      foot: !!q('.footbar'),
      footMusic: !!q('.foot-music'),
      entries: document.querySelectorAll('.entry').length,
      latest: !!q('.latest-card'),
      rail: box(q('.rail')),
    };
  })()`);
  console.log("home", JSON.stringify(geo));

  await cdp.eval(`document.querySelector('[data-view="changelog"]')?.click()`);
  await wait(800);
  await cdp.shot("02-changelog");
  const cl = await cdp.eval(`document.querySelectorAll('.cl-row').length`);
  console.log("changelog rows", cl);

  await cdp.eval(`document.querySelector('[data-view="plugins"]')?.click()`);
  await wait(1600);
  await cdp.shot("03-plugins");
  const plug = await cdp.eval(`({
    tabs: document.querySelectorAll('.plug-tabs .set-tab').length,
    ink: !!document.querySelector('.plug-tabs .tabs-ind'),
    cards: document.querySelectorAll('.mcard').length,
  })`);
  console.log("plugins", JSON.stringify(plug));

  await cdp.eval(`document.querySelector('[data-act="plugin-tab"][data-tab="docs"]')?.click()`);
  await wait(900);
  await cdp.shot("04-plugin-docs");
  const doc = await cdp.eval(`({ h2: document.querySelectorAll('.doc h2').length, ex: !!document.querySelector('[data-act="docs-example"]') })`);
  console.log("docs", JSON.stringify(doc));

  await cdp.eval(`document.querySelector('[data-view="settings"]')?.click()`);
  await wait(1200);
  await cdp.shot("05-settings");

  await cdp.send("Browser.close").catch(() => {});
  console.log("shots ->", OUT);
}

main().catch((e) => {
  console.error("FAILED", e.message);
  process.exit(1);
});
