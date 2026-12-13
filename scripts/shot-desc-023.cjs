// 截四张图：列表顶上的「推荐」分段、详情默认一句简介、点「展开全部」之后
const http = require("http");
const fs = require("fs");
const path = require("path");

const OUT = path.join(process.env.TEMP || ".", "nl-shots-023");
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function get(p) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: "127.0.0.1", port: 9335, path: p }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve(body));
    });
    req.on("error", reject);
  });
}

async function main() {
  const list = JSON.parse(await get("/json/list"));
  const page = list.find((t) => t.type === "page" && /tauri\.localhost/.test(t.url));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const msg = JSON.parse(e.data);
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
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    return r.result?.result?.value;
  };
  const shot = async (name) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    const file = path.join(OUT, `${name}.png`);
    fs.writeFileSync(file, Buffer.from(r.result.data, "base64"));
    console.log("shot:", file);
  };

  await ev(`document.querySelector('[data-act="close-res"]')?.click(); true`);
  await sleep(400);
  await ev(`document.querySelector('[data-act="nav"][data-view="install"]')?.click(); true`);
  await sleep(500);
  await ev(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]')?.click(); true`);
  await sleep(2200);
  console.log("sheet still open?", await ev(`Boolean(document.querySelector(".res-sheet"))`));
  await shot("4-list-clean");
  console.log("first card:", await ev(`document.querySelector('.rcard .rcard-title')?.textContent?.trim() || ''`));
  console.log("section:", await ev(`document.querySelector('.rcards-sec')?.textContent?.trim() || ''`));
  ws.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
