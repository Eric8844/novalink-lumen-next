// 熔断实测：把一个“刚坏过”的插件重新启用，再走一遍启动流程。
// 期望：只记日志（fused:true），进程不重启。
const http = require("http");

const PORT = Number(process.env.CDP_PORT || 9335);
const PLUGIN = process.env.PLUGIN_ID || "demo.broken-init";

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
function command(ws, method, params) {
  return new Promise((resolve, reject) => {
    const id = (seq += 1);
    const onMessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== id) return;
      ws.removeEventListener("message", onMessage);
      if (msg.error) return reject(new Error(JSON.stringify(msg.error)));
      resolve(msg.result);
    };
    ws.addEventListener("message", onMessage);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(ws, expression) {
  const result = await command(ws, "Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || "eval failed");
  return result?.result?.value;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function attach() {
  const targets = await getJson("/json/list");
  const target = targets.find((item) => item.type === "page" && item.url.includes("tauri.localhost"));
  if (!target) throw new Error("找不到应用窗口");
  return connect(target.webSocketDebuggerUrl);
}

async function main() {
  let ws = await attach();
  await evaluate(
    ws,
    `(async () => {
      await window.__TAURI__.core.invoke("lumen_plugin_set_enabled", { id: ${JSON.stringify(PLUGIN)}, enabled: true });
      return true;
    })()`,
  );
  ws.close();
  await wait(400);

  // 重新走一遍启动流程（窗口重载 = 前端重新加载所有启用的插件）
  ws = await attach();
  await command(ws, "Page.enable", {});
  await command(ws, "Page.reload", { ignoreCache: true });
  await wait(9000);

  ws = await attach();
  await wait(800);
  const scene = await evaluate(ws, `window.__TAURI__.core.invoke("lumen_plugins_scan")`);
  const logs = await evaluate(ws, `window.__TAURI__.core.invoke("lumen_plugin_log")`);
  ws.close();

  const mine = logs.filter((item) => item.plugin === PLUGIN);
  const newest = mine[0];
  const view = scene.plugins.find((item) => item.id === PLUGIN);
  console.log(
    JSON.stringify(
      {
        newest: newest
          ? { kind: newest.kind, fused: newest.fused, message: newest.message, at: newest.at }
          : null,
        plugin: { enabled: view?.enabled, disabledReason: view?.disabledReason, healCount: view?.healCount },
        restartRecommended: scene.restartRecommended,
        fusedEntries: mine.filter((item) => item.fused).length,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error("FAILED:", error.message);
  process.exit(1);
});
