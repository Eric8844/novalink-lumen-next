// 拍两张图：主页（奔跑中的角色）与设置 → 外观里的插件卡
const fs = require("fs");
const path = require("path");

const PORT = process.env.CDP_PORT ?? "9335";
const OUT = process.env.OUT_DIR ?? path.join(process.env.TEMP ?? ".", "nl-runner-shots");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const main = list.find((t) => t.url.includes("tauri.localhost"));
  if (!main) throw new Error("没找到主窗口");
  const ws = new WebSocket(main.webSocketDebuggerUrl);
  await new Promise((r) => (ws.readyState === WebSocket.OPEN ? r() : ws.addEventListener("open", r, { once: true })));

  let seq = 0;
  const send = (method, params) => {
    const id = ++seq;
    ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${method} 超时`)), 30000);
      const onMessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id !== id) return;
        clearTimeout(timer);
        ws.removeEventListener("message", onMessage);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      };
      ws.addEventListener("message", onMessage);
    });
  };
  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? "页面抛错");
    return result?.result?.value;
  };
  const shot = async (name) => {
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    const file = path.join(OUT, name);
    fs.writeFileSync(file, Buffer.from(data, "base64"));
    console.log("截图:", file);
  };

  await send("Page.enable", {});
  await send("Runtime.enable", {});
  await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });

  // 回主页
  await evaluate(`[...document.querySelectorAll('[data-act="nav"]')].find(n => n.dataset.view === "home")?.click()`);
  await sleep(1200);
  await shot("p1-home-runner.png");

  // 设置 → 外观 → 插件卡
  await evaluate(`[...document.querySelectorAll('[data-act="nav"]')].find(n => n.dataset.view === "settings")?.click()`);
  await sleep(800);
  await evaluate(`document.querySelector('[data-act="set-tab"][data-tab="look"]')?.click()`);
  await sleep(900);
  await evaluate(`document.querySelector("[data-nl-runner-card]")?.scrollIntoView({ block: "center" })`);
  await sleep(500);
  await shot("p2-settings-card.png");

  ws.close();
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
