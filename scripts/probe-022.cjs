// 0.2.2 真机验收：日志第三栏 + 推荐看加载器
const http = require("http");
const PORT = Number(process.env.CDP_PORT || 9335);
const get = (p) =>
  new Promise((res, rej) => {
    http.get({ host: "127.0.0.1", port: PORT, path: p }, (r) => {
      let b = "";
      r.on("data", (c) => (b += c));
      r.on("end", () => res(b));
    }).on("error", rej);
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const list = JSON.parse(await get("/json/list"));
  const page = list.find((t) => t.type === "page" && /tauri\.localhost/.test(t.url));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let seq = 0;
  const pend = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    const h = pend.get(m.id);
    if (h) {
      pend.delete(m.id);
      h(m.result);
    }
  });
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  const run = (x) =>
    new Promise((resolve) => {
      const id = ++seq;
      pend.set(id, (r) =>
        resolve(r.exceptionDetails ? "ERR " + r.exceptionDetails.exception?.description : r.result.value),
      );
      ws.send(
        JSON.stringify({
          id,
          method: "Runtime.evaluate",
          params: { expression: x, awaitPromise: true, returnByValue: true },
        }),
      );
    });
  const wait = async (expr, label, times = 24) => {
    for (let i = 0; i < times; i += 1) {
      if (await run(expr)) return true;
      await sleep(700);
    }
    console.log("等待超时:", label);
    return false;
  };

  // 1) 侧边栏不再有「日志」，插件页有三栏
  await run(`document.querySelector('[data-act="nav"][data-view="plugins"]').click(); true`);
  await wait(`document.querySelectorAll('.plug-tabs .set-tab').length === 3`, "三栏");
  console.log(
    "左栏:",
    await run(`Array.from(document.querySelectorAll('.rail [data-act="nav"]')).map((n) => n.textContent.trim())`),
  );
  console.log(
    "插件栏:",
    await run(`Array.from(document.querySelectorAll('.plug-tabs .set-tab')).map((t) => t.textContent.trim())`),
  );
  await run(`document.querySelector('[data-act="plugin-tab"][data-tab="log"]').click(); true`);
  await sleep(1500);
  console.log(
    "日志栏:",
    await run(`({
      on: document.querySelector('.plug-tabs .set-tab.is-on')?.textContent.trim(),
      rows: document.querySelectorAll('.plug-log-row').length,
      clear: Boolean(document.querySelector('[data-act="plugin-log-clear"]')),
      title: document.querySelector('.head-title')?.textContent.trim(),
    })`),
  );

  // 2) 推荐看加载器：首页钉的是哪个版本、是什么加载器
  const pin = await run(`window.__TAURI__.core.invoke('lumen_env').then((e) => ({
    last: e.lastVersion,
  })).then(async (r) => {
    const vs = (await window.__TAURI__.core.invoke('lumen_versions'));
    const hit = vs.find((v) => v.id === r.last) || vs[0];
    return { picked: r.last, id: hit && hit.id, loader: hit && hit.loader, mc: hit && hit.mc };
  })`);
  console.log("主页版本:", pin);

  // 3) 打开一个同时有 Fabric 与 Forge 文件的模组（Cloth Config），看推荐那条是哪个加载器
  const probe = await run(`(async () => {
    const vs = await window.__TAURI__.core.invoke('lumen_res_versions', {
      id: 'mr:9s6osm5g', gameVersion: null, loader: null,
    }).catch((e) => ({ err: String(e) }));
    if (vs.err) return vs;
    const row = vs.find((v) => v.gameVersions.includes(${JSON.stringify((pin && pin.mc) || "1.21.1")}));
    return {
      count: vs.length,
      sample: vs.slice(0, 3).map((v) => ({ n: v.versionNumber, g: v.gameVersions.slice(0, 2), l: v.loaders })),
      sameGame: row ? { n: row.versionNumber, l: row.loaders } : null,
    };
  })()`);
  console.log("ClothConfig:", JSON.stringify(probe).slice(0, 700));
  process.exit(0);
})();
