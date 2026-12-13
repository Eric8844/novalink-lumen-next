// 熔断自测：重新启用一个刚坏掉的插件，2 分钟内应当只记日志、不再重启。
const fs = require("fs");
const path = require("path");
const http = require("http");

const PORT = process.env.CDP_PORT || 9335;

function getJson(pathname) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: "127.0.0.1", port: PORT, path: pathname }, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => {
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
      });
    });
    req.on("error", reject);
    req.setTimeout(4000, () => req.destroy(new Error("timeout")));
  });
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  return ws;
}

let seq = 0;
function evaluate(ws, expression) {
  return new Promise((resolve, reject) => {
    const id = (seq += 1);
    const onMessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== id) return;
      ws.removeEventListener("message", onMessage);
      if (msg.error) return reject(new Error(JSON.stringify(msg.error)));
      const result = msg.result?.result;
      if (msg.result?.exceptionDetails) {
        return reject(new Error(msg.result.exceptionDetails.exception?.description || "eval failed"));
      }
      resolve(result?.value);
    };
    ws.addEventListener("message", onMessage);
    ws.send(
      JSON.stringify({
        id,
        method: "Runtime.evaluate",
        params: { expression, awaitPromise: true, returnByValue: true, userGesture: true },
      }),
    );
  });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const targets = await getJson("/json/list");
  const target = targets.find((item) => item.type === "page" && item.url.includes("tauri.localhost"));
  if (!target) throw new Error("找不到应用窗口");
  const ws = await connect(target.webSocketDebuggerUrl);

  const before = await evaluate(ws, `window.__TAURI__.core.invoke("lumen_plugins_scan")`);
  const healBefore = JSON.parse(fs.readFileSync(healPath(), "utf8"));

  // 2 分钟熔断窗口内：重新启用刚坏掉的插件
  await evaluate(
    ws,
    `(async () => {
      await window.__TAURI__.core.invoke("lumen_plugin_set_enabled", { id: "demo.broken-init", enabled: true });
      return true;
    })()`,
  );
  await wait(3500);

  const after = await evaluate(ws, `window.__TAURI__.core.invoke("lumen_plugins_scan")`);
  const logs = await evaluate(ws, `window.__TAURI__.core.invoke("lumen_plugin_log")`);
  const healAfter = JSON.parse(fs.readFileSync(healPath(), "utf8"));

  const view = after.plugins.find((p) => p.id === "demo.broken-init");
  const initLogs = logs.filter((entry) => entry.plugin === "demo.broken-init" && entry.kind === "init");
  const newest = initLogs[0];

  console.log(
    JSON.stringify(
      {
        healBefore: { fused: healBefore.fused, recent: Object.keys(healBefore.recent || healBefore.plugins || {}).length },
        healAfter: { fused: healAfter.fused, recent: Object.keys(healAfter.recent || healAfter.plugins || {}).length },
        scene: { restartRecommended: after.restartRecommended, heal: after.heal },
        plugin: {
          enabled: view.enabled,
          disabledReason: view.disabledReason,
          healCount: view.healCount,
        },
        newestLog: newest ? { kind: newest.kind, message: newest.message, fused: newest.fused, at: newest.at } : null,
      },
      null,
      2,
    ),
  );
  ws.close();
}

function healPath() {
  return path.join(process.env.APPDATA, "com.novalink.lumennext", "plugin-heal.json");
}

main().catch((error) => {
  console.error("FAILED:", error.message);
  process.exit(1);
});
