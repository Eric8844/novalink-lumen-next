const fs = require("fs");
const read = (p) => fs.readFileSync(p, "utf8");
const write = (p, s) => fs.writeFileSync(p, s, "utf8");

let v = read("src/views.ts");

/* ---- 1) 插件页第四个分栏：开发文档（并入插件页，不再单独一页） ---- */
v = v.replace(
  '  pluginsTab: "market" | "manage" | "log";',
  '  pluginsTab: "market" | "manage" | "log" | "docs";',
);

v = v.replace(
  `  const hint =
    tab === "manage"
      ? "装上的插件、停用与删除都在这里；出问题会自动退场并记一笔日志。"
      : tab === "log"
        ? "插件出错、被自动停用、又或者被你重新启用，都会在这里留一笔；最新的排在最上面。"
        : "商店里看中的，点一下就能装进来；装完去「插件管理」里开关。";`,
  `  const hint =
    tab === "manage"
      ? "装上的插件、停用与删除都在这里；出问题会自动退场并记一笔日志。"
      : tab === "log"
        ? "插件出错、被自动停用、又或者被你重新启用，都会在这里留一笔；最新的排在最上面。"
        : tab === "docs"
          ? "想自己写一个插件的话，从这里看规范、抄示例、导出整套文档。"
          : "商店里看中的，点一下就能装进来；装完去「插件管理」里开关。";`,
);

/* 工具按钮：开发文档变成分栏，不再跳页 */
v = v.replace(
  `         <button class="btn" data-act="plugin-docs">开发文档</button>\`
      : tab === "manage"
        ? \`<button class="btn" data-act="plugin-import">装本地插件</button>
           <button class="btn" data-act="plugin-docs">开发文档</button>
           <button class="btn" data-act="plugin-scan">重新扫描</button>\`
        : \`<button class="btn" data-act="plugin-log-refresh">刷新</button>
           <button class="btn" data-act="plugin-log-clear" \${s.pluginLog.length ? "" : "disabled"}>清空</button>\`;`,
  `\`
      : tab === "manage"
        ? \`<button class="btn" data-act="plugin-import">装本地插件</button>
           <button class="btn" data-act="plugin-scan">重新扫描</button>\`
        : tab === "log"
          ? \`<button class="btn" data-act="plugin-log-refresh">刷新</button>
             <button class="btn" data-act="plugin-log-clear" \${s.pluginLog.length ? "" : "disabled"}>清空</button>\`
          : \`<button class="btn" data-act="docs-example">生成示例插件</button>
             <button class="btn" data-act="docs-export">导出文档</button>\`;`,
);

v = v.replace(
  `  const body = tab === "manage" ? pluginBody(s) : tab === "log" ? pluginLogBody(s) : pluginMarketBody(s);`,
  `  const body =
    tab === "manage"
      ? pluginBody(s)
      : tab === "log"
        ? pluginLogBody(s)
        : tab === "docs"
          ? pluginDocsBody(s)
          : pluginMarketBody(s);`,
);

v = v.replace(
  `    <button class="set-tab\${tab === "log" ? " is-on" : ""}" data-act="plugin-tab" data-tab="log" aria-selected="\${tab === "log"}">日志\${s.pluginLog.length ? \` · \${s.pluginLog.length}\` : ""}</button>
  </div>`,
  `    <button class="set-tab\${tab === "log" ? " is-on" : ""}" data-act="plugin-tab" data-tab="log" aria-selected="\${tab === "log"}">日志\${s.pluginLog.length ? \` · \${s.pluginLog.length}\` : ""}</button>
    <button class="set-tab\${tab === "docs" ? " is-on" : ""}" data-act="plugin-tab" data-tab="docs" aria-selected="\${tab === "docs"}">开发文档</button>
  </div>`,
);

/* ---- 2) 开发文档正文（内容沿用原来的两份 Markdown） ---- */
if (!v.includes("function pluginDocsBody")) {
  v = v.replace(
    "function pluginDocView(s: Store): string {",
    `/** 插件页里的「开发文档」分栏：规范 / 扩展点两页 + 生成示例与导出按钮在页头 */
function pluginDocsBody(s: Store): string {
  const spec = s.docsTab !== "ext";
  return \`<div class="plug-tabs is-sub">
    <button class="set-tab\${spec ? " is-on" : ""}" data-act="plugin-docs-tab" data-tab="spec" aria-selected="\${spec}">规范</button>
    <button class="set-tab\${spec ? "" : " is-on"}" data-act="plugin-docs-tab" data-tab="ext" aria-selected="\${!spec}">扩展点</button>
  </div>
  <article class="doc md">\${renderMarkdown(spec ? specRaw : extensionsRaw)}</article>\`;
}

function pluginDocView(s: Store): string {`,
  );
  console.log("views: pluginDocsBody");
}

/* ---- 3) 说明页加「在启动器里打开 / 更新」 ---- */
v = v.replace(
  `function pluginDocView(s: Store): string {
  const doc = s.pluginDoc;
  if (!doc) return "";
  return \`<div class="plug-doc">`,
  `function versionParts(v: string): number[] {
  return v.replace(/^v/i, "").split(/[.\\-+]/).map((n) => Number.parseInt(n, 10) || 0);
}

function isNewer(next: string, now: string): boolean {
  const a = versionParts(next);
  const b = versionParts(now);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

function pluginDocView(s: Store): string {
  const doc = s.pluginDoc;
  if (!doc) return "";
  const item = s.pluginMarket?.find((i) => i.repo === doc.repo) ?? null;
  const mine = s.plugins?.plugins.find((p) => p.repo === doc.repo) ?? null;
  const busy = s.pluginBusy === doc.repo;
  const action = (() => {
    if (!item) return "";
    if (busy) return \`<button class="btn sm" disabled>正在装…</button>\`;
    if (!mine) return \`<button class="btn sm primary" data-act="plugin-install" data-repo="\${esc(doc.repo)}">在启动器里打开</button>\`;
    if (isNewer(item.version, mine.version))
      return \`<button class="btn sm primary" data-act="plugin-install" data-repo="\${esc(doc.repo)}">更新到 v\${esc(item.version)}</button>\`;
    return \`<span class="plug-doc-ok">已经是最新（v\${esc(mine.version)}）</span>\`;
  })();
  return \`<div class="plug-doc">`,
);
v = v.replace(
  `      <button class="btn sm" data-act="plugin-doc-refresh" data-repo="\${esc(doc.repo)}">重新取一次</button>
    </div>`,
  `      <button class="btn sm" data-act="plugin-doc-refresh" data-repo="\${esc(doc.repo)}">重新取一次</button>
      <span class="plug-doc-space"></span>
      \${action}
    </div>`,
);

write("src/views.ts", v);
