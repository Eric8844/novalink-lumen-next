// 手动重新启用一个“已经修好”的插件：期望它真的被加载，不再进禁用列表。
const fs = require("fs");
const path = require("path");
const http = require("http");

const PORT = Number(process.env.CDP_PORT || 9335);
const ID = process.env.PLUGIN_ID || "demo.broken-init";

const FIXED_SOURCE = `export function init(host) {
  host.log("info", "修好之后的 ${ID} 跑起来了");
  return {
    hooks: {
      "app.routeChanged": async (payload, next) => {
        host.log("info", "页面切到了 " + String(payload && payload.view));
        return next();
      },
    },
  };
}
`;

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
  const pluginDir = path.join(process.env.APPDATA, "com.novalink.lumennext", "plugins", ID);
  fs.writeFileSync(path.join(pluginDir, "index.js"), FIXED_SOURCE, "utf8");
  fs.rmSync(path.join(pluginDir, ".disabled"), { force: true });

  let ws = await attach();
  await evaluate(
    ws,
    `(async () => {
      await window.__TAURI__.core.invoke("lumen_plugin_set_enabled", { id: ${JSON.stringify(ID)}, enabled: true });
      return true;
    })()`,
  );
  ws.close();
  await wait(500);

  ws = await attach();
  await command(ws, "Page.enable", {});
  await command(ws, "Page.reload", { ignoreCache: true });
  await wait(9000);

  ws = await attach();
  await wait(600);
  const scene = await evaluate(ws, `window.__TAURI__.core.invoke("lumen_plugins_scan")`);
  const logs = await evaluate(ws, `window.__TAURI__.core.invoke("lumen_plugin_log")`);
  const view = scene.plugins.find((item) => item.id === ID);
  const mine = logs.filter((item) => item.plugin === ID);
  console.log(
    JSON.stringify(
      {
        plugin: { enabled: view?.enabled, disabledReason: view?.disabledReason, hooks: view?.hooks, healCount: view?.healCount },
        restartRecommended: scene.restartRecommended,
        logEntries: mine.slice(0, 3).map((item) => ({ kind: item.kind, fused: item.fused, message: item.message })),
      },
      null,
      2,
    ),
  );
  ws.close();
  process.exit(0);
}

main().catch((error) => {
  console.error("FAILED:", error.message);
  process.exit(1);
});
