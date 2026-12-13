import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const exe = path.resolve("src-tauri/target/release/novalink-lumen-next.exe");
const port = 9356;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "nl-java-"));
const app = spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run"], {
  stdio: "ignore",
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --user-data-dir=${profile}` },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function page() {
  for (let i = 0; i < 160; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const p = list.find((t) => t.type === "page" && t.url.includes("tauri.localhost"));
      if (p) return p;
    } catch {}
    await sleep(250);
  }
  return null;
}

const p = await page();
if (!p) {
  console.log("no page");
  process.exit(1);
}
const ws = new WebSocket(p.webSocketDebuggerUrl);
await new Promise((ok) => ws.addEventListener("open", ok));
let seq = 700;
const run = (expression, timeout = 240000) =>
  new Promise((res) => {
    const id = (seq += 1);
    const timer = setTimeout(() => res("TIMEOUT"), timeout);
    const on = (e) => {
      const m = JSON.parse(e.data);
      if (m.id !== id) return;
      clearTimeout(timer);
      ws.removeEventListener("message", on);
      res(m.result?.result?.value ?? (m.result?.exceptionDetails ? "EXC " + JSON.stringify(m.result.exceptionDetails) : undefined));
    };
    ws.addEventListener("message", on);
    ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });

await sleep(2500);

// 1) 主页结构与音乐胶囊圆角
console.log(
  "1",
  await run(`JSON.stringify({
    entries: document.querySelectorAll(".home-entries, .entry-grid, .entry").length,
    latest: document.querySelectorAll(".latest-card").length,
    pill: getComputedStyle(document.querySelector(".rail-music")).borderRadius,
    pillH: Math.round(document.querySelector(".rail-music").getBoundingClientRect().height)
  })`),
);

// 2) 真的补一份 Java 8：下载 → 解包 → 返回 java.exe
const t0 = Date.now();
const got = await run(`window.__TAURI__.core.invoke("lumen_java_ensure", { needed: 8, force: true }).then(p => JSON.stringify({ ok: true, path: p.path, version: p.version, major: p.major })).catch(e => JSON.stringify({ ok: false, error: String(e) }))`, 420000);
console.log("2", got, `(${Math.round((Date.now() - t0) / 1000)}s)`);

// 3) 扫描里能看见这份「启动器自带」的 Java，且文件真的在
console.log(
  "3",
  await run(`window.__TAURI__.core.invoke("lumen_java_scan").then(l => JSON.stringify({
    managed: l.filter(j => j.managed).map(j => j.major + "/" + j.version + "/" + j.path)
  }))`),
);

// 4) 用户 PATH 里有没有这条
const bin = "userdata\\\\jre\\\\jre-legacy\\\\bin";
console.log(
  "4",
  await run(`window.__TAURI__.core.invoke("lumen_java_scan").then(async l => {
    const m = l.find(j => j.managed && j.major === 8);
    if (!m) return "no managed java 8";
    const bin = m.path.replace(/\\\\java\\.exe$/i, "");
    return JSON.stringify({ bin });
  })`),
);

ws.close();
app.kill();
