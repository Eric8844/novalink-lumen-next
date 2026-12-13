// 把主页的 DOM 结构打出来，确认缺了什么
import { spawn } from "node:child_process";

const APP = "http://127.0.0.1:5174/";
const PORT = 9365;
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const profile = `${process.env.TEMP}\\nl-probe-home`;
spawn(
  edge,
  ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--disable-gpu", "--no-first-run", "about:blank"],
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
await send("Page.navigate", { url: APP });
await sleep(9000);

const dump = await send("Runtime.evaluate", {
  expression: `JSON.stringify({
    bodyStart: document.body.innerText.slice(0, 200),
    home: document.querySelector(".home")?.innerHTML.slice(0, 1200) ?? null,
    selects: [...document.querySelectorAll("select")].map((s) => s.id || s.className).slice(0, 6),
    buttons: [...document.querySelectorAll(".home-stage button")].map((b) => b.textContent.trim().slice(0, 14)).slice(0, 8),
  })`,
  returnByValue: true,
});
console.log(dump.result.value);
ws.close();
process.exit(0);
