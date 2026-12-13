// 真机探针：录制是否已经完全由插件负责
// 用法：先带 --remote-debugging-port=9335 启动 release，再 node scripts/probe-recorder-plugin.cjs
const http = require("http");

function getJson(path) {
  return new Promise((resolve, reject) => {
    http.get(path, (res) => {
      let raw = "";
      res.on("data", (c) => (raw += c));
      res.on("end", () => {
        try {
          resolve(JSON.parse(raw));
        } catch (err) {
          reject(err);
        }
      });
    }).on("error", reject);
  });
}

async function session(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  const send = (method, params) =>
    new Promise((resolve) => {
      const n = ++id;
      pending.set(n, resolve);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    return r.result?.result?.value ?? r.result?.exceptionDetails?.text;
  };
  return { ws, ev };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const targets = await getJson("http://127.0.0.1:9335/json/list");
  const main = targets.find((t) => t.type === "page" && (t.url.includes("tauri://localhost") || t.title.includes("NovaLink")));
  if (!main) throw new Error("找不到主窗口");
  const app = await session(main);

  const tabs = await app.ev(`[...document.querySelectorAll(".set-tab")].map((b) => b.textContent.trim())`);
  console.log("设置分区:", JSON.stringify(tabs));
  console.log("页面里有录制分区:", await app.ev(`!!document.querySelector('[data-act="set-tab"][data-tab="record"]')`));
  console.log("页面里有内置录制卡:", await app.ev(`!!document.querySelector('[data-block="recorder"]')`));

  const nav = await app.ev(`[...document.querySelectorAll(".rail [data-act]")].map((b) => b.getAttribute("data-act") + ":" + (b.textContent || "").trim())`);
  console.log("左栏:", JSON.stringify(nav));

  const clicked = await app.ev(`(() => { const b = document.querySelector('[data-act="plugin-nav"][data-nav="recorder"]'); if (!b) return false; b.click(); return true; })()`);
  console.log("点到录制插件页:", clicked);
  await sleep(2500);

  const after = await getJson("http://127.0.0.1:9335/json/list");
  const frame = after.find((t) => (t.url || "").includes("ui/page.html"));
  console.log("插件页 iframe:", frame ? frame.url.split("/").slice(-2).join("/") : "（没找到）");
  if (frame) {
    const page = await session(frame);
    console.log("编码器选项:", await page.ev(`document.querySelectorAll("#encoder option").length`));
    console.log("当前编码器:", await page.ev(`document.getElementById("encoder") && document.getElementById("encoder").value`));
    console.log("有换文件夹按钮:", await page.ev(`!!document.getElementById("dir-pick")`));
    console.log("存放位置:", await page.ev(`document.getElementById("dir-path") && document.getElementById("dir-path").textContent`));
    console.log("页面报错:", await page.ev(`window.__err || ""`));
    page.ws.close();
  }
  app.ws.close();
}

main().catch((e) => {
  console.error("probe failed:", e.message);
  process.exit(1);
});
