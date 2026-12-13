/* 真机探针：看插件扫描结果、面板内容、以及自愈链路是否走过 */
const CDP = process.env.CDP_PORT || "9335";

async function targets() {
  const r = await fetch(`http://127.0.0.1:${CDP}/json/list`);
  return r.json();
}

async function main() {
  const list = await targets();
  const page = list.find((t) => String(t.url || "").includes("tauri.localhost")) || list[0];
  if (!page) throw new Error("没有可连的页面");
  console.log("target:", page.url);

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", rej, { once: true });
  });

  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });

  const send = (method, params = {}) =>
    new Promise((res) => {
      const mid = ++id;
      pending.set(mid, res);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });

  const evaluate = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) {
      return { error: r.result.exceptionDetails.exception?.description ?? "threw" };
    }
    return r.result?.result?.value;
  };

  console.log("scan:", JSON.stringify(await evaluate(`window.__TAURI__.core.invoke("lumen_plugins_scan")`)));
  console.log(
    "panel:",
    JSON.stringify(
      await evaluate(`(() => {
        const cards = [...document.querySelectorAll("[data-plugin]")].map((c) => c.dataset.plugin);
        const navOn = document.querySelector('[data-act="nav"][data-view="plugins"]');
        return { cards, hasNav: !!navOn, view: location.hash };
      })()`),
    ),
  );
  console.log("log:", JSON.stringify(await evaluate(`window.__TAURI__.core.invoke("lumen_plugin_log", 12)`)));
  ws.close();
}

main().catch((e) => {
  console.error("probe failed:", e.message);
  process.exit(1);
});
