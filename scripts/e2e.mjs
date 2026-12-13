/**
 * 浏览器自检：不开桌面壳，用 MockCore 把主流程点一遍。
 * 前提：pnpm dev 已把 5174 端口跑起来。
 * 用法：node scripts/e2e.mjs
 */
import { writeFile } from "node:fs/promises";

const APP = "http://127.0.0.1:5174/";
const PORT = 9360;
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

const { spawn } = await import("node:child_process");
const profile = `${process.env.TEMP}\\nl-lumen-e2e`;
const child = spawn(edge, [
  "--headless=new",
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  "--disable-gpu",
  "--no-first-run",
  "--window-size=1180,780",
  APP,
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page = null;
for (let i = 0; i < 40; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page" && t.url.startsWith(APP));
    if (page) break;
  } catch {
    /* 还没起来 */
  }
  await sleep(250);
}
if (!page) {
  console.error("没连上浏览器");
  child.kill();
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();
const problems = [];
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.method === "Runtime.exceptionThrown") { const d = msg.params.exceptionDetails; problems.push(String(d.exception?.description || `${d.text} @ ${d.url ?? "?"}:${d.lineNumber ?? "?"}`).slice(0, 300)); }
  if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
    problems.push(msg.params.args.map((a) => a.value ?? a.description).join(" "));
  }
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const i = ++nextId;
    pending.set(i, resolve);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  return r.result?.result?.value;
};

await new Promise((r) => ws.addEventListener("open", r));
await send("Runtime.enable");
await send("Page.enable");

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click()`);
const text = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent.replace(/\\s+/g, " ").trim() ?? ""`);
const count = (selector) => evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const typeInto = (selector, value) =>
  evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false;
    el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);

// 从干净状态开始，MockCore 把库存在 localStorage
await evaluate(`localStorage.removeItem("novalink.lumen.v1")`);
await send("Page.navigate", { url: APP });
await sleep(1800);

// 主页
check("默认停在主页", (await count(".home")) === 1);
check("主页有人物模型", (await count(".avatar .part")) === 6, `${await count(".avatar .part")} 块`);
check("主页有版本下拉", (await count("#home-version option")) > 0, `${await count("#home-version option")} 个`);
check("主页有启动按钮", (await count('.launch-btn[data-act="home-launch"]')) === 1);
check("主页有账号入口", (await text(".account-chip")).length > 0, await text(".account-chip"));

// 顶栏那颗「登录」不再弹浮层，而是直接送到 设置 → 账号
await click('[data-act="open-login"]');
await sleep(700);
check("点登录会进设置页", (await count('[data-act="nav"][data-view="settings"].is-on')) === 1);
check("登录直接停在账号分区", (await count('[data-act="set-tab"][data-tab="account"].is-on')) === 1);
check("点登录不再弹浮层", (await count(".login")) === 0);
await click('[data-act="nav"][data-view="home"]');
await sleep(600);

// 主页下拉记住选择
const pickOther = await evaluate(`(() => { const s = document.querySelector("#home-version");
  if (!s || s.options.length < 1) return null; const v = s.value;
  s.value = s.options[s.options.length - 1].value; s.dispatchEvent(new Event("change", { bubbles: true })); return [v, s.value]; })()`);
await sleep(400);
await click('[data-act="nav"][data-view="versions"]');
await sleep(500);
await click('[data-act="nav"][data-view="home"]');
await sleep(600);
check("下拉记住上次选的版本", (await evaluate(`document.querySelector("#home-version")?.value`)) === pickOther?.[1], String(pickOther?.[1]));

// 登录：顶栏那颗直接送到账号区，真正的登录从账号区的入口进
await click('[data-act="open-login"]');
await sleep(700);
check("顶栏登录送到账号区", (await count('[data-act="set-tab"][data-tab="account"].is-on')) === 1);
check("顶栏登录不弹浮层", (await count(".login")) === 0);
check("账号区有三种登录入口", (await count('[data-act="account-login"]')) === 3, `${await count('[data-act="account-login"]')} 个`);
await click('[data-act="account-login"][data-mode="littleskin"]');
await sleep(500);
check("登录浮层打开", (await count(".login")) === 1);
check("三种登录方式", (await count('[data-act="login-mode"]')) === 3, `${await count('[data-act="login-mode"]')} 个`);
check(
  "三套体系各有名字",
  (await evaluate(`[...document.querySelectorAll(".sys-main b")].map((b) => b.textContent.trim()).join("/")`)) ===
    "离线档案/LittleSkin/微软账号",
);
check("右栏一次只处理一套", (await count(".login-pane")) === 1);
check("这套体系写清了是什么", (await text(".login-pane .pane-h p")).length > 15, await text(".login-pane .pane-h p"));
check("LittleSkin 要邮箱密码", (await count("#login-email")) === 1 && (await count("#login-password")) === 1);
await click('[data-act="login-mode"][data-mode="microsoft"]');
await sleep(300);
check("正版要应用 ID", (await count("#login-client")) === 1);
check("微软这套不列离线的账号", (await count(".login-pane .psys-row")) === 0);
check("微软这套说明了还没有账号", (await text(".login-pane .psys-empty")).includes("还没有账号"));
await click('[data-act="login-mode"][data-mode="offline"]');
await sleep(250);
check("离线这套列的是离线账号", (await count(".login-pane .psys-row")) >= 1, `${await count(".login-pane .psys-row")} 行`);
// 退出只属于正版与 LittleSkin；离线档案没有凭证可退，底栏也不再挂退出
check("离线这套不提供退出", (await count('[data-act="logout"]')) === 0);
check("底栏只剩一句说明和关闭", (await text(".login-foot")).includes("账号只存在这台电脑上"));
await typeInto("#login-name", "Steve_Lumen");
// 切走再切回来，正在敲的名字不该丢
await click('[data-act="login-mode"][data-mode="littleskin"]');
await sleep(250);
check("切走以后没有离线输入框", (await count("#login-name")) === 0);
await click('[data-act="login-mode"][data-mode="offline"]');
await sleep(250);
check("切回来名字还在", (await evaluate(`document.querySelector("#login-name")?.value`)) === "Steve_Lumen");
await click('[data-act="login-offline"]');
await sleep(900);
check("离线登录后浮层收起", (await count(".login")) === 0);
// 分区选择是会记着的：这里先切回通用，免得后面「默认停在通用区」那条白挂
await setTab("general");
await click('[data-act="nav"][data-view="home"]');
await sleep(600);
check("离线登录写入账号", (await text(".account-chip")).includes("Steve_Lumen"), await text(".account-chip"));
check("人物跟着换名字", (await text(".avatar-tag")).includes("Steve_Lumen"), await text(".avatar-tag"));
// 皮肤是贴在六个方块的面上：36 面都得带图，换账号/刷新后才能看到变化
check("人物皮肤贴满了六个面", (await count(".avatar-stage i.face")) === 36, `${await count(".avatar-stage i.face")} 面`);
check(
  "皮肤用的是图片而不是纯色",
  (await evaluate(`[...document.querySelectorAll(".avatar-stage i.face")].every((f) => f.style.backgroundImage.includes("url("))`)) === true
);

// 皮肤渲染本身：三种登录方式只要账号带着一张本地皮肤，都要贴到模型上。
// 以前离线档案被 avatarHtml 按 kind 挡掉，自己换的皮肤永远不显示——这条就是防它回潮。
const skinProbe = await evaluate(`(async () => {
  const m = await import("/src/skin.ts");
  const px = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const base = { id: "probe", name: "Probe", uuid: "probe", skin: px, slim: false };
  const render = (kind) => {
    const holder = document.createElement("div");
    holder.innerHTML = m.avatarHtml({ ...base, kind });
    const faces = [...holder.querySelectorAll("i.face")];
    return { count: faces.length, all: faces.every((f) => f.style.backgroundImage.includes(px)) };
  };
  return { offline: render("offline"), littleskin: render("littleskin"), microsoft: render("microsoft") };
})()`);
for (const kind of ["offline", "littleskin", "microsoft"]) {
  check(
    `${kind} 账号的本地皮肤会贴上人物`,
    skinProbe?.[kind]?.count === 36 && skinProbe?.[kind]?.all === true,
    JSON.stringify(skinProbe?.[kind]),
  );
}

// 版本页
await click('[data-act="nav"][data-view="versions"]');
await sleep(600);
check("版本列表有内容", (await count("#list-region .row")) > 0, `${await count("#list-region .row")} 行`);
check("侧栏显示启动名", (await text(".rail-note")).includes("启动"), await text(".rail-note"));

// 复制一份 + 改名
const rows0 = await count("#list-region .row");
await click("#list-region .row [data-act='clone-version']");
await sleep(700);
check("同一版本可以再复制一份", (await count("#list-region .row")) === rows0 + 1, `${rows0} → ${await count("#list-region .row")}`);
check("副本名字带“副本”", (await text("#list-region .row .row-name")).includes("副本"), await text("#list-region .row .row-name"));

await click("#list-region .row [data-act='rename-version']");
await sleep(400);
check("改名出现输入框", (await count("#row-rename")) === 1);
await evaluate(`(() => { const i = document.querySelector("#row-rename"); i.value = "我的世界 试玩";
  i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); })()`);
await sleep(900);
check("改名生效", (await text("#list-region .row .row-name")).includes("我的世界 试玩"), await text("#list-region .row .row-name"));

// 删除先问一句：默认是放进回收站，能反悔
const rowsBeforeRemove = await count("#list-region .row");
await click("#list-region .row [data-act='remove']");
await sleep(300);
check("删除前会问一句", (await count(".ask")) === 1);
check("问的是放进回收站", (await text(".ask")).includes("回收站"), await text(".ask h2"));
check("取消按钮说的是人话", (await text(".ask .btn")) !== "先不下载", await text(".ask .btn"));
await click('[data-act="ask-cancel"]');
await sleep(250);
check("取消以后版本还在", (await count("#list-region .row")) === rowsBeforeRemove, `${rowsBeforeRemove} 行`);
check("取消以后浮层收起", (await count(".ask")) === 0);

// 搜索
await typeInto("#q", "1.20");
await sleep(300);
check("搜索 1.20 只剩一条", (await count("#list-region .row")) === 1, `${await count("#list-region .row")} 行`);
await typeInto("#q", "");
await sleep(300);

// 安装页
await click('[data-act="nav"][data-view="install"]');
await sleep(800);
check("分类有五种", (await count(".chip")) === 5, `${await count(".chip")} 个`);
const chips = await evaluate(`[...document.querySelectorAll(".chip")].map((c) => c.textContent.trim())`);
check("分类文案正确", chips[0].startsWith("全部") && chips[2].startsWith("预览版"), chips.join(" / "));
check("远端超过 8 条", (await count("#list-region .row")) > 8, `${await count("#list-region .row")} 条`);

// 分类芯片：点完当场变色，不许等刷新
await evaluate(`document.querySelector("#q").dataset.mark = "keep"`);
await click('.chip[data-kind="snapshot"]');
await sleep(160);
check(
  "点分类后芯片立刻变色",
  (await evaluate(`document.querySelector(".chip[data-kind='snapshot']")?.classList.contains("is-on")`)) === true,
);
check(
  "切分类没有整页重画",
  (await evaluate(`document.querySelector("#q")?.dataset.mark`)) === "keep",
);
await click('.chip[data-kind="all"]');
await sleep(200);

// 打开详情
await click("#list-region [data-act='open-sheet']");
await sleep(1200);
check("详情浮层打开", (await count(".sheet")) === 1);
check("有版本简介", (await text(".sheet-desc")).length > 10, (await text(".sheet-desc")).slice(0, 30));
check("四个数据格", (await count(".fact")) === 4, `${await count(".fact")} 个`);
check("加载器至少四种", (await count(".loader")) >= 4, `${await count(".loader")} 个`);
check("Fabric 自动选中", (await text(".loader.is-on .loader-name")) === "Fabric");
check("Fabric API 一栏出现", (await count("#api-ver")) === 1);
check("Fabric 版本下拉有内容", (await count("#loader-ver option")) > 0, `${await count("#loader-ver option")} 个版本`);
check("安装详情可以起名字", (await count("#sheet-name")) === 1);

// 换加载器不该整块重画：给 aside 打个记号，改动后记号必须还在
await evaluate(`document.querySelector(".sheet").dataset.mark = "keep"`);
await click('.loader[data-loader="vanilla"]');
await sleep(350);
check("纯净版隐藏 Fabric API", (await count("#api-ver")) === 0);
check("改加载器不重建浮层", (await evaluate(`document.querySelector(".sheet")?.dataset.mark`)) === "keep");
await click('.loader[data-loader="fabric"]');
await sleep(400);

await click('[data-act="confirm-install"]');
await sleep(450);
check("浮层关闭后开始装", (await count(".sheet")) === 0);
check("点了安装立刻回到版本页", (await text(".head h1")) === "版本", await text(".head h1"));
check("没装完的位置先放骨架", (await count(".row-installing")) === 1);
check("底部出现进度条", (await count(".dock-row")) === 1);

// 进度条不许整块重建：先记一个 id 再比对
await evaluate(`document.querySelector(".dock-row").dataset.mark = "keep"`);
const dock0 = await text(".dock-row");
check("进度条带阶段名", dock0.includes("获取") || dock0.includes("核心文件") || dock0.includes("依赖"), dock0.slice(0, 40));

let maxPct = 0;
let keptDock = true;
for (let i = 0; i < 40; i++) {
  await sleep(300);
  const pct = await text(".dock-row .dock-pct");
  const n = parseInt(pct, 10);
  if (Number.isFinite(n) && n > maxPct) maxPct = n;
  const mark = await evaluate(`document.querySelector(".dock-row")?.dataset.mark ?? "gone"`);
  if (mark === "gone" && (await count(".dock-row")) > 0) keptDock = false;
  if ((await count(".dock-row")) === 0 && i > 2) break;
}
check("进度条走到 100%", maxPct >= 100, `最高 ${maxPct}%`);
check("进度条就地更新不重建", keptDock);

await sleep(700);
await click('[data-act="nav"][data-view="versions"]');
await sleep(500);
const rowsAfter = await count("#list-region .row");
check("装完版本进列表", rowsAfter >= rows0 + 1, `${rowsAfter} 行`);
check("装完骨架没了", (await count(".row-installing")) === 0);

// 多选：勾两行出批量条，再取消
await click("#list-region .row .check");
await sleep(140);
await evaluate(`document.querySelectorAll("#list-region .row .check")[1]?.click()`);
await sleep(200);
check("勾选后行变选中态", (await count("#list-region .row.is-picked")) === 2, `${await count("#list-region .row.is-picked")} 行`);
check("多选出现批量条", (await count(".bulkbar")) === 1);
check("批量条报出数量", (await text(".bulkbar-n")).includes("2"), await text(".bulkbar-n"));
await click('[data-act="clear-selection"]');
await sleep(250);
check("取消选择后批量条收起", (await count(".bulkbar")) === 0);

// 长列表分窗 + 版本行内核小字
check("版本列表是分窗空壳", (await count('[data-vlist="versions"]')) === 1);
check("第一屏只画可见范围", (await count('[data-vlist="versions"] [data-vbody] > .row')) === (await count("#list-region .row")));
check("版本行带内核版本小字", (await count("#list-region .row .row-mc")) > 0, `${await count("#list-region .row .row-mc")} 个`);

// 管理页：五类内容 + 真实图标 + 内容多选
await click("#list-region .row [data-act='open-manage']");
await sleep(900);
check("进入管理页", (await count(".head-back")) === 1, await text(".head h1"));
check("管理页五类内容", (await count(".mtab")) === 5, `${await count(".mtab")} 个`);
check("管理页每类都有图标", (await count(".mtab svg")) === 5, `${await count(".mtab svg")} 个`);
const manageRows = await count(".crow");
check("管理页内容列表是分窗空壳", (await count('[data-vlist="contents"]')) === 1, `${manageRows} 行`);
check("内容行都有图标位", (await count(".crow .ctile")) === manageRows, `${await count(".crow .ctile")} / ${manageRows}`);
if (manageRows > 0) {
  await click(".crow .check");
  await sleep(200);
  check("内容也能多选", (await count(".crow.is-picked")) === 1);
  check("内容批量条报数", (await text(".mtab-n")) !== "", await text(".mtab-n"));
  await click('[data-act="clear-content-selection"]');
  await sleep(200);
  check("取消内容选择", (await count(".crow.is-picked")) === 0);

  // 点一行内容 → 按文件名去资源站找，弹出和下载页同一种卡片
  await click(".crow .crow-name");
  await sleep(3200);
  const localCardTitle = await text("#res-layer .res-sheet .res-head-text h2");
  check("点内容弹出在线卡片", (await count("#res-layer .res-sheet")) === 1, localCardTitle);
  check("卡片标题是资源名不是文件名", localCardTitle.length > 0 && !/\.(jar|zip)$/i.test(localCardTitle), localCardTitle);
  check("卡片里有版本清单", (await count("#res-layer [data-block='versions']")) === 1);
  await click('[data-act="close-res"]');
  await sleep(400);
}
await click('[data-act="close-manage"]');
await sleep(500);
check("退出管理页回到版本", (await text(".head h1")) === "版本", await text(".head h1"));

// 启动与强制关闭
await click("#list-region .row [data-act='launch']");
await sleep(1500);
check("出现运行横幅", (await count(".running-bar")) === 1);
await click('[data-act="kill"]');
await sleep(1200);
check("强制关闭后横幅消失", (await count(".running-bar")) === 0);

// 设置
await click('[data-act="nav"][data-view="settings"]');
await sleep(600);
async function setTab(name) {
  await click(`[data-act="set-tab"][data-tab="${name}"]`);
  await sleep(350);
}

// 录制搬去插件之后只剩四个区：通用 / 游戏 / 外观 / 账号
check("设置分四个区", (await count(".set-tab")) === 4, `${await count(".set-tab")} 个`);
check("默认停在通用区", (await text(".set-tab.is-on")) === "通用", await text(".set-tab.is-on"));
check("通用区四行以上", (await count(".setting")) >= 4, `${await count(".setting")} 行`);
check("内存有自动与手填两种", (await count('[data-act="memory-auto"]')) === 1 && (await count('[data-act="memory-mb"]')) === 1);
check("内存手填在自动时是灰的", (await evaluate(`document.querySelector('[data-act="memory-mb"]')?.disabled`)) === true);
await click('[data-act="memory-auto"]');
await sleep(500);
check("关掉自动后能手填内存", (await evaluate(`document.querySelector('[data-act="memory-mb"]')?.disabled`)) === false);
await click('[data-act="memory-auto"]');
await sleep(400);
check("有下载连接数设置", (await count('[data-act="download-threads"]')) === 1);
check("关于里有版本号", /\d+\.\d+\.\d+/.test(await text('[data-block="general"]')), await text('[data-block="general"]'));

// 切到游戏区：文件夹 / 隔离 / Java / 下载 四张卡
await setTab("game");
check("切分区只有内容换，标签条还在", (await count(".set-tabs")) === 1 && (await count(".set-card")) === 4, `${await count(".set-card")} 张卡`);
check("Java 列表非空", (await count(".java-row")) >= 2, `${await count(".java-row")} 条`);
check("自动选择是默认", (await text(".java-row.is-on .java-title")) === "自动选择");
check("有「下载时先问我放哪儿」开关", (await count('[data-act="download-ask"]')) === 1);
check("默认不问位置，直接放资源文件夹", (await count('[data-act="download-ask"].is-on')) === 0);
await click('[data-act="download-ask"]');
await sleep(500);
check("拨开以后开关亮起", (await count('[data-act="download-ask"].is-on')) === 1);
check("拨开以后文案跟着变", (await text('[data-block="dlprefs"]')).includes("选择框"), await text('[data-block="dlprefs"]')); 
await click('[data-act="download-ask"]');
await sleep(500);
check("拨回去又是不问", (await count('[data-act="download-ask"].is-on')) === 0);

// 换 Java：点了当场变，不许卡一下再跳
await evaluate(`document.querySelector("[data-block='java'] .java-row:not(.is-on)").dataset.mark = "keep"`);
await click("[data-block='java'] .java-row:not(.is-on)");
await sleep(120);
check(
  "换 Java 立刻切到那一行",
  (await evaluate(`document.querySelector("[data-block='java'] .java-row:not(.is-on)")?.dataset.mark ?? "kept"`)) === "kept",
);
check("换 Java 后选中的是它", (await count("[data-block='java'] .java-row.is-on")) === 1);
await sleep(600);

await send("Page.captureScreenshot", { format: "png", fromSurface: true }).then(async (s) => {
  await writeFile(`../_shots/e2e-lumen.png`, Buffer.from(s.result.data, "base64"));
});

// ---------- 下载页：模组 / 材质包 / 光影 ----------
await click('[data-act="nav"][data-view="install"]');
await sleep(500);
check("下载页有五个分栏", (await count(".mtabs .mtab")) === 5, `${await count(".mtabs .mtab")} 个`);
check("游戏版本分栏默认选中", (await text(".mtabs .mtab.is-on")) === "游戏版本", await text(".mtabs .mtab.is-on"));

await click('[data-act="dl-tab"][data-tab="mod"]');
await sleep(900);
check("模组卡片出现", (await count(".rcards .rcard")) >= 4, `${await count(".rcards .rcard")} 张 · game=${await evaluate(`document.querySelector('[data-act="res-game"]')?.value`)}`);
check("搜索框切到 rq", (await evaluate(`!!document.querySelector("#rq")`)) === true);
check("游戏版本下拉默认当前版本", (await evaluate(`document.querySelector('[data-act="res-game"]').value`)) !== "all");
check("版本下拉是全量清单", (await count('[data-act="res-game"] option')) >= 10, `${await count('[data-act="res-game"] option')} 条`);
check("版本下拉按正式版/预览版分组", (await count('[data-act="res-game"] optgroup')) >= 1, `${await count('[data-act="res-game"] optgroup')} 组`);
check("模组有加载器筛选", (await evaluate(`!document.querySelector('[data-act="res-loader"]').closest(".sel").hidden`)) === true);
await sleep(900);
check("卡片标了来源平台", (await count(".rcards .rcard .rsrc")) >= 2, `${await count(".rcards .rcard .rsrc")} 个`);
check("两个平台都有的卡标两个", (await evaluate(`[...document.querySelectorAll(".rcards .rcard")].some(c => c.querySelectorAll(".rsrc").length >= 2)`)) === true);
check("卡片简介只放一句", (await evaluate(`[...document.querySelectorAll(".rcards .rcard-desc")].every(p => p.textContent.length <= 90)`)) === true);
check("卡片右下有展开提示", (await count(".rcards .rcard-more")) >= 4, `${await count(".rcards .rcard-more")} 个`);
check("推荐排在前面", (await evaluate(`(document.querySelector(".rcards .rcard .rcard-title")?.textContent ?? "").includes("Sodium")`)) === true, await text(".rcards .rcard .rcard-title"));
check("卡片显示中文名", (await evaluate(`[...document.querySelectorAll(".rcards .rcard-zh")].filter(e => e.textContent.trim()).length`)) >= 1, `${await evaluate(`[...document.querySelectorAll(".rcards .rcard-zh")].filter(e => e.textContent.trim()).map(e=>e.textContent.trim()).join("/")`)}`);

const beforeCards = await count(".rcards .rcard");
await click('[data-act="res-tag"]:not(.is-on)');
await sleep(600);
check("类型筛选按钮立刻变黑", (await count('[data-act="res-tag"].is-on')) === 1, `${await count('[data-act="res-tag"].is-on')} 个 is-on`);
check("类型筛选后列表有变化", (await count(".rcards .rcard")) !== beforeCards, `${beforeCards} → ${await count(".rcards .rcard")} 张`);
await click('[data-act="res-tag"].is-on');
await sleep(600);
check("点全部类型能还原", (await count(".rcards .rcard")) === beforeCards, `${await count(".rcards .rcard")} 张`);

await click('[data-act="open-res"]');
await sleep(1600);
check("详情浮层打开", (await count(".res-sheet")) === 1);
check("详情有五块", (await evaluate(`[...document.querySelectorAll(".res-sheet [data-block]")].map(e=>e.dataset.block).join(",")`)) === "head,gallery,desc,versions,foot");
check("画廊有图", (await count(".res-sheet .gshot")) >= 1, `${await count(".res-sheet .gshot")} 张`);
check("有推荐版本", (await count(".res-sheet .vpin .vrow.is-rec")) === 1, `${await count(".res-sheet .vrec")} 个标`);
check("双源版本按来源分段", (await count(".res-sheet .vsrc-sec")) >= 2, `${await count(".res-sheet .vsrc-sec")} 段`);
check("两个源都有平台标", (await count(".res-sheet .vsrc-head .rsrc")) >= 2, `${await count(".res-sheet .vsrc-head .rsrc")} 个`);
check("需要前置的模组列出前置卡", (await count(".res-sheet .dep")) >= 1, `${await count(".res-sheet .dep")} 张`);
check("推荐版本单独顶在版本列表最上面", (await count(".res-sheet .vpin")) === 1);
check(
  "推荐段排在分组前面",
  (await evaluate(`(() => {
    const pin = document.querySelector(".res-sheet .vpin");
    const grp = document.querySelector(".res-sheet .vgroup-wrap, .res-sheet .vrow:not(.vpin .vrow)");
    if (!pin || !grp) return false;
    return pin.getBoundingClientRect().top <= grp.getBoundingClientRect().top;
  })()`)) === true,
);
check(
  "推荐那一行不在分组里重复",
  (await evaluate(`document.querySelectorAll(".res-sheet .vgroup-body .vrow.is-rec").length`)) === 0,
);
check(
  "前置排在版本清单上面",
  (await evaluate(`(() => {
    const deps = document.querySelector(".res-sheet .deps");
    const vers = document.querySelector(".res-sheet .vgroup-wrap, .res-sheet .vrow, .res-sheet .res-none");
    if (!deps || !vers) return false;
    return deps.getBoundingClientRect().top < vers.getBoundingClientRect().top;
  })()`)) === true,
);
const descText = (await evaluate(`document.querySelector(".res-desc-body")?.textContent ?? ""`)) || "";
check("简介里没有原始标签", !/<center|<img|<div|<span/i.test(descText), descText.slice(0, 40));
check("简介默认只给一句", (await count(".res-desc-body.is-intro")) === 1);
check("简介有展开全部", (await count('[data-act="desc-open"]')) === 1);
await click('[data-act="desc-open"]');
await sleep(500);
check("简介里的图片变成真图片", (await count(".res-desc-body .md-img")) >= 1, `${await count(".res-desc-body .md-img")} 张`);
await click('[data-act="translate-desc"]');
await sleep(1200);
check("一键翻译换成中文", /[\u4e00-\u9fa5]{4,}/.test((await evaluate(`document.querySelector(".res-desc-body")?.textContent ?? ""`)) || ""));
check("翻译后按钮变成看原文", ((await evaluate(`document.querySelector('[data-act="translate-desc"]')?.textContent ?? ""`)) || "").includes("看原文"));


await evaluate(`document.querySelector(".res-sheet").dataset.keep = "1"`);
const verRows = await count(".res-sheet .vrow");
if (verRows > 1) {
  await click(".res-sheet .vrow:not(.is-on)");
  await sleep(300);
}
check("换版本不重建浮层", (await evaluate(`document.querySelector(".res-sheet")?.dataset.keep ?? "gone"`)) === "1");

await click('[data-act="open-shot"]');
await sleep(700);
check("图片查看器打开", (await count("#viewer-layer .viewer")) === 1);
await evaluate(`document.querySelector(".viewer-x").click()`);
await sleep(400);
check("查看器能关掉", (await count("#viewer-layer .viewer")) === 0);

await click('[data-act="download-res"]');
await sleep(500);
const askOpen = (await count(".ask")) === 1;
if (askOpen) {
  check("下载前有提醒", true);
  await click('[data-act="ask-ok"]');
  await sleep(1200);
}
check("下载开始（进度条出现）", (await count("#dock .dock-row")) >= 1, `${await count("#dock .dock-row")} 行`);
await evaluate(`document.querySelector('[data-act="close-res"]')?.click()`);
await sleep(400);
check("详情浮层关闭", (await count(".res-sheet")) === 0);

await click('[data-act="dl-tab"][data-tab="resourcepack"]');
await sleep(900);
check("材质包分栏有卡片", (await count(".rcards .rcard")) >= 2, `${await count(".rcards .rcard")} 张 · ${await text(".rcards")}`);
check("材质包没有加载器筛选", (await evaluate(`document.querySelector('[data-act="res-loader"]')`)) === null);
await click('[data-act="dl-tab"][data-tab="shader"]');
await sleep(900);
check("光影分栏有卡片", (await count(".rcards .rcard")) >= 2, `${await count(".rcards .rcard")} 张 · ${await text(".rcards")}`);
// 加载更多：数字不会重复、到底了会说话
await click('[data-act="dl-tab"][data-tab="mod"]');
await sleep(900);
const firstIds = await evaluate(`[...document.querySelectorAll(".rcards .rcard")].map(c=>c.dataset.id)`);
check("加载更多按钮文案", (await text('[data-act="res-more"]')).startsWith("加载更多"), await text('[data-act="res-more"]'));
await click('[data-act="res-more"]');
await sleep(1200);
const allIds = await evaluate(`[...document.querySelectorAll(".rcards .rcard")].map(c=>c.dataset.id)`);
check("加载更多后卡片变多", allIds.length > firstIds.length, `${firstIds.length} → ${allIds.length} 张`);
check("加载更多没有重复条目", new Set(allIds).size === allIds.length, `${new Set(allIds).size} 唯一 / ${allIds.length} 张`);
check("到底了会说没有更多", (await text('[data-slot="done"]')).includes("没有更多"), await text('[data-slot="done"]'));

// 详情里的版本按游戏版本折叠
await click('[data-act="open-res"]');
await sleep(1600);
const groups = await count(".res-sheet .vgroup");
check("版本按游戏版本分组", groups >= 1, `${groups} 组`);
const firstOpen = await evaluate(`document.querySelector(".res-sheet .vgroup").closest(".vgroup-wrap").classList.contains("is-open")`);
await click(".res-sheet .vgroup");
await sleep(400);
const afterOpen = await evaluate(`document.querySelector(".res-sheet .vgroup").closest(".vgroup-wrap").classList.contains("is-open")`);
check("点组头能折叠", afterOpen !== firstOpen, `${firstOpen} → ${afterOpen}`);
await evaluate(`document.querySelector(".res-sheet .vgroup-wrap").dataset.keep = "1"`);
await click(".res-sheet .vgroup");
await sleep(400);
check("再点一次能还原", (await evaluate(`document.querySelector(".res-sheet .vgroup-wrap")?.dataset.keep ?? "gone"`)) === "1", "整组没被重建");
await evaluate(`document.querySelector('[data-act="close-res"]')?.click()`);
await sleep(400);

// 窗口变化时列数跟着变
await send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(500);
const wideCols = await evaluate(`(getComputedStyle(document.querySelector(".rcards")).gridTemplateColumns.match(/px/g) || []).length`);
check("宽窗能放更多卡片", wideCols >= 3, `${wideCols} 列`);
await send("Emulation.setDeviceMetricsOverride", { width: 860, height: 780, deviceScaleFactor: 1, mobile: false });
await sleep(500);
const narrowCols = await evaluate(`(getComputedStyle(document.querySelector(".rcards")).gridTemplateColumns.match(/px/g) || []).length`);
check("窄窗收成一列", narrowCols === 1, `${narrowCols} 列`);
await send("Emulation.setDeviceMetricsOverride", { width: 1180, height: 780, deviceScaleFactor: 1, mobile: false });
await sleep(400);
await click('[data-act="dl-tab"][data-tab="game"]');
await sleep(800);
check("切回游戏版本后搜索框复原", (await evaluate(`!!document.querySelector("#q")`)) === true);
check("游戏版本列表还在", (await count("#list-region .row")) >= 1, `${await count("#list-region .row")} 行`);

// 外观 / 账号 / 音乐 / 日志 / 查看器翻页
await click('[data-act="nav"][data-view="settings"]');
await sleep(900);
await setTab("look");
check("外观区有外观卡", (await count('#panel [data-block="appearance"]')) === 1);
check("外观区有音乐卡", (await count('#panel [data-block="music"]')) === 1);
check("有自动播放开关", (await count('[data-act="music-autoplay"]')) === 1);
check(
  "自动播放是胶囊开关",
  (await evaluate(`document.querySelector('[data-act="music-autoplay"]')?.tagName ?? ""`)) === "BUTTON",
);
await click('[data-act="music-autoplay"]');
await sleep(400);
check("关掉后开关不亮", (await evaluate(`document.querySelector('[data-act="music-autoplay"]')?.getAttribute("aria-checked")`)) === "false");
await click('[data-act="music-autoplay"]');
await sleep(300);

await click('[data-act="theme"][data-theme-id="dark"]');
await sleep(500);
const darkBg = await evaluate(`getComputedStyle(document.documentElement).getPropertyValue("--bg").trim()`);
check("能切到深色主题", (await evaluate(`document.documentElement.dataset.theme`)) === "dark" && darkBg !== "#f4f3f0", darkBg);
await click('[data-act="theme"][data-theme-id="light"]');
await sleep(400);
check("能切回浅色主题", (await evaluate(`document.documentElement.dataset.theme`)) === "light");

await click('[data-act="accent"]:nth-of-type(3)');
await sleep(400);
const accent = await evaluate(`document.documentElement.style.getPropertyValue("--accent").trim()`);
check("强调色跟着换", accent.length === 7 && accent.startsWith("#"), accent);

// 背景层：标题栏必须压在它上面（不然换了背景图，右上角三个按钮就被盖住了）
check("标题栏压在背景之上", (await evaluate(`getComputedStyle(document.querySelector(".titlebar")).zIndex`)) === "2");
check("背景加载提示的元素在", (await count("#bg-wait")) === 1);

await setTab("account");
check("账号区有账号卡", (await count('#panel [data-block="accounts"]')) === 1);
check("账号按三套体系分组", (await count(".acct-group")) === 3, `${await count(".acct-group")} 组`);
check(
  "三组各写了自己的名字",
  (await evaluate(`[...document.querySelectorAll(".acct-group-t b")].map((b) => b.textContent.trim()).join("/")`)) ===
    "离线档案/LittleSkin/微软账号",
);
const acct0 = await count(".acct");
await evaluate(`document.querySelector("#new-account").value = "离线测试号"`);
await click('[data-act="account-add"]');
await sleep(900);
check("能加一个离线账号", (await count(".acct")) === acct0 + 1, `${acct0} → ${await count(".acct")}`);
check("账号区有 LittleSkin 登录入口", (await count('[data-act="account-login"][data-mode="littleskin"]')) === 1);
check("账号区有正版登录入口", (await count('[data-act="account-login"][data-mode="microsoft"]')) === 1);
await click('[data-act="account-login"][data-mode="microsoft"]');
await sleep(600);
const msTab = await evaluate(`document.querySelector('[data-act="login-mode"][data-mode="microsoft"].is-on') ? "正版" : "没切到"`);
check("正版入口点开就停在正版那一栏", msTab === "正版", msTab);
await click('[data-act="close-login"]');
await sleep(400);

await setTab("look");
await click('[data-act="music-add"]');
await sleep(900);
check("音乐列表能加进来", (await count(".mtrack")) >= 1, `${await count(".mtrack")} 首`);

await setTab("general");
await click('[data-act="open-log"]');
await sleep(900);
check("日志抽屉能打开", (await count("#log-layer .res-sheet")) === 1);
check("日志抽屉有分析结果", ((await text("#log-layer .log-sheet")).length > 10));
await click('[data-act="close-log"]');
await sleep(400);
check("日志抽屉能关掉", (await count("#log-layer .res-sheet")) === 0);

await click('[data-act="nav"][data-view="install"]');
await sleep(600);
await click('[data-act="dl-tab"][data-tab="mod"]');
await sleep(1400);
await click(".rcard");
await sleep(1500);
await click(".res-sheet .gshot");
await sleep(700);
const shot1 = await text(".viewer-count");
await click(".viewer-nav.next");
await sleep(400);
const shot2 = await text(".viewer-count");
await click(".viewer-nav.prev");
await sleep(400);
const shot3 = await text(".viewer-count");
check("查看器能翻到下一张", shot1 !== shot2, `${shot1} → ${shot2}`);
check("查看器能翻回上一张", shot3 === shot1, `${shot2} → ${shot3}`);
await click(".viewer-x");
await sleep(300);
check("查看器能关掉", (await count(".viewer")) === 0);
// 游戏文件夹 / 版本隔离
await click('[data-act="nav"][data-view="settings"]');
await sleep(500);
await setTab("game");
check("游戏区有游戏文件夹区块", (await count(".gd-row")) >= 2, `${await count(".gd-row")} 个`);
check("当前文件夹被标出来", (await count(".gd-row.is-current")) === 1);
await click('[data-act="import-gamedir"]');
await sleep(300);
const impLabel = await text(".imp-label");
check("导入时有阶段提示", impLabel.length > 2, impLabel);
check("导入时有进度条", (await count(".imp-bar > span")) === 1);
await sleep(1600);
check("导入结束后卡片消失", (await count(".imp-card")) === 0);
const curDir = await text(".gd-row.is-current .gd-path");
check("导入后换到新文件夹", curDir.includes("New"), curDir);
const isoDefault = await evaluate(`document.querySelectorAll('[data-act="set-isolation"]')[0].getAttribute("aria-checked")`);
check("新版本默认隔离是开着的", isoDefault === "true", isoDefault);
check("版本隔离列出每个版本", (await count(".iso-row")) >= 2, `${await count(".iso-row")} 行`);
await evaluate(`document.querySelectorAll('[data-act="set-isolation"]')[1].click()`);
await sleep(600);
const isoTag = await text(".iso-row:nth-of-type(2) .iso-tag");
check("能单独改一个版本的隔离", isoTag === "共用", isoTag);

// 插件：统一规范（plugin.toml + index.js + 扩展点），商店装、管理开关、日志单列
await click('[data-act="nav"][data-view="plugins"]');
await sleep(1200);
check("插件商店有卡片", (await count(".mcards .mcard")) >= 1, `${await count(".mcards .mcard")} 张`);
check("商店卡片带安装按钮", (await count('[data-act="plugin-install"]')) >= 1);
check("星数不糊一个假的 0", !(await text(".mcard-foot")).includes("★ 0"));
await click('.mcards .mcard[data-act="plugin-doc"]');
await sleep(900);
check("点卡片能打开说明页", (await count(".plug-doc-body")) === 1);
check("说明按 Markdown 渲染出标题", (await count(".plug-doc-body h1")) >= 1);
check("说明页有「回商店」", (await count('[data-act="plugin-doc-back"]')) === 1);
await click('[data-act="plugin-doc-back"]');
await sleep(600);
check("能从说明页退回商店", (await count(".plug-doc-body")) === 0);
await typeInto("#plug-q", "zzzzz");
await sleep(500);
check("商店搜索能筛空", (await count(".mcards .mcard")) === 0, `${await count(".mcards .mcard")} 张`);
check("搜不到会说一句", (await text(".plug-body")).includes("没有和"), "");
await typeInto("#plug-q", "");
await sleep(500);
check("清空搜索后卡片回来", (await count(".mcards .mcard")) >= 1);
await click('[data-act="plugin-tab"][data-tab="manage"]');
await sleep(800);
const pluginCards = await count(".pcards .pcard");
check("插件页列出已装插件", pluginCards >= 1, `${pluginCards} 张`);
const blockedBefore = await count(".pcard.is-blocked");
check("出过错的插件被停用", blockedBefore >= 1, `${blockedBefore} 张`);
const blockedReason = await text(".pcard.is-blocked .pcard-src");
check("停用原因写成人话", blockedReason.includes("已停用"), blockedReason);
if (blockedBefore >= 1) {
  await click('.pcard.is-blocked [data-act="plugin-enable"]');
  await sleep(1000);
  const afterEnable = await count(".pcard.is-blocked");
  check("重新启用后不算停用", afterEnable === blockedBefore - 1, `${blockedBefore} → ${afterEnable}`);
}
const enabledBefore = await count('[data-act="plugin-disable"]');
if (enabledBefore >= 1) {
  await click('[data-act="plugin-disable"]');
  await sleep(1000);
  const blockedAfter = await count(".pcard.is-blocked");
  check("停用一张卡会变成已停用", blockedAfter >= blockedBefore + 1, `${blockedBefore} → ${blockedAfter}`);
  await click('.pcard.is-blocked [data-act="plugin-enable"]');
  await sleep(1000);
}
await click('[data-act="plugin-tab"][data-tab="log"]');
await sleep(900);
check("日志是插件页的第三栏", (await text(".plug-tabs .set-tab.is-on")).includes("日志"), await text(".plug-tabs .set-tab.is-on"));
check("日志页有清空按钮", (await count('[data-act="plugin-log-clear"]')) === 1);
await click('[data-act="plugin-tab"][data-tab="manage"]');
await sleep(700);
check("插件页有脚手架入口", (await count("#new-plugin-id")) === 1);
const cardsBeforeScaffold = await count(".pcards .pcard");
await typeInto("#new-plugin-id", "acme.test");
await click('[data-act="plugin-scaffold"]');
await sleep(1600);
check("脚手架能生成插件骨架", (await count('[data-plugin="acme.test"]')) === 1, `${cardsBeforeScaffold} → ${await count(".pcards .pcard")}`);
await click('[data-plugin="acme.test"] [data-act="plugin-remove"]');
await sleep(900);

// 插件开发文档：内置 PLUGIN_SPEC.md 与 EXTENSIONS.md，离线也能翻
await click('[data-act="plugin-tab"][data-tab="docs"]');
await sleep(900);
check("开发文档能打开", (await text(".plug-tabs.is-sub .set-tab.is-on")).includes("规范"), await text(".head-title"));
check("规范写清了目录结构", (await text(".doc")).includes("plugin.toml"), "");
check("开发文档有章节", (await count(".doc h2")) >= 5, `${await count(".doc h2")} 节`);
check("开发文档有表格", (await count(".doc .md-table table")) >= 1, `${await count(".doc .md-table table")} 张`);
check("开发文档带代码示例", (await count(".doc pre code")) >= 3, `${await count(".doc pre code")} 段`);
await click('[data-act="plugin-docs-tab"][data-tab="ext"]');
await sleep(700);
check("扩展点页能切过去", (await text(".plug-tabs.is-sub .set-tab.is-on")).includes("扩展点"), await text(".head-title"));
check("扩展点页写了钩子与锚点", (await text(".doc")).includes("kernel.launchArgs") && (await text(".doc")).includes("home.afterCards"), "");
await click('[data-act="nav"][data-view="plugins"]');
await sleep(800);

// 欢迎/更新说明：一张卡片盖住整窗，关掉之后不再出现
await send("Page.navigate", { url: `${APP}?welcome=first` });
await sleep(2600);
check("第一次打开会先说明", (await count("#welcome-layer.is-on")) === 1);
check("说明里列了这一版做什么", (await count(".wn-item")) >= 8, `${await count(".wn-item")} 条`);
check("第一次见面用的标题", (await text(".wn-kicker")).includes("第一次见面"), await text(".wn-kicker"));
await click('[data-act="welcome-close"]');
await sleep(600);
check("关掉之后这张卡就没了", (await count("#welcome-layer.is-on")) === 0);
await send("Page.navigate", { url: `${APP}?welcome=update` });
await sleep(2600);
check("更新之后换成另一种说法", (await text(".wn-kicker")).includes("这次更新了什么"), await text(".wn-kicker"));
check("更新说明里的按钮是知道了", (await text(".wn-go")).includes("知道了"), await text(".wn-go"));
await click('[data-act="welcome-close"]');
await sleep(600);

// 设置 → 通用 → 更新卡
await click('[data-act="nav"][data-view="settings"]');
await sleep(800);
await click('[data-act="set-tab"][data-tab="general"]');
await sleep(500);
check("通用里有更新卡", (await count('[data-block="update"] .upd-row')) === 3, `${await count('[data-block="update"] .upd-row')} 行`);
check("更新卡有两条通道可选", (await count('[data-act="update-channel"]')) === 2);
check("更新卡有自动检查开关", (await count('[data-act="update-auto"]')) === 1);
const updateNote = await text('[data-block="update"]');
check("更新卡说的是人话", /最新|发布|新版本|没回答/.test(updateNote), updateNote.slice(0, 40));

// 整合包：版本页导入 + 下载页装成版本
await click('[data-act="nav"][data-view="versions"]');
await sleep(700);
check("版本页有添加整合包入口", (await count('[data-act="import-pack"]')) === 1);
await click('[data-act="import-pack"]');
await sleep(1600);
const verText = await text('[data-vlist="versions"]');
check("导入的整合包出现在版本列表", verText.includes("更好的冒险"), verText.slice(0, 40));

await click('[data-act="nav"][data-view="install"]');
await sleep(600);
await click('[data-act="dl-tab"][data-tab="modpack"]');
await sleep(1500);
check("整合包也有卡片", (await count(".rcard")) >= 1, `${await count(".rcard")} 张`);
// 整合包按类型挑，不按游戏版本：版本下拉收起来，类型标签顶上来
check("整合包没有版本下拉", (await count('select[data-act="res-game"]')) === 0);
check("整合包没有加载器下拉", (await count('select[data-act="res-loader"]')) === 0);
const packChips = await count(".res-tags .chip");
check("整合包有类型标签", packChips >= 6, `${packChips} 个`);
const packAll = await count(".rcard");
await click('[data-act="res-tag"][data-tag="technology"]');
await sleep(1500);
const packTech = await count(".rcard");
check("按类型筛整合包能筛出东西", packTech >= 1 && packTech <= packAll, `${packAll} → ${packTech}`);
await click('[data-act="res-tag"][data-tag="all"]');
await sleep(1200);
await click(".rcard");
await sleep(1600);
check("整合包详情能一键装成版本", (await evaluate(`!!document.querySelector(".res-sheet [data-act=\\"pack-install\\"]")`)) === true);
await click(".res-sheet .res-x");
await sleep(400);
// 进度中心与游戏录制（本轮新增）
await click('[data-act="nav"][data-view="progress"]');
await sleep(400);
check("左栏有进度入口", (await count('[data-act="nav"][data-view="progress"]')) === 1);
check("进度页有正在进行与历史两块", (await count(".hist-live")) === 1 && (await count('[data-block="histlist"]')) === 1);
check("历史能分段加载", (await count('[data-act="history-more"]')) === 1 || (await text('[data-block="histlist"]')).includes("已经到底"));
await click('[data-act="nav"][data-view="settings"]');
await sleep(400);
// 录制是插件自己的功能：没装这个插件时，启动器里不该出现任何录制入口
check(
  "设置里没有录制分区（录制完全由插件提供）",
  (await count('[data-act="set-tab"][data-tab="record"]')) === 0 &&
    (await count('[data-block="recorder"]')) === 0,
);
check(
  "没有内置的录制按钮与设置行",
  (await count('[data-act="rec-encoder"]')) === 0 && (await count('[data-act="rec-pick"]')) === 0,
);
await click('[data-act="nav"][data-view="home"]');
await sleep(400);

check("没有运行时错误", problems.length === 0, problems.slice(0, 3).join(" || "));

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} 通过`);
ws.close();
child.kill();
process.exit(failed ? 1 : 0);
