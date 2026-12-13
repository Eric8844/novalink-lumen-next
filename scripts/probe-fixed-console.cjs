// 证据采集：重载后监听控制台，确认“修好的插件”真的执行了 init 与钩子。
const http = require("http");

const PORT = Number(process.env.CDP_PORT || 9335);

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

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const targets = await getJson("/json/list");
  const target = targets.find((item) => item.type === "page" && item.url.includes("tauri.localhost"));
  if (!target) throw new Error("找不到应用窗口");
  const ws = await connect(target.webSocketDebuggerUrl);

  const messages = [];
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method !== "Runtime.consoleAPICalled") return;
    const text = (msg.params.args || [])
      .map((arg) => (arg.value !== undefined ? String(arg.value) : arg.description || ""))
      .join(" ");
    messages.push(text);
  });
  ws.send(JSON.stringify({ id: 1, method: "Runtime.enable", params: {} }));
  ws.send(JSON.stringify({ id: 2, method: "Page.enable", params: {} }));
  await wait(300);
  ws.send(JSON.stringify({ id: 3, method: "Page.reload", params: { ignoreCache: true } }));
  await wait(10000);

  // 切一次页面，让插件的 app.routeChanged 钩子跑起来
  const second = await getJson("/json/list");
  const page = second.find((item) => item.type === "page" && item.url.includes("tauri.localhost"));
  const ws2 = await connect(page.webSocketDebuggerUrl);
  await ws2.send?.(JSON.stringify({ id: 9, method: "Runtime.enable", params: {} }));
  await new Promise((resolve) => {
    ws2.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.method === "Runtime.consoleAPICalled") {
        const text = (msg.params.args || [])
          .map((arg) => (arg.value !== undefined ? String(arg.value) : arg.description || ""))
          .join(" ");
        messages.push(text);
      }
      if (msg.id === 9) resolve();
    });
    ws2.send(JSON.stringify({ id: 9, method: "Runtime.enable", params: {} }));
  });
  await ws2.send(
    JSON.stringify({
      id: 10,
      method: "Runtime.evaluate",
      params: {
        expression: `document.querySelector('[data-act="nav"][data-view="versions"]')?.click() ?? null`,
        returnByValue: true,
        userGesture: true,
      },
    }),
  );
  await wait(3000);

  const mine = messages.filter((line) => line.includes("demo.broken-init") || line.includes("修好之后") || line.includes("页面切到"));
  console.log(JSON.stringify({ collected: messages.length, mine }, null, 2));
  ws.close();
  ws2.close();
  process.exit(0);
}

main().catch((error) => {
  console.error("FAILED:", error.message);
  process.exit(1);
});
