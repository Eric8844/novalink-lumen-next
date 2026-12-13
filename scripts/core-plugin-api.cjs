const fs = require("fs");
const path = "src/core.ts";
let text = fs.readFileSync(path, "utf8");

/* 1) 顶部 import 补类型 */
if (!text.includes("  PluginLogEntry,")) {
  text = text.replace(/import \{\n(\s*)PluginMarketItem,/, "import {\n$1PluginHealResult,\n$1PluginLogEntry,\n$1PluginMarketItem,\n$1PluginView,\n$1Scene,");
}

const mockImpl = `
  async scan(): Promise<Scene> {
    return {
      plugins: this.pluginViews.map((p) => ({ ...p })),
      restartRecommended: false,
      heal: { fused: false, plugins: [] },
    };
  }

  async pluginHeal(id: string, kind: string, message: string, stack: string): Promise<PluginHealResult> {
    const target = this.pluginViews.find((p) => p.id === id);
    if (target) {
      target.enabled = false;
      target.disabledReason = message;
    }
    this.pluginLogEntries.unshift({
      at: new Date().toISOString(),
      plugin: id,
      kind,
      message,
      stack,
      fused: false,
    });
    return { ok: true, disabled: true, fused: false, restartRecommended: false, message };
  }

  async pluginLog(limit = 40): Promise<PluginLogEntry[]> {
    return this.pluginLogEntries.slice(0, limit);
  }

  async pluginClearLog(): Promise<void> {
    this.pluginLogEntries = [];
  }

  async pluginSource(id: string): Promise<string> {
    return DEMO_PLUGIN_SOURCE[id] ?? "";
  }

  async appRestart(): Promise<void> {
    window.location.reload();
  }
`;

const tauriImpl = `
  scan(): Promise<Scene> {
    return this.invoke("lumen_plugins_scan");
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

  pluginSource(id: string): Promise<string> {
    return this.invoke("lumen_plugin_source", { id });
  }

  appRestart(): Promise<void> {
    return this.invoke("lumen_app_restart");
  }
`;

/* 2) 两个类各自的成员与演示数据 */
text = text.replace(
  "  private plugins: PluginInfo[] = [];",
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

/* 3) 把两个实现插到类尾 */
function insertBeforeLastBraceOfClass(src, className, block) {
  const start = src.indexOf(`export class ${className}`);
  if (start < 0) throw new Error(`${className} not found`);
  // 类尾：从 start 起找到「\n}\n」以上一个类或文件结尾
  const nextClass = src.indexOf("\nexport class ", start + 10);
  const limit = nextClass < 0 ? src.length : nextClass;
  const cut = src.lastIndexOf("\n}", limit);
  return src.slice(0, cut) + "\n" + block.trimEnd() + src.slice(cut);
}

text = insertBeforeLastBraceOfClass(text, "MockCore", mockImpl);
text = insertBeforeLastBraceOfClass(text, "TauriCore", tauriImpl);

/* 4) 演示插件源码：浏览器预览里也能真的跑一遍钩子与挂载 */
text += `
/** 预览用的插件源码：真的会被 import 执行，钩子与挂载都能看见效果 */
const DEMO_PLUGIN_SOURCE: Record<string, string> = {
  "demo.normal": [
    "export async function init(host) {",
    "  host.log('示例插件起来了');",
    "  return {",
    "    hooks: {",
    "      'app.startup': async (payload, next) => { host.log('启动完成，版本数 ' + (payload.versions || 0)); return next(); },",
    "      'kernel.launchArgs': async (payload, next) => { const patch = await next(); patch.jvm.push('-Ddemo.plugin=1'); return patch; },",
    "    },",
    "    ui: {",
    "      mount: (root) => {",
    "        root.innerHTML = '<div style=\"padding:14px 16px;border:1px solid var(--line);border-radius:12px;background:var(--surface-2);font-size:13px\">示例插件接管了这块地方：钩子在跑，界面也是它画的。</div>';",
    "        return () => { root.innerHTML = ''; };",
    "      },",
    "    },",
    "  };",
    "}",
  ].join("\\n"),
};
`;

fs.writeFileSync(path, text);
console.log("core.ts plugin API added");
