const fs = require("fs");

let main = fs.readFileSync("src/main.ts", "utf8");
const need = (t, n, l) => {
  if (!t.includes(n)) throw new Error("缺锚点: " + l);
  return t;
};

/* 1) import pluginDocsPanel */
if (!main.includes("pluginDocsPanel")) {
  main = main.replace(
    'import { downloadPrefsSection } from "./views";',
    'import { downloadPrefsSection, pluginDocsPanel } from "./views";',
  );
  console.log("import pluginDocsPanel");
}

/* 2) 补回被删掉的 click 分支 */
if (!main.includes('case "download-ask":')) {
  main = need(main, '    case "plugin-scan":', "plugin-scan").replace(
    '    case "plugin-scan":',
    `    case "download-ask":
      void toggleDownloadAsk();
      break;
    case "update-check":
      void checkUpdate(true);
      break;
    case "update-go":
      void runUpdate();
      break;
    case "update-channel":
      void chooseUpdateChannel(actEl.dataset.channel === "preview" ? "preview" : "stable");
      break;
    case "update-auto":
      void toggleUpdateAuto();
      break;
    case "welcome-close":
      void closeWelcome();
      break;
    case "welcome-open":
      reopenWelcome();
      break;
    case "plugin-scan":`,
  );
  console.log("click 分支补齐");
}

/* 3) 文档分栏改成原地换内容（paintPanel 对同视图会短路） */
if (!main.includes("function switchDocsTab(")) {
  main = need(main, '    case "plugin-docs-tab": {', "docs-tab case").replace(
    '    case "plugin-docs-tab": {',
    `    case "plugin-docs-tab": {
      const tab = actEl.dataset.tab === "ext" ? "ext" : "spec";
      switchDocsTab(tab);
      break;
    }
    case "plugin-docs-tab-unused": {`,
  );
  main = main.replace(
    "async function scaffoldPlugin(",
    `function switchDocsTab(tab: "spec" | "ext"): void {
  if (store.docsTab === tab) return;
  store.docsTab = tab;
  swapHTML(panelEl, pluginDocsPanel(store));
  window.scrollTo({ top: 0 });
}

async function scaffoldPlugin(`,
  );
  console.log("switchDocsTab");
}

/* 4) 下载开关的实际动作 */
if (!main.includes("async function toggleDownloadAsk(")) {
  main = need(main, "async function setPluginEnabled(", "setPluginEnabled").replace(
    "async function setPluginEnabled(",
    `async function toggleDownloadAsk(): Promise<void> {
  const ask = store.env?.askDownloadDir === true;
  try {
    store.env = await core.downloadPrefs(!ask);
    patchBlocks(panelEl, { dlprefs: downloadPrefsSection(store) });
  } catch (e) {
    toast(problemText(e, "这个开关先没存住，再试一次。"), "warn");
  }
}

async function setPluginEnabled(`,
  );
  console.log("toggleDownloadAsk");
}

fs.writeFileSync("src/main.ts", main, "utf8");
