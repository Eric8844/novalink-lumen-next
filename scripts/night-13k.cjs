const fs = require("fs");
let m = fs.readFileSync("src/main.ts", "utf8");
m = m.replace(
  `function switchDocsTab(tab: "spec" | "ext"): void {
  if (store.docsTab === tab) return;
  store.docsTab = tab;
  swapHTML(panelEl, pluginDocsPanel(store));
  window.scrollTo({ top: 0 });
}`,
  `function switchDocsTab(tab: "spec" | "ext"): void {
  if (store.docsTab === tab) return;
  store.docsTab = tab;
  // 文档现在是插件页的一个分栏：只换那一块，不整页跳走
  if (store.view === "plugins") {
    patchBlocks(panelEl, { plugbody: pluginDocsBody(store) });
    const body = panelEl.querySelector<HTMLElement>(".plug-body");
    if (body) {
      body.classList.remove("is-slide-l", "is-slide-r");
      void body.offsetWidth;
      body.classList.add("is-slide-l");
    }
    syncTabInk(panelEl);
    return;
  }
  swapHTML(panelEl, pluginDocsPanel(store));
  window.scrollTo({ top: 0 });
}`,
);
fs.writeFileSync("src/main.ts", m, "utf8");
console.log("main.ts: switchDocsTab 分栏内切换");
