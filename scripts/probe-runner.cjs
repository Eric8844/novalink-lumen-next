// 检查「奔跑吧，角色」插件是否真的跑起来了（真机 CDP 9335）
const PORT = process.env.CDP_PORT ?? "9335";
const MAIN = "http://tauri.localhost/";

async function targets() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  return res.json();
}

async function evaluate(ws, expression) {
  const id = Math.floor(Math.random() * 1e6);
  ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("evaluate 超时")), 20000);
    const onMessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== id) return;
      clearTimeout(timer);
      ws.removeEventListener("message", onMessage);
      if (msg.error) reject(new Error(msg.error.message));
      else if (msg.result?.exceptionDetails) reject(new Error(msg.result.exceptionDetails.exception?.description ?? "页面里抛错了"));
      else resolve(msg.result?.result?.value);
    };
    ws.addEventListener("message", onMessage);
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

(async () => {
  const list = await targets();
  const main = list.find((t) => t.url === MAIN) ?? list.find((t) => t.url.includes("tauri.localhost"));
  if (!main) throw new Error("没找到主窗口");
  const ws = new WebSocket(main.webSocketDebuggerUrl);
  await new Promise((resolve) => (ws.readyState === WebSocket.OPEN ? resolve() : ws.addEventListener("open", resolve, { once: true })));
  await evaluate(ws, "location.reload()").catch(() => {});
  await sleep(2500);

  const stage = await evaluate(
    ws,
    `(() => {
      const stage = document.querySelector(".avatar-stage");
      if (!stage) return { stage: false };
      const leg = stage.querySelector(".part-legR");
      const arm = stage.querySelector(".part-armL");
      const style = leg ? getComputedStyle(leg) : null;
      return {
        stage: true,
        flag: stage.dataset.nlRunner ?? null,
        step: stage.style.getPropertyValue("--nl-runner-step") || null,
        legAnim: style ? style.animationName + " " + style.animationDuration + " " + style.animationIterationCount : null,
        armAnim: arm ? getComputedStyle(arm).animationName : null,
        varStep: getComputedStyle(stage).getPropertyValue("--nl-runner-step").trim(),
      };
    })()`,
  );
  console.log("人物模型:", JSON.stringify(stage));

  const plugins = await evaluate(ws, `window.__TAURI__.core.invoke("lumen_plugins_scan")`);
  const views = (plugins?.plugins ?? []).map((p) => ({ id: p.id, name: p.name, enabled: p.enabled, reason: p.disabledReason }));
  console.log("插件列表:", JSON.stringify(views));
  const errors = (plugins?.report ?? []).filter((r) => r && r.kind !== "info");
  console.log("插件报告:", JSON.stringify(errors).slice(0, 400));

  // 进设置 → 外观，看插件卡在不在
  const card = await evaluate(
    ws,
    `(async () => {
      const rail = [...document.querySelectorAll('[data-act="nav"]')].find((n) => n.dataset.view === "settings");
      rail?.click();
      await new Promise((r) => setTimeout(r, 700));
      const tab = document.querySelector('[data-act="set-tab"][data-tab="look"]');
      tab?.click();
      await new Promise((r) => setTimeout(r, 700));
      const card = document.querySelector("[data-nl-runner-card]");
      return {
        card: Boolean(card),
        title: card?.querySelector(".nl-runner-head b")?.textContent ?? null,
        switchText: card?.querySelector("[data-nl-runner-toggle]")?.textContent ?? null,
        speeds: card ? [...card.querySelectorAll("[data-nl-runner-speed]")].map((c) => c.textContent) : [],
      };
    })()`,
  );
  console.log("设置卡:", JSON.stringify(card));

  ws.close();
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
