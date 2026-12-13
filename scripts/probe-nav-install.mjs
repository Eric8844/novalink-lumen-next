// 鐐光€滃畨瑁呪€濋〉涔嬪悗锛岀湅鐪嬬晫闈㈠埌搴曞仠鍦ㄥ摢
import { spawn } from "node:child_process";

const APP = "http://127.0.0.1:5174/";
const PORT = 9363;
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const profile = `${process.env.TEMP}\\nl-probe-page2`;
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

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));

const problems = [];
ws.addEventListener("message", (event) => {
  const msg = JSON.parse(event.data);
  if (msg.method === "Runtime.exceptionThrown") {
    problems.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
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

const evaluate = async (expression) => {
  const result = await send("Runtime.evaluate", { expression, returnByValue: true, userGesture: true, awaitPromise: true });
  if (result?.exceptionDetails) return { error: result.exceptionDetails.exception?.description || "eval failed" };
  return { value: result?.result?.value };
};

await send("Runtime.enable");
await sleep(9000);

console.log("nav buttons:", JSON.stringify((await evaluate(`[...document.querySelectorAll('.nav')].map((b) => b.dataset.view)`)).value));
console.log("before:", JSON.stringify((await evaluate(`document.querySelector('.nav.is-on')?.dataset.view ?? null`)).value));

const clicked = await evaluate(`(() => {
  const btn = document.querySelector('[data-act="nav"][data-view="install"]');
  if (!btn) return "no button";
  btn.click();
  return "clicked";
})()`);
await sleep(1500);
console.log("clicked:", JSON.stringify(clicked));
console.log("after:", JSON.stringify((await evaluate(`document.querySelector('.nav.is-on')?.dataset.view ?? null`)).value));
console.log(
  "body head:",
  JSON.stringify((await evaluate(`document.body.innerText.slice(0, 120)`)).value),
);
console.log("problems:", JSON.stringify(problems.slice(0, 3), null, 2));
ws.close();
child.kill();
process.exit(0);

