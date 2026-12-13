const PORT = process.env.CDP_PORT ?? "9335";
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
      const timer = setTimeout(() => reject(new Error("timeout")), 20000);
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
  const info = await evaluate(`(() => {
    const card = document.querySelector("[data-nl-runner-card]");
    const anchor = document.querySelector('[data-mount="settings.afterLook"]');
    const scroller = document.querySelector(".panel, .main, .view, #panel");
    return {
      card: Boolean(card),
      cardRect: card ? card.getBoundingClientRect().toJSON() : null,
      anchor: Boolean(anchor),
      anchorRect: anchor ? anchor.getBoundingClientRect().toJSON() : null,
      anchorChildren: anchor ? anchor.children.length : 0,
      scrollTop: scroller ? scroller.scrollTop : null,
      scrollHeight: scroller ? scroller.scrollHeight : null,
      innerHeight: window.innerHeight,
    };
  })()`);
  console.log(JSON.stringify(info, null, 1));
  ws.close();
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
