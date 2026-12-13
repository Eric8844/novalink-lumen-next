const PORT = process.env.CDP_PORT ?? "9335";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const main = list.find((t) => t.url.includes("tauri.localhost"));
  const ws = new WebSocket(main.webSocketDebuggerUrl);
  await new Promise((r) => (ws.readyState === WebSocket.OPEN ? r() : ws.addEventListener("open", r, { once: true })));
  let seq = 0;
  const evaluate = (expression) => {
    const id = ++seq;
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), 25000);
      const onMessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id !== id) return;
        clearTimeout(timer);
        ws.removeEventListener("message", onMessage);
        if (msg.result?.exceptionDetails) reject(new Error(msg.result.exceptionDetails.exception?.description));
        else resolve(msg.result?.result?.value);
      };
      ws.addEventListener("message", onMessage);
    });
  };
  console.log("now:", await evaluate(`document.querySelector('.head-title')?.textContent ?? '(none)'`));
  await evaluate(`[...document.querySelectorAll('[data-act="nav"]')].find(n => n.dataset.view === "settings")?.click()`);
  await sleep(900);
  console.log("after settings:", await evaluate(`document.querySelector('.head-title')?.textContent ?? '(none)'`));
  await evaluate(`document.querySelector('[data-act="set-tab"][data-tab="look"]')?.click()`);
  await sleep(1200);
  console.log(
    JSON.stringify(
      await evaluate(`(() => {
        const body = document.querySelector('[data-block="setbody"]');
        return {
          title: document.querySelector('.head-title')?.textContent ?? null,
          hasBody: Boolean(body),
          hasMount: body ? body.innerHTML.includes("settings.afterLook") : null,
          mounts: [...document.querySelectorAll('.plug-mount')].map((m) => m.dataset.mount),
          card: Boolean(document.querySelector("[data-nl-runner-card]")),
          anchorChildren: document.querySelector('[data-mount="settings.afterLook"]')?.children.length ?? null,
        };
      })()`, null, 1),
    ),
  );
  ws.close();
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
