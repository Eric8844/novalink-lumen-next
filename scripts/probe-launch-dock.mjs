// 真机探针：启动游戏的进度条是否跟主题、是否等到游戏窗口才收、能不能中途停下
import { execSync } from "node:child_process";

const PORT = process.env.CDP_PORT || "9336";
const HOST = `http://127.0.0.1:${PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  const list = await (await fetch(`${HOST}/json/list`)).json();
  const page = list.find((t) => t.type === "page" && /5174|tauri/.test(t.url));
  if (!page) throw new Error("没找到页面");
  return page.webSocketDebuggerUrl;
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    if (ws.readyState === WebSocket.OPEN) return resolve();
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const waiting = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && waiting.has(msg.id)) {
      waiting.get(msg.id)(msg);
      waiting.delete(msg.id);
    }
  });
  const send = (method, params) =>
    new Promise((resolve) => {
      const mine = ++id;
      waiting.set(mine, resolve);
      ws.send(JSON.stringify({ id: mine, method, params }));
    });
  const evaluate = async (expression) => {
    const res = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.result?.exceptionDetails) {
      throw new Error(res.result.exceptionDetails.exception?.description || "evaluate 失败");
    }
    return res.result?.result?.value;
  };
  return { evaluate, close: () => ws.close() };
}

const state = () => `(async () => {
  const rows = [...document.querySelectorAll(".dock-row")].map((row) => {
    const dock = row.closest(".dock");
    const bar = row.querySelector(".dock-bar span");
    return {
      label: row.querySelector('[data-slot="label"]')?.textContent || "",
      phase: row.querySelector('[data-slot="phase"]')?.textContent || "",
      pct: row.querySelector('[data-slot="pct"]')?.textContent || "",
      bar: bar ? bar.style.width : "",
      dockBg: dock ? getComputedStyle(dock).backgroundColor : "",
      canStop: !!row.querySelector(".dock-x"),
    };
  });
  const g = await window.__TAURI__.core.invoke("lumen_game_state");
  return { rows, running: g.running, theme: document.documentElement.dataset.theme || "" };
})()`;

const main = async () => {
  const app = await connect(await target());
  await app.evaluate(`document.querySelector('[data-act="nav"][data-view="versions"]').click()`);
  await sleep(900);

  const started = await app.evaluate(`(() => {
    const btn = document.querySelector('[data-act="launch"]');
    if (!btn) return "没有可启动的版本";
    btn.click();
    return btn.dataset.id;
  })()`);
  console.log("启动版本:", started);

  let dockSeen = 0;
  let last = null;
  let darkBg = "";
  let lightBg = "";
  let windowAt = null;

  for (let i = 0; i < 150; i++) {
    await sleep(1000);
    last = await app.evaluate(state());
    if (last.rows.length) dockSeen++;
    if (last.rows.length && !lightBg) {
      await app.evaluate(`document.documentElement.dataset.theme = "light"`);
      await sleep(180);
      lightBg = (await app.evaluate(state())).rows[0]?.dockBg || "";
      await app.evaluate(`document.documentElement.dataset.theme = "dark"`);
      await sleep(180);
      darkBg = (await app.evaluate(state())).rows[0]?.dockBg || "";
      last = await app.evaluate(state());
    }
    if (i % 5 === 0) {
      console.log(
        `${i}s 行=${last.rows.length} ${last.rows[0] ? `| ${last.rows[0].label} · ${last.rows[0].phase} · ${last.rows[0].pct} · 可停=${last.rows[0].canStop}` : ""} | 进程在=${last.running}`,
      );
    }
    if (!last.rows.length && dockSeen > 0 && windowAt === null) {
      windowAt = i;
      console.log(`进度在 ${i}s 消失`);
      const after = await app.evaluate(`(async () => {
        const banner = document.querySelector(".crash-bar, .crash")?.textContent || "";
        const g = await window.__TAURI__.core.invoke("lumen_game_state");
        return { banner: banner.slice(0, 80), running: g.running };
      })()`);
      let javaWindows = "";
      try {
        javaWindows = execSync(
          `powershell -NoProfile -Command "Get-Process javaw,java -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { $_.Id }"`,
        )
          .toString()
          .trim();
      } catch {
        javaWindows = "";
      }
      console.log("消失后:", after, "| 有窗口的 Java 进程:", javaWindows || "无");
      break;
    }
  }

  console.log("浅色下的进度条底色:", lightBg);
  console.log("深色下的进度条底色:", darkBg);
  console.log("停不掉?", last?.rows[0]?.canStop === false);

  // 再启动一次，几秒后点停下，看进程会不会真的被收掉
  await sleep(1500);
  const st = await app.evaluate(state());
  if (st.running) {
    await app.evaluate(`(async () => { await window.__TAURI__.core.invoke("lumen_game_kill"); })()`);
    await sleep(1200);
  }
  await app.evaluate(`document.querySelector('[data-act="launch"]').click()`);
  await sleep(4000);
  const before = await app.evaluate(state());
  console.log("取消前:", before.rows.length, "行 · 进程在=", before.running, "· 可停=", before.rows[0]?.canStop);
  await app.evaluate(`document.querySelector(".dock-row .dock-x")?.click()`);
  await sleep(2200);
  const afterCancel = await app.evaluate(state());
  console.log("取消后:", afterCancel.rows.length, "行 · 进程在=", afterCancel.running);
  console.log(
    "界面提示:",
    await app.evaluate(`[...document.querySelectorAll(".toast")].map((t) => t.textContent.trim()).slice(-2)`),
  );
  app.close();
};

main().catch((e) => {
  console.error("失败:", e.message);
  process.exitCode = 1;
});
