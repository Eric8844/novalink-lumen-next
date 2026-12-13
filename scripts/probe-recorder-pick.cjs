const http = require("http");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  if (!page) throw new Error("no page target");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  const send = (method, params) => new Promise((resolve) => {
    const n = ++id; pending.set(n, resolve);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.text };
    return r.result?.result?.value;
  };

  await ev(`document.querySelector('[data-act="nav"][data-view="settings"]').click()`);
  await sleep(600);
  await ev(`(() => { const t = [...document.querySelectorAll(".set-tab")].find((x) => x.textContent.includes("录制")); if (t) t.click(); })()`);
  await sleep(700);
  console.log("encoder select:", JSON.stringify(await ev(`(() => { const s = document.querySelector('[data-act="rec-encoder"]'); return s ? { value: s.value, first: s.options[0].textContent } : null; })()`)));

  console.log("game state:", JSON.stringify(await ev(`window.__TAURI__.core.invoke("lumen_game_state")`)));
  const started = await ev(`(async () => {
    const s = await window.__TAURI__.core.invoke("lumen_record_settings");
    try { const name = await window.__TAURI__.core.invoke("lumen_record_start", { settings: s }); return { ok: name }; }
    catch (e) { return { err: String(e) }; }
  })()`);
  console.log("start:", JSON.stringify(started));
  await sleep(2500);
  const state = await ev(`window.__TAURI__.core.invoke("lumen_record_state")`);
  console.log("state:", JSON.stringify(state));
  ws.close();
}

main().catch((e) => { console.error("probe failed:", e.message); process.exit(1); });
