// 清掉市场缓存后重新拉一次，确认商店里只剩「奔跑吧，角色」
const PORT = process.env.CDP_PORT ?? "9335";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const main = list.find((t) => t.url.includes("tauri.localhost"));
  if (!main) throw new Error("没找到主窗口");
  const ws = new WebSocket(main.webSocketDebuggerUrl);
  await new Promise((r) => (ws.readyState === WebSocket.OPEN ? r() : ws.addEventListener("open", r, { once: true })));

  let seq = 0;
  const evaluate = (expression) => {
    const id = ++seq;
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("evaluate 超时")), 30000);
      const onMessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id !== id) return;
        clearTimeout(timer);
        ws.removeEventListener("message", onMessage);
        if (msg.error) reject(new Error(msg.error.message));
        else if (msg.result?.exceptionDetails) reject(new Error(msg.result.exceptionDetails.exception?.description ?? "页面抛错"));
        else resolve(msg.result?.result?.value);
      };
      ws.addEventListener("message", onMessage);
    });
  };

  const market = await evaluate(
    `window.__TAURI__.core.invoke("lumen_plugin_market", { refresh: true, query: null })`,
  );
  const items = (market?.items ?? market ?? []).map((m) => ({ id: m.id, name: m.name, repo: m.repo, version: m.version, installed: m.installed }));
  console.log("商店条目:", JSON.stringify(items, null, 1));

  const scene = await evaluate(`window.__TAURI__.core.invoke("lumen_plugins_scan")`);
  console.log("已装:", JSON.stringify((scene?.plugins ?? []).map((p) => ({ id: p.id, enabled: p.enabled }))));
  ws.close();
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
