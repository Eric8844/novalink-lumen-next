const fs = require("fs");

function removeMethod(text, names, indent) {
  let out = text;
  for (const name of names) {
    const re = new RegExp(`\\n${indent}(async )?${name}\\(`);
    const m = out.match(re);
    if (!m) continue;
    const start = m.index;
    const closeRe = new RegExp(`\\n${indent}\\}`, "g");
    closeRe.lastIndex = start;
    const close = closeRe.exec(out);
    if (!close) continue;
    out = out.slice(0, start) + out.slice(close.index + close[0].length);
  }
  return out;
}

const OLD = [
  "pluginMarket",
  "pluginInstall",
  "pluginImport",
  "pluginState",
  "pluginSetEnabled",
  "pluginRemove",
  "pluginOpenFolder",
  "pluginLaunch",
  "pluginBootGuard",
  "pluginAsset",
  "pluginStyle",
];

/* ---------- core.ts ---------- */
{
  const path = "src/core.ts";
  let text = fs.readFileSync(path, "utf8");

  text = text.replace(
    "  PluginInfo,\n  PluginMarketItem,\n  PluginState,",
    "  PluginHealResult,\n  PluginLogEntry,\n  PluginMarketItem,\n  PluginView,\n  Scene,",
  );

  // 演示插件原来靠 DEMO_PLUGINS；换成新规范的视图数据
  text = text.replace(
    "  private plugins: PluginInfo[] = DEMO_PLUGINS.map((p) => ({ ...p }));",
    `  private pluginViews: PluginView[] = [
    {
      id: "demo.normal",
      name: "示例插件",
      version: "1.0.0",
      entry: "index.js",
      enabled: true,
      disabledReason: "",
      hooks: ["app.startup", "kernel.launchArgs"],
      mounts: ["home.afterCards"],
      services: [],
    },
  ];

  private pluginLogEntries: PluginLogEntry[] = [];`,
  );

  text = removeMethod(text, OLD, "  ");

  const mockImpl = `
  async scan(): Promise<Scene> {
    return {
      plugins: this.pluginViews.map((p) => ({ ...p })),
      restartRecommended: false,
      heal: { fused: false, plugins: [] },
    };
  }

  async pluginSetEnabled(id: string, enabled: boolean): Promise<void> {
    const target = this.pluginViews.find((p) => p.id === id);
    if (target) {
      target.enabled = enabled;
      if (enabled) target.disabledReason = "";
    }
  }

  async pluginRemove(id: string): Promise<void> {
    this.pluginViews = this.pluginViews.filter((p) => p.id !== id);
  }

  async pluginSource(id: string): Promise<string> {
    return DEMO_PLUGIN_SOURCE[id] ?? "";
  }

  async pluginStyle(): Promise<string | null> {
    return null;
  }

  async pluginHeal(id: string, kind: string, message: string, stack: string): Promise<PluginHealResult> {
    const target = this.pluginViews.find((p) => p.id === id);
    if (target) {
      target.enabled = false;
      target.disabledReason = message;
    }
    this.pluginLogEntries.unshift({ at: new Date().toISOString(), plugin: id, kind, message, stack, fused: false });
    return { ok: true, disabled: true, fused: false, restartRecommended: false, message };
  }

  async pluginLog(limit = 40): Promise<PluginLogEntry[]> {
    return this.pluginLogEntries.slice(0, limit);
  }

  async pluginClearLog(): Promise<void> {
    this.pluginLogEntries = [];
  }

  async pluginMarket(): Promise<PluginMarketItem[]> {
    return [];
  }

  async pluginInstall(): Promise<PluginView> {
    throw new Error("预览里没有插件市场");
  }

  async pluginImport(): Promise<PluginView | null> {
    return null;
  }

  async appRestart(): Promise<void> {
    window.location.reload();
  }
`;

  const tauriImpl = `
  scan(): Promise<Scene> {
    return this.invoke("lumen_plugins_scan");
  }

  pluginSetEnabled(id: string, enabled: boolean): Promise<void> {
    return this.invoke("lumen_plugin_set_enabled", { id, enabled });
  }

  pluginRemove(id: string): Promise<void> {
    return this.invoke("lumen_plugin_remove", { id });
  }

  pluginSource(id: string): Promise<string> {
    return this.invoke("lumen_plugin_source", { id });
  }

  pluginStyle(id: string): Promise<string | null> {
    return this.invoke("lumen_plugin_style", { id });
  }

  pluginHeal(id: string, kind: string, message: string, stack: string): Promise<PluginHealResult> {
    return this.invoke("lumen_plugin_heal", { id, kind, message, stack });
  }

  pluginLog(limit = 40): Promise<PluginLogEntry[]> {
    return this.invoke("lumen_plugin_log", { limit });
  }

  pluginClearLog(): Promise<void> {
    return this.invoke("lumen_plugin_clear_log");
  }

  pluginMarket(refresh = false, query = ""): Promise<PluginMarketItem[]> {
    return this.invoke("lumen_plugin_market", { refresh, query });
  }

  pluginInstall(repo: string): Promise<PluginView> {
    return this.invoke("lumen_plugin_install", { repo });
  }

  pluginImport(): Promise<PluginView | null> {
    return this.invoke("lumen_plugin_import");
  }

  pluginOpenFolder(id: string): Promise<void> {
    return this.invoke("lumen_plugin_open_folder", { id });
  }

  appRestart(): Promise<void> {
    return this.invoke("lumen_app_restart");
  }
`;

  function insertBeforeClassEnd(src, className, block) {
    const start = src.indexOf(`class ${className}`);
    if (start < 0) throw new Error(`${className} missing`);
    const next = src.indexOf("\nclass ", start + 5);
    const limit = next < 0 ? src.length : next;
    const cut = src.lastIndexOf("\n}", limit);
    return src.slice(0, cut) + "\n" + block.trimEnd() + src.slice(cut);
  }

  text = insertBeforeClassEnd(text, "MockCore", mockImpl);
  text = insertBeforeClassEnd(text, "TauriCore", tauriImpl);

  text += `
/** 预览用的插件源码：真的会被 import 执行，钩子与挂载都能看见效果 */
const DEMO_PLUGIN_SOURCE: Record<string, string> = {
  "demo.normal": [
    "export async function init(host) {",
    "  host.log('示例插件起来了');",
    "  return {",
    "    hooks: {",
    "      'app.startup': async (payload, next) => { host.log('启动完成，版本数 ' + (payload.versions || 0)); return next(); },",
    "    },",
    "    ui: {",
    "      mount: (root) => {",
    "        root.innerHTML = '<div style=\\"padding:14px 16px;border:1px solid var(--line);border-radius:12px;background:var(--surface-2);font-size:13px\\">示例插件接管了这块地方：钩子在跑，界面也是它画的。</div>';",
    "        return () => { root.innerHTML = ''; };",
    "      },",
    "    },",
    "  };",
    "}",
  ].join("\\n"),
};
`;

  fs.writeFileSync(path, text);
  console.log("core.ts done");
}
