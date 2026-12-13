// 熔断自测：把窗口重新加载（相当于“重启后”进入启动流程），
// 此时 demo.broken-init 已启用且刚出错未满 2 分钟 —— 期望只记日志、不再重启进程。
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

async function main() {
  const targets = await getJson("/json/list");
  const target = targets.find((item) => item.type === "page" && item.url.includes("tauri.localhost"));
  if (!target) throw new Error("找不到应用窗口");
  let ws = await connect(target.webSocketDebuggerUrl);

  await command(ws, "Page.enable", {});
  await command(ws, "Page.reload", { ignoreCache: true });
  await wait(9000);

  // 重新连一次（页面重载后旧的 evaluate 目标不可用）
  const again = await getJson("/json/list");
  const fresh = again.find((item) => item.type === "page" && item.url.includes("tauri.localhost"));
  ws = await connect(fresh.webSocketDebuggerUrl);
  await wait(1200);

  const scene = await evaluate(ws, `window.__TAURI__.core.invoke("lumen_plugins_scan")`);
  const logs = await evaluate(ws, `window.__TAURI__.core.invoke("lumen_plugin_log")`);
  const entry = logs.find((item) => item.plugin === "demo.broken-init" && item.kind === "init" && item.fused);
  const view = scene.plugins.find((item) => item.id === "demo.broken-init");

  console.log(
    JSON.stringify(
      {
        scene: {
          restartRecommended: scene.restartRecommended,
          heal: scene.heal ?? null,
        },
        plugin: { enabled: view?.enabled, disabledReason: view?.disabledReason, healCount: view?.healCount },
        fusedLog: entry ? { at: entry.at, kind: entry.kind, fused: entry.fused, message: entry.message } : null,
        initLogs: logs.filter((item) => item.plugin === "demo.broken-init" && item.kind === "init").length,
      },
      null,
      2,
    ),
  );
  ws.close();
}

main().catch((error) => {
  console.error("FAILED:", error.message);
  process.exit(1);
});
