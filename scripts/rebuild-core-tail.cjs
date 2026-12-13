const fs = require("fs");
const path = "src/core.ts";
let L = fs.readFileSync(path, "utf8").split(/\r?\n/);

const at = L.findIndex((l) => l.startsWith("  pickPack(): Promise<string | null> {"));
if (at < 0) throw new Error("pickPack missing");
// 保留到 pickPack 的闭合 } 为止
const close = L.findIndex((l, i) => i > at && l === "  }");
const head = L.slice(0, close + 1);

const methods = `
  /* ---- 插件（新规范：plugin.toml + index.js） ---- */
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
  pluginOpenFolder(id: string): Promise<void> {
    return this.invoke("lumen_plugin_open_folder", { id });
  }
  appRestart(): Promise<void> {
    return this.invoke("lumen_app_restart");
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
}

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

/** 预览里谁在听任务变化（目前只有底栏）；真机上由 Tauri 事件推 */
const mockTaskListeners: ((tasks: Task[]) => void)[] = [];
`;

fs.writeFileSync(path, head.join("\n") + methods);
console.log("core.ts tail rebuilt");
