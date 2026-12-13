// 真机验收 0.2.1：商店能拉到示例插件、一键装上、日志单独一栏、开发文档能翻。
// 只有一个窗口时直接连；有多个 target 时挑 url 以 tauri.localhost 开头的那个。
const http = require("http");

const PORT = Number(process.env.CDP_PORT || 9335);

function get(path) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port: PORT, path }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve(body));
      })
      .on("error", reject);
  });
}

async function pickTarget() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const list = JSON.parse(await get("/json/list"));
      const page = list.find((t) => t.type === "page" && /tauri\.localhost/.test(t.url));
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("没找到应用窗口");
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.seq = 0;
    this.pending = new Map();
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      const hit = this.pending.get(msg.id);
      if (!hit) return;
      this.pending.delete(msg.id);
      msg.error ? hit.reject(new Error(msg.error.message)) : hit.resolve(msg.result);
    });
  }

  async ready() {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise((resolve) => this.ws.addEventListener("open", resolve, { once: true }));
  }

  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expr) {
    const res = await this.send("Runtime.evaluate", {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || "脚本出错");
    return res.result.value;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(cdp, expr, label, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await cdp.eval(expr).catch(() => false)) return true;
    await sleep(300);
  }
  throw new Error(`等待超时：${label}`);
}

let pass = 0;
let fail = 0;
function check(ok, label, detail = "") {
  if (ok) {
    pass += 1;
    console.log(`PASS ${label}${detail ? ` — ${detail}` : ""}`);
  } else {
    fail += 1;
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

(async () => {
  const cdp = new Cdp(await pickTarget());
  await cdp.ready();
  await cdp.send("Runtime.enable");

  // 1. 左栏应该有「插件」和「日志」两栏
  await cdp.eval(`location.hash = ""; location.reload(); true`).catch(() => {});
  await sleep(2500);
  const navs = await cdp.eval(
    `Array.from(document.querySelectorAll('[data-act="nav"]')).map((a) => a.textContent.trim())`,
  );
  check(navs.includes("插件") && navs.includes("日志"), "左栏有插件与日志", navs.join(" / "));

  // 2. 插件页默认停在商店
  await cdp.eval(`document.querySelector('[data-act="nav"][data-view="plugins"]').click(); true`);
  await waitFor(cdp, `document.querySelectorAll('.mcard').length > 0`, "商店卡片");
  const tab = await cdp.eval(
    `document.querySelector('.plug-tabs .set-tab.is-on')?.textContent.trim() || ''`,
  );
  check(tab.includes("插件商店"), "插件页默认停在商店", tab);

  // 3. 刷新商店，应该看到示例插件（GitHub 上带 novalink-plugin 标识）
  await cdp.eval(`document.querySelector('[data-act="plugin-market-refresh"]').click(); true`);
  for (let i = 0; i < 16; i += 1) {
    await sleep(1500);
    const ready = await cdp.eval(
      `(() => { const b = document.querySelector('.mcard:not(.is-skel) [data-act="plugin-install"]'); return Boolean(b) && !b.disabled; })()`,
    );
    if (ready) break;
  }
  const cards = await cdp.eval(
    `Array.from(document.querySelectorAll('.mcard:not(.is-skel)')).map((c) => ({
      name: c.querySelector('.mcard-name')?.textContent.trim(),
      ver: c.querySelector('.mcard-ver')?.textContent.trim(),
      repo: c.querySelector('.mcard-repo')?.textContent.trim(),
      btn: c.querySelector('[data-act="plugin-install"]')?.textContent.trim(),
    }))`,
  );
  check(cards.length >= 1, "商店拉到插件", JSON.stringify(cards));

  const target = cards.find((c) => c.repo === "Eric8844/novalink-plugin-demo");
  check(Boolean(target), "商店里有示例插件", target ? target.name : cards.map((c) => c.repo).join(","));
  check(target?.ver?.includes("v1.0.0"), "卡片写了版本号", target?.ver || "");
  check(Boolean(target?.btn), "卡片有安装按钮", target?.btn || "");

  // 4. 一键安装
  if (target) {
    await cdp.eval(`document.querySelector('[data-act="plugin-install"]').click(); true`);
    let state = [];
    for (let i = 0; i < 30; i += 1) {
      await sleep(1500);
      state = await cdp.eval(
        `window.__TAURI__.core.invoke('lumen_plugins_scan').then((s) => s.plugins.map((p) => ({ id: p.id, on: p.enabled })))`,
      );
      if (Array.isArray(state) && state.some((p) => p.id === "demo.market")) break;
    }
    check(
      Array.isArray(state) && state.some((p) => p.id === "demo.market"),
      "装完之后插件出现在列表里",
      JSON.stringify(state),
    );
    const nowTab = await cdp.eval(
      `document.querySelector('.plug-tabs .set-tab.is-on')?.textContent.trim() || ''`,
    );
    check(nowTab.includes("插件管理"), "装完自动跳到管理", nowTab);
  }

  // 5. 日志单独一栏
  await cdp.eval(`document.querySelector('[data-act="nav"][data-view="pluglog"]').click(); true`);
  await sleep(1200);
  const logInfo = await cdp.eval(
    `({
      title: document.querySelector('.head-title')?.textContent.trim(),
      rows: document.querySelectorAll('.plug-log-row').length,
      cols: getComputedStyle(document.querySelector('.plug-log-row') || document.body).gridTemplateColumns,
      clear: !!document.querySelector('[data-act="plugin-log-clear"]'),
      empty: !!document.querySelector('.plug-log-none') || /还没有插件出过错/.test(document.body.textContent || ''),
    })`,
  );
  check(logInfo.title === "日志", "点进日志一栏", JSON.stringify(logInfo));
  check(logInfo.clear, "日志能一键清空");
  // 日志可能是空的（全新安装），这时只验布局容器在，不量网格列数
  check(
    logInfo.rows > 0 ? (logInfo.cols || "").split(" ").length >= 4 : Boolean(logInfo.empty),
    "日志区排好了",
    logInfo.rows > 0 ? logInfo.cols : "空态",
  );

  // 6. 开发文档两页都在
  await cdp.eval(`document.querySelector('[data-act="nav"][data-view="plugins"]').click(); true`);
  await sleep(800);
  await cdp.eval(`document.querySelector('[data-act="plugin-docs"]')?.click(); true`);
  let doc = { h2: 0, table: 0 };
  for (let i = 0; i < 25; i += 1) {
    doc = await cdp.eval(
      `({ h2: document.querySelectorAll('.doc h2').length, table: document.querySelectorAll('.md-table table').length, head: document.querySelector('.head-title')?.textContent.trim() })`,
    );
    if (doc.h2 >= 8) break;
    await sleep(200);
  }
  check(doc.h2 >= 8, "开发文档有章节", `h2=${doc.h2} head=${doc.head}`);
  await cdp.eval(`document.querySelector('[data-act="plugin-docs-tab"][data-tab="ext"]')?.click(); true`);
  await sleep(800);
  const ext = await cdp.eval(
    `({ h2: document.querySelectorAll('.doc h2').length, rows: document.querySelectorAll('.md-table tr').length })`,
  );
  check(ext.h2 >= 1 && ext.rows >= 6, "扩展点一览能看", `h2=${ext.h2} rows=${ext.rows}`);

  console.log(`\n${pass} 项通过，${fail} 项失败`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.log("出错：", e.message);
  process.exit(1);
});
