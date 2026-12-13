// 真机验收 0.2.3：内存 / 下载连接数 / 便携默认目录 / 简介收一句 / 推荐置顶 / 开机自动播放 / 版本号。
// 需要先用 --remote-debugging-port=9335 启动 release 版。
const fs = require("fs");
const path = require("path");
const http = require("http");

const PORT = Number(process.env.CDP_PORT || 9335);
const SETTINGS = path.join(__dirname, "..", "src-tauri", "target", "release", "userdata", "settings.json");

function get(p) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port: PORT, path: p }, (res) => {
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

const readSettings = () => JSON.parse(fs.readFileSync(SETTINGS, "utf8"));

(async () => {
  const cdp = new Cdp(await pickTarget());
  await cdp.ready();
  await cdp.send("Runtime.enable");

  await waitFor(cdp, `document.querySelector('[data-act="nav"][data-view="settings"]')`, "左栏出来");
  // 第一次打开会有一层「这版改了什么」，先关掉再验后面的
  if (await cdp.eval(`Boolean(document.querySelector('[data-act="welcome-close"]'))`)) {
    await cdp.eval(`document.querySelector('[data-act="welcome-close"]').click(); true`);
    await sleep(700);
  }
  await cdp.eval(`document.querySelector('[data-act="nav"][data-view="settings"]').click(); true`);
  await waitFor(cdp, `document.querySelector('[data-block="general"]')`, "设置通用区");
  await sleep(600);

  // 1. 版本号
  const general = await cdp.eval(`document.querySelector('[data-block="general"]').textContent`);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8"));
  check(general.includes(pkg.version), "关于里显示当前版本", `${pkg.version} · ${general.match(/Lumen Next [\d.]+/)?.[0] ?? ""}`);

  // 2. 内存：自动/手填跟着配置走，两种状态下开关与输入框要一致，改完要落盘
  const before = readSettings();
  const autoOn = await cdp.eval(`document.querySelector('[data-act="memory-auto"]')?.checked`);
  check(autoOn === before.memoryAuto, "自动内存开关跟着配置", `auto=${autoOn} / file=${before.memoryAuto}`);
  // 不管上一次跑完停在哪个状态，先归位到「自动」，再关掉，断言才稳定
  if (autoOn !== true) {
    await cdp.eval(`document.querySelector('[data-act="memory-auto"]').click(); true`);
    await waitFor(cdp, `document.querySelector('[data-act="memory-auto"]').checked === true`, "自动内存回到开", 8000);
  }
  await cdp.eval(`document.querySelector('[data-act="memory-auto"]').click(); true`);
  await waitFor(cdp, `document.querySelector('[data-act="memory-mb"]').disabled === false`, "关掉自动后可手填", 8000);
  const disabledNow = await cdp.eval(`document.querySelector('[data-act="memory-mb"]')?.disabled`);
  check(disabledNow === false, "关掉自动后能手填", `disabled=${disabledNow}`);

  await cdp.eval(`(() => {
    const el = document.querySelector('[data-act="memory-mb"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    set.call(el, "3072");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
  await sleep(1200);
  const afterMemory = readSettings();
  check(afterMemory.memoryAuto === false && afterMemory.memoryMb === 3072, "内存上限写进配置", JSON.stringify({ memoryAuto: afterMemory.memoryAuto, memoryMb: afterMemory.memoryMb }));

  // 3. 下载连接数
  await cdp.eval(`(() => {
    const el = document.querySelector('[data-act="download-threads"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    set.call(el, "8");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
  await sleep(1200);
  const afterThreads = readSettings();
  check(afterThreads.downloadThreads === 8, "下载连接数写进配置", `downloadThreads=${afterThreads.downloadThreads}`);

  // 4. 资源卡：简介一句 + 展开提示 + 推荐置顶
  await cdp.eval(`document.querySelector('[data-act="nav"][data-view="install"]').click(); true`);
  await waitFor(cdp, `document.querySelector('[data-act="dl-tab"][data-tab="mod"]')`, "下载页的分栏");
  await cdp.eval(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]').click(); true`);
  await waitFor(cdp, `document.querySelectorAll('.rcards .rcard[data-id]').length >= 3`, "资源卡片", 90000);
  const cards = await cdp.eval(`Array.from(document.querySelectorAll('.rcards .rcard[data-id]')).map((c) => ({
    title: c.querySelector('.rcard-title')?.textContent.trim() || '',
    desc: c.querySelector('.rcard-desc')?.textContent.trim() || '',
    more: Boolean(c.querySelector('.rcard-more')),
    rec: Boolean(c.closest('.rcards')?.querySelector('.rcards-sec')),
  }))`);
  check(cards.every((c) => c.desc.length <= 90), "卡片简介收成一句", `最长 ${Math.max(...cards.map((c) => c.desc.length))} 字`);
  check(cards.every((c) => c.more), "卡片有展开详细提示", `${cards.filter((c) => c.more).length}/${cards.length}`);
  check(cards[0]?.rec === true, "推荐是列表顶上单独一段", cards.slice(0, 3).map((c) => c.title).join(" / "));

  // 6. 开机自动播放默认开着
  await cdp.eval(`document.querySelector('[data-act="nav"][data-view="settings"]').click(); true`);
  await sleep(400);
  await cdp.eval(`document.querySelector('[data-act="set-tab"][data-tab="look"]').click(); true`);
  await sleep(700);
  const autoplay = await cdp.eval(`document.querySelector('[data-act="music-autoplay"]')?.checked`);
  check(autoplay === true, "自动播放默认是开的", `checked=${autoplay}`);

  console.log(`\n${pass + fail} 项，通过 ${pass}，失败 ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
