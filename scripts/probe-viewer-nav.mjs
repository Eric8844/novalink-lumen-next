// 复现「查看器翻不回上一张」：打印每次点击前后的计数与 data-index
const PORT = process.env.CDP_PORT || "9336";
const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === "page" && t.url.includes("5174")) || targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => (ws.readyState === WebSocket.OPEN ? resolve() : ws.addEventListener("open", resolve, { once: true })));
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  const done = waiting.get(msg.id);
  if (done) {
    waiting.delete(msg.id);
    done(msg);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++seq;
    waiting.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || "eval failed");
  return r.result?.result?.value;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = () =>
  evaluate(`(() => {
    const v = document.querySelector(".shot-layer .viewer") || document.querySelector(".viewer");
    if (!v) return { viewer: false };
    const nav = v.querySelectorAll(".viewer-nav").length;
    return { viewer: true, count: v.querySelector(".viewer-count")?.textContent, index: v.dataset.index, nav, src: (v.querySelector(".viewer-stage img")?.getAttribute("src") || "").slice(0, 40) };
  })()`);

// 打开第一张图的查看器
await evaluate(`(async () => {
  const btns = [...document.querySelectorAll("[data-act='open-shot']")];
  if (btns[0]) btns[0].click();
  return btns.length;
})()`);
await sleep(600);
console.log("open", JSON.stringify(await state()));

await evaluate(`document.querySelector(".viewer-nav.next")?.click()`);
await sleep(500);
console.log("after next", JSON.stringify(await state()));

await evaluate(`document.querySelector(".viewer-nav.prev")?.click()`);
await sleep(500);
console.log("after prev", JSON.stringify(await state()));

await evaluate(`document.querySelector(".viewer-nav.prev")?.click()`);
await sleep(500);
console.log("after prev2", JSON.stringify(await state()));

await evaluate(`document.querySelector(".viewer-x")?.click()`);
ws.close();
