const fs = require("fs");
let m = fs.readFileSync("src/main.ts", "utf8");

/* 1) 插件分栏加上「开发文档」，并带方向滑动 */
m = m.replace(
  `function switchPluginsTab(tab: "market" | "manage" | "log"): void {
  if (store.pluginsTab === tab) return;
  store.pluginsTab = tab;`,
  `const PLUG_TAB_ORDER: Array<"market" | "manage" | "log" | "docs"> = ["market", "manage", "log", "docs"];

function switchPluginsTab(tab: "market" | "manage" | "log" | "docs"): void {
  if (store.pluginsTab === tab) return;
  const wise = PLUG_TAB_ORDER.indexOf(tab) - PLUG_TAB_ORDER.indexOf(store.pluginsTab);
  store.pluginsTab = tab;`,
);

m = m.replace(
  `  // 同一页里换栏，要整页重画才会把标签条和页头一起换过去
  paintPanel({ force: true });
  if (tab === "market" && !store.pluginMarket && !store.pluginMarketBusy) void loadPluginMarket(false);
  if (tab === "log") void refreshPluginLog();
}`,
  `  // 同一页里换栏，要整页重画才会把标签条和页头一起换过去
  paintPanel({ force: true });
  const body = panelEl.querySelector<HTMLElement>(".plug-body");
  if (body) {
    body.classList.remove("is-slide-l", "is-slide-r");
    void body.offsetWidth;
    body.classList.add(wise > 0 ? "is-slide-l" : "is-slide-r");
  }
  syncTabInk(panelEl);
  if (tab === "market" && !store.pluginMarket && !store.pluginMarketBusy) void loadPluginMarket(false);
  if (tab === "log") void refreshPluginLog();
}`,
);

/* 2) 设置分栏也滑一下 */
m = m.replace(
  `  patchBlocks(panelEl, { setbody: settingsBody(store) });
  void mountCurrentPluginSection();
  if (tab === "account") void ensureProfiles();
}`,
  `  patchBlocks(panelEl, { setbody: settingsBody(store) });
  const body = panelEl.querySelector<HTMLElement>(".set-body");
  if (body) {
    body.classList.remove("is-slide-l", "is-slide-r");
    void body.offsetWidth;
    body.classList.add("is-slide-l");
  }
  syncTabInk(panelEl);
  syncDropdowns(panelEl);
  void mountCurrentPluginSection();
  if (tab === "account") void ensureProfiles();
}`,
);

/* 3) 开发文档：并入插件页（不再跳单独视图）；插件日志：去插件页的日志栏 */
m = m.replace(
  `    case "plugin-docs":
      sessionStorage.removeItem("lumen.mockRestart");
      void goto("plugdocs");
      break;`,
  `    case "plugin-docs":
      sessionStorage.removeItem("lumen.mockRestart");
      if (store.view === "plugins") switchPluginsTab("docs");
      else void goto("plugins").then(() => switchPluginsTab("docs"));
      break;
    case "plugin-log-open":
      sessionStorage.removeItem("lumen.mockRestart");
      if (store.view === "plugins") switchPluginsTab("log");
      else void goto("plugins").then(() => switchPluginsTab("log"));
      break;`,
);

fs.writeFileSync("src/main.ts", m, "utf8");
console.log("main.ts: 分栏滑动 + 文档/日志入口");
