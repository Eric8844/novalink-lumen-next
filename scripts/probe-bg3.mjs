// 直接看 .bg-media 的背景图地址能不能取到（200 还是 404），这是「换了背景没反应」的关键。
const PORT = process.env.CDP_PORT ?? "9335";
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page" && t.url.startsWith("http://tauri.localhost"));
const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0;
const waiting = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && waiting.has(msg.id)) {
    waiting.get(msg.id)(msg);
    waiting.delete(msg.id);
  }
});
await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++seq;
    waiting.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "evaluate failed");
  return r.result?.result?.value;
};
await send("Runtime.enable");
const out = await evaluate(`(async () => {
  const media = document.querySelector(".bg-media");
  const url = media ? getComputedStyle(media).backgroundImage.replace(/^url\\(["']?|["']?\\)$/g, "") : "";
  let status = "";
  try { const r = await fetch(url); status = r.status + " " + (r.headers.get("content-type") || ""); } catch (e) { status = "fetch failed: " + e.message; }
  return { url, status, opacity: getComputedStyle(document.querySelector(".bg-shade") || document.body).opacity,
    size: media ? media.getBoundingClientRect().width + "x" + media.getBoundingClientRect().height : "" };
})()`);
console.log(JSON.stringify(out, null, 2));
ws.close();
