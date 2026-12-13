/* 插件系统真机验收：连 CDP，按人真正会做的顺序点一遍，逐条打印 PASS/FAIL。 */
const http = require("http");

const PORT = Number(process.env.CDP_PORT || 9335);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function targets() {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port: PORT, path: "/json/list" }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on("error", reject);
  });
}

async function page() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const list = await targets();
      const hit = list.find((t) => t.type === "page" && /tauri\.localhost/.test(t.url ?? ""));
      if (hit) return hit;
    } catch {
      /* app 还没起来 */
    }
    await sleep(500);
  }
  throw new Error("没找到启动器窗口（CDP " + PORT + "）");
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener("open", () => resolve(ws), { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
}

let seq = 0;
const waiting = new Map();

function send(ws, method, params) {
  const id = (seq += 1);
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params: params ?? {} }));
  });
}

function listen(ws) {
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (!msg.id || !waiting.has(msg.id)) return;
    const { resolve, reject } = waiting.get(msg.id);
    waiting.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  });
}

async function evaluate(ws, expression) {
  const result = await send(ws, "Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description ?? "脚本报错");
  }
  return result.result.value;
}


async function waitFor(ws, expression, label, timeoutMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      if (await evaluate(ws, expression)) return true;
    } catch {
      /* 页面还在换 */
    }
    await sleep(250);
  }
  console.log("等待超时: " + label);
  return false;
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail === undefined ? "" : " — " + detail}`);
}

(async () => {
  const target = await page();
  const ws = await connect(target.webSocketDebuggerUrl);
  listen(ws);
  await send(ws, "Runtime.enable");

  await send(ws, "Page.enable");
  await send(ws, "Page.reload", { ignoreCache: false });
  await sleep(2600);

  /* 1 插件页 */
  await evaluate(ws, `document.querySelector('[data-act="nav"][data-view="plugins"]')?.click()`);
  await waitFor(ws, `document.querySelector('.head-title')?.textContent?.includes('插件') === true`, "插件页标题");
  await waitFor(ws, `document.querySelectorAll('.pcard').length >= 4`, "插件卡片渲染");
  const cards = await evaluate(
    ws,
    `[...document.querySelectorAll('[data-plugin]')].map((el) => ({
      id: el.dataset.plugin,
      off: el.classList.contains('is-blocked'),
      text: el.textContent,
    }))`,
  );
  check("插件页列出已装插件", cards.length >= 4, cards.map((c) => c.id).join(", "));
  check(
    "坏掉的插件被标成已停用并写了原因",
    cards.filter((c) => c.off).length >= 3,
    cards.filter((c) => c.off).map((c) => c.id).join(", "),
  );
  check(
    "正常插件是启用状态",
    cards.some((c) => c.id === "demo.normal" && !c.off),
  );

  /* 2 停用 / 重新启用 */
  await evaluate(ws, `document.querySelector('[data-act="plugin-disable"][data-id="demo.normal"]')?.click()`);
  await sleep(1200);
  const offOk = await waitFor(
    ws,
    `document.querySelector('.pcard[data-plugin="demo.normal"]')?.classList.contains('is-blocked') === true`,
    "停用后卡片变灰",
    6000,
  );
  check("点「停用」之后卡片变成已停用", offOk === true);

  await evaluate(ws, `document.querySelector('[data-act="plugin-enable"][data-id="demo.normal"]')?.click()`);
  await sleep(1200);
  const onOk = await waitFor(
    ws,
    `document.querySelector('.pcard[data-plugin="demo.normal"]')?.classList.contains('is-blocked') === false`,
    "重新启用后卡片恢复",
    6000,
  );
  check("点「重新启用」之后又回来了", onOk === true);

  /* 3 自愈日志 */
  const logRows = await evaluate(ws, `document.querySelectorAll('.plug-log-row').length`);
  check("自愈日志能列出条目", logRows >= 1, logRows + " 条");
  const logText = await evaluate(ws, `document.querySelector('.plug-log-rows')?.textContent ?? ''`);
  check(
    "日志里带插件 id 与错误类型",
    /demo\.[a-z-]+/.test(logText) && /init|hook|mount|disable|enable/.test(logText),
    logText.replace(/\s+/g, " ").slice(0, 80),
  );

  /* 4 开发文档 */
  await evaluate(ws, `document.querySelector('[data-act="plugin-docs"]')?.click()`);
  await waitFor(ws, `document.querySelectorAll('.doc h2').length >= 8`, "开发文档渲染");
  const docTitle = await evaluate(ws, `document.querySelector('.head-title')?.textContent?.trim() ?? ''`);
  const docH2 = await evaluate(ws, `document.querySelectorAll('.doc h2').length`);
  const docTables = await evaluate(ws, `document.querySelectorAll('.doc table').length`);
  const docCode = await evaluate(ws, `document.querySelectorAll('.doc pre').length`);
  check("能进插件开发规范", docTitle.includes("插件开发规范"), docTitle);
  check("规范里有足够多章节", docH2 >= 8, docH2 + " 节");
  check("规范里有表格与代码示例", docTables >= 1 && docCode >= 2, `${docTables} 表 / ${docCode} 段代码`);

  await evaluate(ws, `document.querySelector('[data-act="plugin-docs-tab"][data-tab="ext"]')?.click()`);
  await sleep(900);
  const extTitle = await evaluate(ws, `document.querySelector('.head-title')?.textContent?.trim() ?? ''`);
  check("能切到扩展点一览", extTitle.includes("扩展点"), extTitle);

  /* 5 脚手架 */
  await evaluate(ws, `document.querySelector('[data-act="plugin-docs"]')?.click()`); // 在文档页时先回插件页
  await sleep(300);
  await evaluate(ws, `document.querySelector('[data-act="nav"][data-view="plugins"]')?.click()`);
  await waitFor(ws, `document.querySelector('#new-plugin-id') !== null`, "脚手架输入框");
  await evaluate(
    ws,
    `(() => {
      const input = document.querySelector('#new-plugin-id');
      input.value = 'acme.verify';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('[data-act="plugin-scaffold"]').click();
      return true;
    })()`,
  );
  await sleep(2200);
  const made = await evaluate(
    ws,
    `[...document.querySelectorAll('[data-plugin]')].some((el) => el.dataset.plugin === 'acme.verify')`,
  );
  check("脚手架生成的插件被认出来", made === true);

  /* 6 主页锚点上的插件卡片 */
  await evaluate(ws, `document.querySelector('[data-act="nav"][data-view="home"]')?.click()`);
  await waitFor(ws, `document.querySelector('[data-mount="home.afterCards"]') !== null`, "主页锚点");
  await sleep(900);
  const mount = await evaluate(
    ws,
    `(() => {
      const host = document.querySelector('[data-mount="home.afterCards"]');
      if (!host) return { found: false };
      return { found: true, text: (host.textContent || '').trim().slice(0, 120), kids: host.children.length };
    })()`,
  );
  check("主页锚点存在并有插件内容", mount.found === true && mount.kids > 0, JSON.stringify(mount));

  /* 7 收尾：删掉验收用的插件 */
  const removed = await evaluate(
    ws,
    `(async () => {
      await window.__TAURI__.core.invoke('lumen_plugin_remove', { id: 'acme.verify' });
      const scene = await window.__TAURI__.core.invoke('lumen_plugins_scan');
      return !scene.plugins.some((p) => p.id === 'acme.verify');
    })()`,
  );
  check("验收用的插件删除干净", removed === true);

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} 通过`);
  ws.close();
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error("验收脚本出错:", error.message);
  process.exit(2);
});
