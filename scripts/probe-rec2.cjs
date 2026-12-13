// 造一个临时卡片元素，走应用自己的 open-res 分支打开 Cloth Config（同版本下 Fabric 与 NeoForge 都有）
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
      pend.set(id, (r) => resolve(r.exceptionDetails ? "ERR " + String(r.exceptionDetails.exception?.description) : r.result.value));
      ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression: x, awaitPromise: true, returnByValue: true } }));
    });
  const wait = async (expr, label, times = 40) => {
    for (let i = 0; i < times; i += 1) {
      if (await run(expr)) return true;
      await sleep(800);
    }
    console.log("等待超时:", label);
    return false;
  };

  await run(`document.querySelector('[data-act="nav"][data-view="install"]').click(); true`);
  await sleep(800);
  await run(`document.querySelector('[data-act="dl-tab"][data-tab="mod"]').click(); true`);
  await sleep(1500);

  await run(`(() => {
    const b = document.createElement('button');
    b.dataset.act = 'open-res';
    b.dataset.id = 'mr:9s6osm5g';
    b.style.display = 'none';
    document.body.appendChild(b);
    b.click();
    b.remove();
    return true;
  })()`);
  await wait(`document.querySelectorAll('.res-sheet .vrow').length > 0`, "版本清单");
  await sleep(800);

  console.log("标题:", await run(`document.querySelector('.res-title, .sheet-title, .res-sheet h2')?.textContent.trim()`));
  console.log(
    "推荐行:",
    await run(`(() => {
      const rows = Array.from(document.querySelectorAll('.res-sheet .vrow'));
      const hit = rows.find((r) => r.classList.contains('is-rec'));
      if (!hit) return { err: '没有推荐行', n: rows.length };
      return {
        name: hit.querySelector('.vrow-name')?.textContent.replace('推荐', '').trim(),
        tag: hit.querySelector('.vrow-tag')?.textContent.trim(),
        title: hit.querySelector('.vrec')?.getAttribute('title') || '',
        at: rows.indexOf(hit),
        total: rows.length,
      };
    })()`),
  );
  console.log(
    "同版本候选:",
    JSON.stringify(
      await run(`(async () => {
        const env = await window.__TAURI__.core.invoke('lumen_env');
        const vs = await window.__TAURI__.core.invoke('lumen_versions');
        const mine = vs.find((v) => v.id === env.lastVersion) || vs[0];
        const mc = (mine && mine.mc || '').replace(/-.*$/, '');
        const all = await window.__TAURI__.core.invoke('lumen_res_versions', { id: 'mr:9s6osm5g', gameVersion: null, loader: null });
        return { mc, mineLoader: mine && mine.loader, same: all.filter((v) => v.gameVersions.includes(mc)).slice(0, 6).map((v) => v.versionNumber + '|' + v.loaders.join('+')) };
      })()`),
    ),
  );
  process.exit(0);
})();
