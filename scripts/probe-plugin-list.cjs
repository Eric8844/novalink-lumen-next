const http = require("http");

const getJson = (path) =>
  new Promise((resolve, reject) => {
    http
      .get(path, (res) => {
        let raw = "";
        res.on("data", (c) => (raw += c));
        res.on("end", () => resolve(JSON.parse(raw)));
      })
      .on("error", reject);
  });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function session(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  const send = (method, params) =>
    new Promise((resolve) => {
      const n = ++id;
      pending.set(n, resolve);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) return "ERR " + r.result.exceptionDetails.text;
    return JSON.stringify(r.result?.result?.value);
  };
  return { ws, ev };
}

async function main() {
  const targets = await getJson("http://127.0.0.1:9335/json/list");
  const main = targets.find((t) => t.type === "page" && (t.url || "").includes("tauri.localhost"));
  if (!main) throw new Error("no main window");
  const app = await session(main);
  console.log("plugins:", await app.ev('window.__TAURI__.core.invoke("lumen_plugin_list").then((v) => v.map((x) => x.id + "@" + x.version))'));
  console.log("rail:", await app.ev('[...document.querySelectorAll(".rail [data-act]")].map((b) => b.getAttribute("data-act") + ":" + (b.textContent || "").trim()).join(",")'));
  await sleep(100);
  app.ws.close();
}

main().catch((e) => {
  console.error("failed:", e.message);
  process.exit(1);
});
