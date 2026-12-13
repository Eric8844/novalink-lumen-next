const fs = require("fs");

/* ================= views.ts ================= */
let views = fs.readFileSync("src/views.ts", "utf8");

if (!views.includes('PLUGIN_SPEC.md?raw')) {
  views = views.replace(
    'import type {',
    'import specRaw from "../PLUGIN_SPEC.md?raw";\nimport extensionsRaw from "../EXTENSIONS.md?raw";\nimport type {',
  );
  console.log("views.ts: 文档原文导入");
}

/* Store 加 docsTab */
if (!views.includes("docsTab:")) {
  views = views.replace(
    "export interface Store {\n  view: View;",
    'export interface Store {\n  view: View;\n  /** 插件文档页停在哪一页：规范 / 扩展点 */\n  docsTab: "spec" | "ext";',
  );
  console.log("views.ts: Store.docsTab");
}

/* panel 分支 */
if (!views.includes("pluginDocsPanel(s)")) {
  views = views.replace(
    's.view === "plugins"\n            ? pluginsPanel(s)',
    's.view === "plugins"\n            ? pluginsPanel(s)\n            : s.view === "plugdocs"\n              ? pluginDocsPanel(s)',
  );
  console.log("views.ts: panel 分支");
}

/* 插件页头加「开发文档」按钮 */
if (!views.includes('data-act="plugin-docs"')) {
  views = views.replace(
    '<button class="btn" data-act="plugin-scan">重新扫描</button>',
    '<button class="btn" data-act="plugin-docs">开发文档</button>\n      <button class="btn" data-act="plugin-scan">重新扫描</button>',
  );
  console.log("views.ts: 开发文档入口");
}

/* 插件页底部加脚手架 */
if (!views.includes('data-act="plugin-scaffold"')) {
  views = views.replace(
    '    <span class="plug-foot-hint">插件目录：',
    `    <span class="plug-foot-hint">插件目录：`,
  );
  views = views.replace(
    '</div>\n  </div><div class="plug-foot">',
    '</div>\n  </div><div class="plug-new">\n      <input id="new-plugin-id" class="plug-new-input" placeholder="新插件 id，例如 acme.hello" spellcheck="false" />\n      <button class="btn" data-act="plugin-scaffold">生成骨架</button>\n      <span class="plug-new-hint">会在 plugins/ 下生成 plugin.toml、index.js、ui.css，重启后即可加载</span>\n    </div><div class="plug-foot">',
  );
  console.log("views.ts: 脚手架入口");
}

/* 文档页 */
if (!views.includes("export function pluginDocsPanel(")) {
  const docs = `
export function pluginDocsPanel(s: Store): string {
  const spec = s.docsTab !== "ext";
  return \`<div class="head">
    <div>
      <h1 class="head-title">\${spec ? "插件开发规范" : "扩展点一览"}</h1>
      <p class="head-sub">\${spec ? "一份插件 = plugin.toml + index.js；init(host) 拿到宿主能力，所有改动都走扩展点。" : "钩子、界面锚点、可替换服务：命名统一 camelCase，全部登记在 EXTENSIONS.md。"}</p>
    </div>
    <div class="head-tools">
      <button class="btn" data-act="nav" data-view="plugins">回到插件</button>
    </div>
  </div>
  <div class="plug-tabs">
    <button class="set-tab\${spec ? " is-on" : ""}" data-act="plugin-docs-tab" data-tab="spec" aria-selected="\${spec}">规范</button>
    <button class="set-tab\${spec ? "" : " is-on"}" data-act="plugin-docs-tab" data-tab="ext" aria-selected="\${!spec}">扩展点</button>
  </div>
  <article class="doc md">\${renderMarkdown(spec ? specRaw : extensionsRaw)}</article>\`;
}
`;
  views = views.replace("export function pluginBody(s: Store): string {", `${docs}\nexport function pluginBody(s: Store): string {`);
  console.log("views.ts: pluginDocsPanel");
}

fs.writeFileSync("src/views.ts", views, "utf8");

/* ================= core.ts ================= */
let core = fs.readFileSync("src/core.ts", "utf8");
if (!core.includes("pluginScaffold")) {
  core = core.replace(
    "  pluginRemove(id: string): Promise<void>;",
    "  pluginRemove(id: string): Promise<void>;\n  /** 在插件目录里生成一套最小骨架，返回生成到的文件夹 */\n  pluginScaffold(id: string, name?: string): Promise<string>;",
  );
  core = core.replace(
    "  async pluginRemove(id: string): Promise<void> {\n    this.pluginViews = this.pluginViews.filter((p) => p.id !== id);\n  }",
    `  async pluginScaffold(id: string): Promise<string> {
    // 预览里只是把卡片加进演示场景，让人看到「生成之后会多一个插件」
    this.pluginViews = [
      ...this.pluginViews,
      {
        id,
        name: id,
        version: "0.1.0",
        entry: "index.js",
        enabled: true,
        disabledReason: "",
        hooks: ["app.startup"],
        mounts: ["home.afterCards"],
        services: [],
      },
    ];
    return \`plugins/\${id}\`;
  }

  async pluginRemove(id: string): Promise<void> {
    this.pluginViews = this.pluginViews.filter((p) => p.id !== id);
  }`,
  );
  console.log("core.ts: pluginScaffold 接口 + Mock");
}
if (!core.includes('invoke("lumen_plugin_scaffold"')) {
  const anchor = '  pluginRemove(id: string): Promise<void> {\n    return this.invoke("lumen_plugin_remove", { id });\n  }';
  if (core.includes(anchor)) {
    core = core.replace(
      anchor,
      `${anchor}\n\n  pluginScaffold(id: string, name?: string): Promise<string> {\n    return this.invoke("lumen_plugin_scaffold", { id, name: name ?? null });\n  }`,
    );
    console.log("core.ts: TauriCore.pluginScaffold");
  } else {
    console.log("MISS core.ts tauri anchor");
  }
}
fs.writeFileSync("src/core.ts", core, "utf8");
