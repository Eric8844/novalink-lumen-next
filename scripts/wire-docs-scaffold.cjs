const fs = require("fs");
const must = (text, needle, label) => {
  if (!text.includes(needle)) throw new Error("找不到锚点：" + label);
  return text;
};

/* ---------- views.ts：panel 分支 + 脚手架一行 ---------- */
let views = fs.readFileSync("src/views.ts", "utf8");
if (!views.includes('s.view === "plugdocs"')) {
  views = must(views, '              : s.view === "plugins"\n                ? pluginsPanel(s)\n                : versionsPanel(s);', "panel")
    .replace(
      '              : s.view === "plugins"\n                ? pluginsPanel(s)\n                : versionsPanel(s);',
      '              : s.view === "plugins"\n                ? pluginsPanel(s)\n                : s.view === "plugdocs"\n                  ? pluginDocsPanel(s)\n                  : versionsPanel(s);',
    );
  console.log("views: panel 分支");
}
if (!views.includes("new-plugin-id")) {
  views = must(views, '  <div class="plug-foot">', "plug-foot").replace(
    '  <div class="plug-foot">',
    `  <div class="plug-new">
    <input id="new-plugin-id" class="plug-new-input" placeholder="插件 id，例如 acme.hello" />
    <button class="btn sm" data-act="plugin-scaffold">生成骨架</button>
    <span class="plug-new-hint">会写出一份能直接放进 plugins/ 加载的最小插件</span>
  </div>
  <div class="plug-foot">`,
  );
  console.log("views: 脚手架一行");
}
fs.writeFileSync("src/views.ts", views, "utf8");

/* ---------- main.ts：三个 click 分支 + scaffoldPlugin ---------- */
let main = fs.readFileSync("src/main.ts", "utf8");
if (!main.includes('case "plugin-docs":')) {
  main = must(main, '    case "plugin-scan":', "plugin-scan").replace(
    '    case "plugin-scan":',
    `    case "plugin-docs":
      sessionStorage.removeItem("lumen.mockRestart");
      void goto("plugdocs");
      break;
    case "plugin-docs-tab": {
      const tab = actEl.dataset.tab === "ext" ? "ext" : "spec";
      if (store.docsTab !== tab) {
        store.docsTab = tab;
        paintPanel();
      }
      break;
    }
    case "plugin-scaffold": {
      const field = root.querySelector<HTMLInputElement>("#new-plugin-id");
      const wanted = (field?.value ?? "").trim();
      if (!/^[a-z0-9]+(\\.[a-z0-9-]+)*$/.test(wanted)) {
        toast("插件 id 只能用小写字母、数字和点，例如 acme.hello", "warn");
        break;
      }
      void scaffoldPlugin(wanted);
      break;
    }
    case "plugin-scan":`,
  );
  console.log("main: click 分支");
}
if (!main.includes("async function scaffoldPlugin(")) {
  main = must(main, "async function setPluginEnabled(", "setPluginEnabled").replace(
    "async function setPluginEnabled(",
    `async function scaffoldPlugin(id: string): Promise<void> {
  try {
    const dir = await core.pluginScaffold(id);
    toast(\`骨架已经写到 \${dir}，可以直接改了\`);
    const field = root.querySelector<HTMLInputElement>("#new-plugin-id");
    if (field) field.value = "";
    await reloadPluginScene(false);
  } catch (e) {
    toast(problemText(e, "骨架没生成成，再试一次。"), "warn");
  }
}

async function setPluginEnabled(`,
  );
  console.log("main: scaffoldPlugin");
}
fs.writeFileSync("src/main.ts", main, "utf8");

/* ---------- core.ts：预览场景里加一个「出错被停用」的演示插件 ---------- */
let core = fs.readFileSync("src/core.ts", "utf8");
if (!core.includes("demo.broken")) {
  core = must(core, "  async scan(): Promise<Scene> {\n    return {", "mock scan").replace(
    "  async scan(): Promise<Scene> {\n    return {",
    `  async scan(): Promise<Scene> {
    if (!this.pluginViews.some((p) => p.id === "demo.broken")) {
      this.pluginViews.push({
        id: "demo.broken",
        name: "出错示例",
        version: "0.1.0",
        entry: "index.js",
        enabled: false,
        disabledReason: "init 失败：故意抛错（自愈演示）",
        hooks: [],
        mounts: [],
        services: [],
      });
    }
    return {`,
  );
  console.log("core: demo.broken");
}
fs.writeFileSync("src/core.ts", core, "utf8");
