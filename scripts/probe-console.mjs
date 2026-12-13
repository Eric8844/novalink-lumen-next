// 打开预览页并收集所有控制台消息（包括 vite 的报错）
import { spawn } from "node:child_process";

const APP = "http://127.0.0.1:5174/";
const PORT = 9364;
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const profile = `${process.env.TEMP}\\nl-probe-console`;
spawn(
  edge,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "--disable-gpu",
    "--no-first-run",
    "about:blank",
  ],
  { stdio: "ignore" },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let page = null;
for (let i = 0; i < 40; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page");
    if (page) break;
  } catch {
    /* not ready */
  }
  await sleep(250);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));

const lines = [];
ws.addEventListener("message", (event) => {
  const msg = JSON.parse(event.data);
  if (msg.method === "Runtime.consoleAPICalled") {
    lines.push(
      `[${msg.params.type}] ` +
        (msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" "),
    );
  }
  if (msg.method === "Runtime.exceptionThrown") {
    lines.push(`[exception] ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`);
  }
  if (msg.method === "Log.entryAdded") {
    lines.push(`[log:${msg.params.entry.level}] ${msg.params.entry.text}`);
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
await send("Log.enable");
await send("Page.enable");
await send("Page.navigate", { url: APP });
await sleep(9000);

const state = await send("Runtime.evaluate", {
  expression: `JSON.stringify({ len: document.body.innerHTML.length, navs: document.querySelectorAll('.nav').length })`,
  returnByValue: true,
});

console.log("state:", state.result.value);
console.log("lines:", JSON.stringify(lines.slice(0, 12), null, 2));
ws.close();
process.exit(0);
