/* 把 views.ts / main.ts 接回重写后的插件体系（一次性收尾用） */
const fs = require("fs");

function patch(file, edits) {
  let text = fs.readFileSync(file, "utf8");
  for (const [from, to, label] of edits) {
    if (!text.includes(from)) {
      console.error("MISS", file, label);
      continue;
    }
    text = text.replace(from, to);
    console.log("ok", file, label);
  }
  fs.writeFileSync(file, text, "utf8");
}

/* ---------- views.ts ---------- */
patch("src/views.ts", [
  [
    "  KernelPlugin,\n",
    "",
    "drop KernelPlugin import",
  ],
  [
    "  PluginInfo,\n  PluginMarketItem,\n  PluginState,\n",
    "  PluginLogEntry,\n  PluginView,\n  Scene,\n",
    "plugin types import",
  ],
  ["    ${pluginNavItems(s)}\n", "", "rail: no plugin pages"],
  ["  if (s.pluginPage) return pluginPagePanel(s);\n", "", "panel: no plugin page"],
  [
    '<div data-block="plugslots">${pluginSlots(s, "home")}</div>',
    '<div class="plug-mount" data-mount="home.afterCards"></div>',
    "home: mount anchor",
  ],
]);

/* ---------- main.ts ---------- */
patch("src/main.ts", [
  ["  void loadPlugins();\n  void checkPluginBoot();\n", "  void scanPlugins();\n", "boot: scan plugins"],
  ["  void loadKernelPlugins();\n", "", "boot: no kernel plugins"],
  [
    `  if (input.dataset.act === "plugin-search") {
    store.pluginQuery = input.value;
    // 只动那颗叉，不重画搜索框，光标与输入法才不会被顶掉
    const clear = input.parentElement?.querySelector<HTMLElement>(".plug-search-clear");
    if (clear) clear.hidden = !input.value;
    schedulePluginSearch();
    return;
  }
`,
    "",
    "input: no market search",
  ],
  [
    `  if (active instanceof HTMLInputElement && active.dataset.act === "plugin-search" && e.key === "Enter") {
    e.preventDefault();
    window.clearTimeout(pluginSearchTimer);
    void loadPluginMarket(false, store.pluginQuery);
    return;
  }
`,
    "",
    "keydown: no market search",
  ],
  [
    `    await core.accountUploadSkin(id);
    // 传完立刻按服务器给的结果重贴一次：微软存下来的可能被压过 / 换了模型
    const synced = await refreshSkin(id);`,
    `    await core.accountUploadSkin(id);
    // 传完立刻按服务器给的结果重贴一次：微软存下来的可能被压过 / 换了模型
    const synced = await refreshSkin(id);`,
    "noop",
  ],
]);

/* ---------- core.ts: friendly 支持兜底文案 ---------- */
patch("src/core.ts", [
  [
    `export function friendly(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  const text = raw.replace(/^Error:\\s*/i, "").trim();
  if (!text) return "刚才那一步没成功，再试一次看看。";`,
    `export function friendly(e: unknown, fallback?: string): string {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  const text = raw.replace(/^Error:\\s*/i, "").trim();
  if (!text) return fallback ?? "刚才那一步没成功，再试一次看看。";`,
    "friendly fallback",
  ],
]);
