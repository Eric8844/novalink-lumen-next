/** 真机复核：整合包里能不能看到版本清单、有没有「下载」行，以及前置卡是不是排在版本清单上面。 */
const PORT = Number(process.env.CDP_PORT || 9335);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && /^(http|tauri|https)/.test(t.url));
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.readyState === WebSocket.OPEN ? r() : ws.addEventListener("open", r, { once: true })));
let id = 0;
const pend = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    pend.get(m.id)(m);
    pend.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id;
    pend.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const ev = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  return r.result?.result?.value;
};
const click = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.click(), true`);
const shot = async (path) => {
  const r = await send("Page.captureScreenshot", { format: "png" });
  const { writeFile, mkdir } = await import("node:fs/promises");
  await mkdir(path.replace(/[\\/][^\\/]+$/, ""), { recursive: true });
  await writeFile(path, Buffer.from(r.result.data, "base64"));
};

await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });

await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click(), true`);
await sleep(900);
await ev(`[...document.querySelectorAll('.mtab[data-act="dl-tab"]')].find((b) => b.textContent.includes('整合包'))?.click(), true`);
await sleep(2600);
const cards = await ev(`document.querySelectorAll('.rcard').length`);
await click('.rcard[data-act="open-res"]');
await sleep(11000);
const pack = await ev(`(() => {
  const sheet = document.querySelector('.res-sheet');
  const vers = sheet?.querySelector('.res-vers');
  const rows = vers ? vers.querySelectorAll('.vrow').length : 0;
  const groups = vers ? vers.querySelectorAll('.vgroup-t, .vgroup').length : 0;
  const empty = vers ? vers.textContent.trim().slice(0, 80) : '';
  return {
    open: !!sheet,
    rows,
    groups,
    empty,
    downloadButtons: sheet ? sheet.querySelectorAll('[data-act="download-res"]').length : 0,
    packButton: sheet ? !!sheet.querySelector('[data-act="pack-install"]') : false,
  };
})()`);
await shot(`${process.env.TEMP}\\nl-packfix\\p1-pack-sheet.png`);

await click('[data-act="close-res"]');
await sleep(600);
await ev(`[...document.querySelectorAll('.mtab[data-act="dl-tab"]')].find((b) => b.textContent.includes('模组'))?.click(), true`);
await sleep(2600);
await click('.rcard[data-act="open-res"]');
await sleep(9000);
const order = await ev(`(() => {
  const sheet = document.querySelector('.res-sheet');
  if (!sheet) return { open: false };
  const deps = sheet.querySelector('.deps');
  const vers = sheet.querySelector('.res-vers');
  const top = (el) => (el ? Math.round(el.getBoundingClientRect().top) : null);
  return {
    open: true,
    hasDeps: !!deps,
    depsTop: top(deps),
    versTop: top(vers),
    depsAbove: deps && vers ? deps.getBoundingClientRect().top < vers.getBoundingClientRect().top : null,
  };
})()`);
await shot(`${process.env.TEMP}\\nl-packfix\\p2-mod-sheet.png`);

console.log(JSON.stringify({ cards, pack, order }, null, 2));
ws.close();
