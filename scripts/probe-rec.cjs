// 打开模组分栏里第一张卡，看「推荐」那条是不是按加载器挑的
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
  const wait = async (expr, label, times = 30) => {
    for (let i = 0; i < times; i += 1) {
      if (await run(expr)) return true;
      await sleep(800);
    }
    console.log("等待超时:", label);
    return false;
  };

  // 下载页 → 模组分栏 → 第一张卡
  await run(`document.querySelector('[data-act="nav"][data-view="install"]').click(); true`);
  await sleep(1200);
  await run(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]').click(); true`);
  await wait(`document.querySelectorAll('.rcard').length > 0`, "模组卡片");
  const first = await run(
    `(() => { const c = document.querySelector('.rcard'); return c ? { id: c.dataset.id, name: c.querySelector('.rcard-t')?.textContent.trim() } : null; })()`,
  );
  console.log("第一张卡:", first);
  await run(`document.querySelector('.rcard').click(); true`);
  await wait(`document.querySelectorAll('.res-vers .vrow').length > 0`, "版本清单", 40);
  await sleep(600);

  const rec = await run(`(() => {
    const rows = Array.from(document.querySelectorAll('.res-sheet .vrow'));
    const hit = rows.find((r) => r.classList.contains('is-rec'));
    if (!hit) return { err: '没有推荐行', n: rows.length };
    const tag = hit.querySelector('.vrow-tag')?.textContent.trim();
    const name = hit.querySelector('.vrow-name')?.textContent.replace('推荐', '').trim();
    const title = hit.querySelector('.vrec')?.getAttribute('title') || '';
    const at = rows.indexOf(hit);
    return { name, tag, title, at, total: rows.length };
  })()`);
  console.log("推荐行:", rec);

  // 同一游戏版本上还有哪些加载器可选
  const alt = await run(`(async () => {
    const id = ${JSON.stringify(first && first.id)};
    const env = await window.__TAURI__.core.invoke('lumen_env');
    const vs = await window.__TAURI__.core.invoke('lumen_versions');
    const mine = vs.find((v) => v.id === env.lastVersion) || vs[0];
    const mc = (mine && mine.mc || '').replace(/-.*$/, '');
    const all = await window.__TAURI__.core.invoke('lumen_res_versions', { id, gameVersion: null, loader: null });
    const same = all.filter((v) => v.gameVersions.includes(mc)).slice(0, 8);
    return { mc, mineLoader: mine && mine.loader, same: same.map((v) => ({ n: v.versionNumber, l: v.loaders })) };
  })()`);
  console.log("同版本候选:", JSON.stringify(alt));
  process.exit(0);
})();
