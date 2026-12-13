/**
 * 真机验收：插件能不能改造启动器界面。
 *
 * 连的是已经带着 --remote-debugging-port=9335 跑起来的 release 实例。
 * 顺序：侧边栏有没有插件项 → 点开是不是真的出了页面 → 主页有没有插进来的卡片
 *      → 插件页面里 state.get 拿到的到底是什么（不能有令牌）。
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const PORT = process.env.CDP_PORT || "9335";
const OUT = process.env.SHOT_DIR || join(process.env.TEMP || ".", "nl-plugin-ui");
const BASE = `http://127.0.0.1:${PORT}`;

mkdirSync(OUT, { recursive: true });

async function targets() {
  const res = await fetch(`${BASE}/json/list`);
  return res.json();
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener("open", () => resolve(ws), { once: true });
    ws.addEventListener("error", () => reject(new Error("连不上调试端口")), { once: true });
  });
}

function client(ws) {
  let id = 0;
  const waiting = new Map();
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && waiting.has(msg.id)) {
      const { resolve, reject } = waiting.get(msg.id);
      waiting.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });
  return (method, params = {}) =>
    new Promise((resolve, reject) => {
      const seq = ++id;
      waiting.set(seq, { resolve, reject });
      ws.send(JSON.stringify({ id: seq, method, params }));
    });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function evaluate(send, expression) {
  const res = await send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.exceptionDetails) {
    throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
  }
  return res.result.value;
}

async function shoot(send, name) {
  const res = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  const path = join(OUT, name);
  writeFileSync(path, Buffer.from(res.data, "base64"));
  return path;
}

const list = await targets();
const app = list.find((t) => t.type === "page" && !t.url.includes("asset.localhost") && t.url.startsWith("http"));
if (!app) {
  console.error("没找到启动器页面，targets:", list.map((t) => `${t.type} ${t.url}`));
  process.exit(1);
}

const ws = await connect(app.webSocketDebuggerUrl);
const send = client(ws);
await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", {
  width: 1180,
  height: 820,
  deviceScaleFactor: 1,
  mobile: false,
});

const navItems = await evaluate(
  send,
  `[...document.querySelectorAll('[data-act="plugin-nav"]')].map((el) => ({
      label: el.textContent.trim(),
      plugin: el.dataset.plugin,
      nav: el.dataset.nav
    }))`
);
console.log("侧边栏插件项:", JSON.stringify(navItems));

const homeSlots = await evaluate(
  send,
  `(() => {
    const cards = [...document.querySelectorAll('[data-plugin-frame], .plug-slot')];
    return cards.map((card) => ({
      slot: card.dataset.pluginCard || card.dataset.pluginFrame || null,
      plugin: card.dataset.pluginId || null,
      entry: card.dataset.pluginEntry || null,
      height: Math.round(card.getBoundingClientRect().height)
    }));
  })()`
);
console.log("主页/其它页的插件卡:", JSON.stringify(homeSlots));

// 点开插件那一页
await evaluate(send, `document.querySelector('[data-act="plugin-nav"]').click()`);
await sleep(2200);
const pageInfo = await evaluate(
  send,
  `(() => {
    const host = document.querySelector('.plugin-page-host');
    const frame = host && host.querySelector('iframe');
    const head = document.querySelector('.head-sub');
    return {
      hasHost: Boolean(host),
      frameUrl: frame ? frame.getAttribute('src') : null,
      sandbox: frame ? frame.getAttribute('sandbox') : null,
      head: head ? head.textContent.trim() : null,
      height: host ? Math.round(host.getBoundingClientRect().height) : 0
    };
  })()`
);
console.log("插件页:", JSON.stringify(pageInfo));
console.log("截图:", await shoot(send, "p1-plugin-page.png"));

// 主页那张卡
await evaluate(send, `document.querySelector('[data-act="nav"][data-view="home"]').click()`);
await sleep(1600);
const home = await evaluate(
  send,
  `(() => {
    const card = document.querySelector('.plug-slot');
    const frame = card && card.querySelector('iframe');
    return {
      found: Boolean(card),
      key: card ? card.dataset.pluginCard : null,
      frameUrl: frame ? frame.getAttribute('src') : null,
      wrapHeight: card ? Math.round(card.getBoundingClientRect().height) : 0
    };
  })()`
);
console.log("主页卡片:", JSON.stringify(home));
console.log("截图:", await shoot(send, "p2-home-card.png"));

// 进插件自己的页面里问它拿到了什么
const after = await targets();
const frame = after.find((t) => t.type === "iframe" && t.url.includes("asset.localhost"));
if (!frame) {
  console.log("没找到插件 iframe 的调试目标，跳过 state.get 检查");
} else {
  const fws = await connect(frame.webSocketDebuggerUrl);
  const fsend = client(fws);
  await fsend("Runtime.enable");
  const payload = await evaluate(
    fsend,
    `window.lumen.call("state.get").then((s) => JSON.stringify(s))`
  );
  const state = JSON.parse(payload);
  const flat = payload.toLowerCase();
  console.log("插件拿到的 state:", payload.slice(0, 260));
  console.log("有 versions:", Array.isArray(state.versions), "版本数:", state.versions?.length);
  console.log("含 accessToken/refreshToken/clientId:", /accesstoken|refreshtoken|clientid/.test(flat));
  const denied = await evaluate(
    fsend,
    `window.lumen.call("state.get").then(() => "ok").catch((e) => e.message)`
  );
  console.log("state.get 权限回执:", denied);
  const nope = await evaluate(
    fsend,
    `window.lumen.call("nope.whatever").then(() => "ok").catch((e) => e.message)`
  );
  console.log("未声明方法:", nope);
  fws.close();
}

ws.close();
console.log("完成，截图在", OUT);
