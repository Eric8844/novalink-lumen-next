const http = require("http");

function get(path) {
  return new Promise((resolve, reject) => {
    http.get(path, (res) => {
      let raw = "";
      res.on("data", (c) => (raw += c));
      res.on("end", () => resolve(raw));
    }).on("error", reject);
  });
}

async function main() {
  const list = JSON.parse(await get("http://127.0.0.1:9335/json/list"));
  const page = list.find((t) => t.type === "page" && (t.url.includes("tauri://localhost") || t.title.includes("NovaLink")));
  if (!page) throw new Error("no page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  const send = (method, params) => new Promise((resolve) => {
    const n = ++id; pending.set(n, resolve);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    return r.result?.result?.value ?? r.result?.exceptionDetails?.text;
  };

  console.log("version:", await ev(`window.__TAURI__.core.invoke("lumen_update_prefs").then((p) => p.version)`));
  const info = await ev(`window.__TAURI__.core.invoke("lumen_update_check", { force: true })`);
  console.log("check:", JSON.stringify(info));
  ws.close();
}

main().catch((e) => { console.error("probe failed:", e.message); process.exit(1); });
