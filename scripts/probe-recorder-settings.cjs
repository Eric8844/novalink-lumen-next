const http = require("http");
const url = "http://127.0.0.1:9335/json/list";

function get(path) {
  return new Promise((resolve, reject) => {
    http
      .get(path, (res) => {
        let raw = "";
        res.on("data", (c) => (raw += c));
        res.on("end", () => resolve(raw));
      })
      .on("error", reject);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const list = JSON.parse(await get(url));
  const page = list.find(
    (t) => t.type === "page" && (t.url.includes("tauri://localhost") || t.title.includes("NovaLink")),
  );
  if (!page) throw new Error("no page target");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  const send = (method, params) =>
    new Promise((resolve) => {
      const n = ++id;
      pending.set(n, resolve);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    return r.result?.result?.value;
  };

  const navs = await evaluate(`[...document.querySelectorAll(".nav-list .nav")].map((n) => n.textContent.trim())`);
  console.log("rail:", JSON.stringify(navs));

  await evaluate(`document.querySelector('[data-act="nav"][data-view="settings"]').click()`);
  await sleep(600);
  const tabs = await evaluate(
    `[...document.querySelectorAll(".set-tab")].map((t) => ({ t: t.textContent.trim(), icon: Boolean(t.querySelector("svg")) }))`,
  );
  console.log("settings tabs:", JSON.stringify(tabs));

  const clicked = await evaluate(
    `(() => { const t = [...document.querySelectorAll(".set-tab")].find((x) => x.textContent.includes("录制")); if (!t) return "no tab"; t.click(); return "ok"; })()`,
  );
  console.log("open recorder tab:", clicked);
  await sleep(700);

  const before = await evaluate(`(() => { const s = document.querySelector('[data-act="rec-encoder"]'); return s ? s.value : "no select"; })()`);
  const options = await evaluate(
    `[...document.querySelectorAll('[data-act="rec-encoder"] option')].map((o) => o.value).join(",")`,
  );
  console.log("encoder before:", before, "options:", options);
  const next = options.split(",").find((v) => v && v !== before) || before;
  const after = await evaluate(
    `(async () => { const s = document.querySelector('[data-act="rec-encoder"]'); s.value = ${JSON.stringify(next)}; s.dispatchEvent(new Event("change", { bubbles: true })); await new Promise((r) => setTimeout(r, 900)); const again = document.querySelector('[data-act="rec-encoder"]'); return { picked: ${JSON.stringify(next)}, now: again ? again.value : "gone", saved: localStorage.getItem("lumen.recorder.settings") }; })()`,
  );
  console.log("encoder after:", JSON.stringify(after));

  ws.close();
}

main().catch((err) => {
  console.error("probe failed:", err.message);
  process.exit(1);
});
