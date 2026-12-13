// 在预览页（5174）上点开“安装”页，把控制台错误与 DOM 摘要打出来
import { spawn } from "node:child_process";

const APP = "http://127.0.0.1:5174/";
const PORT = 9362;
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const profile = `${process.env.TEMP}\\nl-probe-page`;
const child = spawn(
  edge,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "--disable-gpu",
    "--no-first-run",
    "--window-size=1180,780",
    APP,
  ],
  { stdio: "ignore" },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let page = null;
for (let i = 0; i < 40; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page" && t.url.startsWith(APP));
    if (page) break;
  } catch {
    /* not ready */
  }
  await sleep(250);
}
if (!page) {
  console.error("no page");
  child.kill();
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});

const problems = [];
ws.addEventListener("message", (event) => {
  const msg = JSON.parse(event.data);
  if (msg.method === "Runtime.exceptionThrown") {
    problems.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
  }
  if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
    problems.push((msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" "));
  }
});

let seq = 0;
function send(method, params = {}) {
  return new Promise((resolve) => {
    const id = (seq += 1);
    const onMessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== id) return;
      ws.removeEventListener("message", onMessage);
      resolve(msg.result);
    };
    ws.addEventListener("message", onMessage);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

await send("Runtime.enable");
await send("Page.enable");
await sleep(1500);
await send("Runtime.evaluate", {
  expression: `document.querySelector('[data-act="nav"][data-view="install"]')?.click()`,
  userGesture: true,
});
await sleep(1200);

const summary = await send("Runtime.evaluate", {
  expression: `JSON.stringify({
    view: document.querySelector('.panel')?.getAttribute('data-view') ?? null,
    chips: document.querySelectorAll('.chip').length,
    rows: document.querySelectorAll('#list-region .row').length,
    head: document.querySelector('.head-title')?.textContent ?? null,
    html: (document.querySelector('.panel')?.innerHTML ?? '').slice(0, 240),
  })`,
  returnByValue: true,
});

console.log("summary:", summary.result.value);
console.log("problems:", JSON.stringify(problems.slice(0, 4), null, 2));
ws.close();
child.kill();
process.exit(0);
