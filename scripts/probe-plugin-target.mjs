// 探针：看看插件页那个 asset.localhost 的 iframe 在 CDP 里是不是独立 target。
// 是的话，就能直接进去调 record.start，看它把哪句话交回来。（用 Node 自带的 WebSocket，不依赖 ws 包）
const PORT = Number(process.env.CDP_PORT || 9345);

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue = [];
    let waiter = null;
    ws.addEventListener("message", (e) => {
      const msg = JSON.parse(typeof e.data === "string" ? e.data : String(e.data));
      if (waiter) {
        const w = waiter;
        waiter = null;
        w(msg);
      } else queue.push(msg);
    });
    ws.addEventListener("error", (e) => reject(new Error("ws error")));
    ws.addEventListener("open", () => {
      let id = 0;
      const pending = new Map();
      const pump = () => {
        if (waiter) return;
        const msg = queue.shift();
        if (!msg) return;
        const p = msg.id && pending.get(msg.id);
        if (p) {
          pending.delete(msg.id);
          waiter = (next) => {
            p(next);
            pump();
          };
          waiter(msg);
        } else pump();
      };
      const send = (method, params = {}, sessionId) =>
        new Promise((res, rej) => {
          const mid = ++id;
          pending.set(mid, (msg) => (msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result)));
          ws.send(JSON.stringify(sessionId ? { id: mid, method, params, sessionId } : { id: mid, method, params }));
          setTimeout(() => {
            if (pending.has(mid)) {
              pending.delete(mid);
              rej(new Error(method + " timeout"));
            }
          }, 20000);
        });
      setInterval(pump, 20);
      resolve({ send, close: () => ws.close() });
    });
  });
}

const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = list.find((t) => t.type === "page");
if (!page) {
  console.log("没有页面 target");
  process.exit(1);
}
const { send, close } = await connect(page.webSocketDebuggerUrl);
await send("Target.setDiscoverTargets", { discover: true });
await new Promise((r) => setTimeout(r, 800));
const { targetInfos } = await send("Target.getTargets");
for (const t of targetInfos) console.log("target:", t.type, t.url.slice(0, 100));

const plugin = targetInfos.find((t) => t.url.includes("asset.localhost") && t.url.includes("plugins"));
if (!plugin) {
  console.log("插件页不在 target 列表里");
  close();
  process.exit(0);
}
const { sessionId } = await send("Target.attachToTarget", { targetId: plugin.targetId, flatten: true });
const evalIn = async (expression) => {
  const out = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
  if (out.exceptionDetails) return "✗ " + out.exceptionDetails.text + " " + (out.exceptionDetails.exception?.description ?? "");
  return out.result?.value;
};
console.log("标题:", await evalIn("document.title"));
console.log("按钮:", await evalIn(`[...document.querySelectorAll("button")].map(b=>b.textContent.trim()).join(" | ")`));
console.log("问题行:", await evalIn(`document.querySelector(".problem")?.textContent?.trim() ?? "(无)"`));
console.log("record.state:", JSON.stringify(await evalIn(`window.lumen.call("record.state").then(v=>({recording:v.state.recording,audio:v.settings.audio,devices:v.devices,playing:v.state.playing,game:v.state.game})).catch(e=>({error:String(e.message||e)}))`)));
console.log("record.start:", JSON.stringify(await evalIn(`window.lumen.call("record.start",{audio:"system",fps:60}).then(()=>"ok").catch(e=>String(e.message||e))`)));
console.log("record.stop:", JSON.stringify(await evalIn(`window.lumen.call("record.stop").then(()=>"ok").catch(e=>String(e.message||e))`)));
await new Promise((r) => setTimeout(r, 600));
console.log("问题行(后):", await evalIn(`document.querySelector(".problem")?.textContent?.trim() ?? "(无)"`));
close();
