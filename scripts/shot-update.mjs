// 拍「欢迎 / 设置里的更新卡 / 插件开发文档」三屏，用于人工确认排版
// 用法：node scripts/shot-update.mjs   （CDP_PORT 可覆盖，默认 9336）
import { writeFileSync, mkdirSync } from "node:fs";

const PORT = process.env.CDP_PORT || "9336";
const OUT = process.env.SHOT_DIR || `${process.env.TEMP}\\nl-update-shots`;
const WIDTH = 1180;
const HEIGHT = 820;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function connect(url) {
  const ws = new WebSocket(url);
  let seq = 0;
  const waiting = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    const done = waiting.get(msg.id);
    if (done) {
      waiting.delete(msg.id);
      done(msg);
    }
  });
  const ready = new Promise((resolve) => {
    if (ws.readyState === WebSocket.OPEN) resolve();
    else ws.addEventListener("open", resolve, { once: true });
  });
  const send = async (method, params = {}) => {
    await ready;
    seq += 1;
    const id = seq;
    const reply = new Promise((resolve) => waiting.set(id, resolve));
    ws.send(JSON.stringify({ id, method, params }));
    return reply;
  };
  return { send, ready, close: () => ws.close() };
}

async function evaluate(send, expression) {
  const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (res.error) throw new Error(res.error.message);
  const details = res.result.exceptionDetails;
  if (details) throw new Error(details.exception?.description || details.text);
  return res.result.result.value;
}

async function shoot(send, name) {
  const shot = await send("Page.captureScreenshot", { format: "png" });
  const path = `${OUT}\\${name}.png`;
  writeFileSync(path, Buffer.from(shot.result.data, "base64"));
  return path;
}

async function findTarget() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === "page" && /5174|tauri\.localhost/.test(t.url));
      if (page) return page;
    } catch {
      /* 端口还没起来，再等一轮 */
    }
    await sleep(1000);
  }
  throw new Error(`没找到可连的界面（CDP ${PORT}）`);
}

const main = async () => {
  mkdirSync(OUT, { recursive: true });
  const target = await findTarget();
  const { send, close } = connect(target.webSocketDebuggerUrl);
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
  await sleep(1500);

  const report = {};
  report.welcomeOpen = await evaluate(send, `document.querySelector("#welcome-layer.is-on") !== null`);
  report.welcomeKicker = await evaluate(send, `(document.querySelector(".wn-kicker")?.textContent || "").trim()`);
  report.welcomeTitle = await evaluate(send, `(document.querySelector(".wn-head h1")?.textContent || "").trim()`);
  report.welcomeItems = await evaluate(send, `document.querySelectorAll(".wn-item").length`);
  if (report.welcomeOpen) {
    report.welcomeShot = await shoot(send, "w1-welcome");
    await evaluate(send, `document.querySelector('[data-act="welcome-close"]')?.click()`);
    await sleep(600);
  }

  // 两种形态都摆出来看一眼（?welcome=first|update 是给截图和自检用的口子）
  for (const kind of ["first", "update"]) {
    await evaluate(send, `location.search = "?welcome=${kind}"`);
    await sleep(3200);
    report[`welcome_${kind}`] = JSON.parse(
      await evaluate(
        send,
        `JSON.stringify({ open: document.querySelector("#welcome-layer.is-on") !== null,
           kicker: (document.querySelector(".wn-kicker")?.textContent || "").trim(),
           title: (document.querySelector(".wn-head h1")?.textContent || "").trim(),
           items: document.querySelectorAll(".wn-item").length,
           go: (document.querySelector(".wn-go")?.textContent || "").trim() })`,
      ),
    );
    report[`welcomeShot_${kind}`] = await shoot(send, `w1-welcome-${kind}`);
  }
  await evaluate(send, `location.search = ""`);
  await sleep(2600);

  // 设置 → 通用 → 更新卡
  await evaluate(send, `document.querySelector('[data-act="nav"][data-view="settings"]')?.click()`);
  await sleep(700);
  await evaluate(send, `document.querySelector('[data-act="set-tab"][data-tab="general"]')?.click()`);
  await sleep(400);
  report.updateRows = await evaluate(send, `document.querySelectorAll('[data-block="update"] .upd-row').length`);
  report.updateText = await evaluate(
    send,
    `(document.querySelector('[data-block="update"]')?.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 160)`,
  );
  report.updateShot = await shoot(send, "w2-update-card");

  await evaluate(send, `document.querySelector('[data-act="update-check"]')?.click()`);
  await sleep(5000);
  report.checkedText = await evaluate(
    send,
    `(document.querySelector('[data-block="update"]')?.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 200)`,
  );
  report.checkedShot = await shoot(send, "w3-update-checked");

  // 插件 → 开发文档
  await evaluate(send, `document.querySelector('[data-act="nav"][data-view="plugins"]')?.click()`);
  await sleep(800);
  await evaluate(send, `document.querySelector('[data-act="plugin-tab"][data-tab="docs"]')?.click()`);
  await sleep(800);
  report.docHeadings = await evaluate(send, `[...document.querySelectorAll(".doc h2")].map((h) => h.textContent.trim()).slice(0, 12)`);
  report.docTables = await evaluate(send, `document.querySelectorAll(".doc .md-table table").length`);
  report.docCode = await evaluate(send, `document.querySelectorAll(".doc pre code").length`);
  report.docShot = await shoot(send, "w4-docs");

  close();
  console.log(JSON.stringify(report, null, 2));
};

main().catch((e) => {
  console.error("probe failed:", e.message);
  process.exit(1);
});
