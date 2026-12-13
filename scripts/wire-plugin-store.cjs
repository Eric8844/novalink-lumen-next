const fs = require("fs");

let main = fs.readFileSync("src/main.ts", "utf8");
const before = main;

/* 1) store 初值 */
if (!main.includes("pluginsTab:")) {
  main = main.replace(
    'const store: Store = {\n  view: "home",\n  docsTab: "spec",',
    'const store: Store = {\n  view: "home",\n  docsTab: "spec",\n  pluginsTab: "market",\n  pluginMarket: null,\n  pluginMarketError: null,\n  pluginMarketBusy: false,\n  pluginQuery: "",',
  );
  if (!main.includes("pluginsTab:")) throw new Error("store 初值没插进去");
  console.log("main.ts: store 插件商店字段");
}

/* 2) 进插件页时按需取商店清单 */
if (!main.includes('if (view === "plugins")')) {
  main = main.replace(
    '  if (view === "settings" && !store.env) void loadEnvThenPaint();',
    '  if (view === "settings" && !store.env) void loadEnvThenPaint();\n  if (view === "plugins" && store.pluginsTab === "market" && !store.pluginMarket) void loadPluginMarket(false);\n  if (view === "pluglog") void refreshPluginLog();',
  );
  if (!main.includes('if (view === "plugins")')) throw new Error("goto 钩子没插进去");
  console.log("main.ts: goto 按需加载");
}

/* 3) click 分支：分栏 / 刷新 / 安装 / 日志刷新 */
if (!main.includes('case "plugin-tab":')) {
  main = main.replace(
    '    case "plugin-scan":',
    `    case "plugin-tab":
      switchPluginsTab(actEl.dataset.tab === "manage" ? "manage" : "market");
      break;
    case "plugin-market-refresh":
      void loadPluginMarket(true);
      break;
    case "plugin-install":
      if (actEl.dataset.repo) void installMarketPlugin(actEl.dataset.repo);
      break;
    case "plugin-log-refresh":
      void refreshPluginLog();
      break;
    case "plugin-scan":`,
  );
  if (!main.includes('case "plugin-tab":')) throw new Error("click 分支没插进去");
  console.log("main.ts: click 分支");
}

/* 4) 输入框：商店搜索词，就地过滤 */
if (!main.includes('actEl.dataset.act === "plugin-query"') && !main.includes('if (actEl.id === "plug-q")')) {
  const marker = '  if (input.id === "new-plugin-id") return;';
  if (main.includes(marker)) {
    main = main.replace(
      marker,
      `  if (input.id === "plug-q") {
    store.pluginQuery = input.value;
    repaintPlugins();
    return;
  }
  if (input.id === "new-plugin-id") return;`,
    );
    console.log("main.ts: 搜索输入");
  }
}

/* 5) 新函数：分栏 / 取清单 / 安装 / 日志 */
if (!main.includes("async function loadPluginMarket(")) {
  main = main.replace(
    "function repaintPlugins(): void {",
    `/** 商店和管理是同一页的两栏：切换时整页重画一次，头部的按钮也跟着换 */
function switchPluginsTab(tab: "market" | "manage"): void {
  if (store.pluginsTab === tab) return;
  store.pluginsTab = tab;
  paintPanel();
  if (tab === "market" && !store.pluginMarket && !store.pluginMarketBusy) void loadPluginMarket(false);
}

/** 去商店取清单；取不到就留住上一次的结果，只把原因写在页面上 */
async function loadPluginMarket(refresh: boolean): Promise<void> {
  if (store.pluginMarketBusy) return;
  store.pluginMarketBusy = true;
  store.pluginMarketError = null;
  repaintPlugins();
  try {
    store.pluginMarket = await core.pluginMarket(refresh, "");
  } catch (e) {
    store.pluginMarketError = problemText(e, "商店这会儿没拿到清单，检查网络后再试一次。");
  } finally {
    store.pluginMarketBusy = false;
    repaintPlugins();
  }
}

/** 点一下就从商店装进来：装好了直接切到「插件管理」，让人看见它在列表里 */
async function installMarketPlugin(repo: string): Promise<void> {
  if (store.pluginBusy) return;
  store.pluginBusy = repo;
  repaintPlugins();
  try {
    const plugin = await core.pluginInstall(repo);
    if (store.pluginMarket) {
      store.pluginMarket = store.pluginMarket.map((m) =>
        m.repo === repo ? { ...m, installed: true } : m,
      );
    }
    await reloadPluginScene(false);
    store.pluginsTab = "manage";
    paintPanel();
    toast(\`\${plugin.name} 装好了\`, "ok");
  } catch (e) {
    toast(problemText(e, "这个插件没装上，稍后再试一次。"), "warn");
  } finally {
    store.pluginBusy = null;
    repaintPlugins();
  }
}

/** 「日志」那一栏：重新读一遍插件日志 */
async function refreshPluginLog(): Promise<void> {
  try {
    store.pluginLog = await core.pluginLog(200);
  } catch {
    // 读不到日志不算故障，保留上一次的内容
  }
  if (store.view === "pluglog") paintPanel();
}

function repaintPlugins(): void {`,
  );
  if (!main.includes("async function loadPluginMarket(")) throw new Error("新函数没插进去");
  console.log("main.ts: 商店函数");
}

if (main === before) throw new Error("main.ts 没有任何改动");
fs.writeFileSync("src/main.ts", main, "utf8");
