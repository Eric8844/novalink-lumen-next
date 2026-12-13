// 看主页人物模型到底渲染成什么（确认皮肤贴到了方块上）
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

const info = await evaluate(`(() => {
  const stage = document.querySelector("[data-avatar] .avatar-stage");
  if (!stage) return { stage: false };
  const faces = [...stage.querySelectorAll("i.face")].filter((el) => /url\\(/.test(el.style.backgroundImage));
  const withSkin = faces.filter((el) => el.style.backgroundImage.includes("data:image/png"));
  const name = document.querySelector("[data-avatar] .avatar-tag b");
  return {
    stage: true,
    faces: faces.length,
    withSkin: withSkin.length,
    sample: withSkin[0] ? withSkin[0].style.backgroundImage.slice(22, 60) : "",
    name: name ? name.textContent : "",
  };
})()`);

console.log(JSON.stringify(info, null, 2));
ws.close();
