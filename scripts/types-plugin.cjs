const fs = require("fs");

/* 1) data.ts：把旧插件类型整段换成新规范的 */
{
  const path = "src/data.ts";
  let text = fs.readFileSync(path, "utf8");
  const at = text.indexOf("export interface PluginMarketItem {");
  if (at < 0) throw new Error("data marker");
  const types = `export interface PluginView {
  id: string;
  name: string;
  version: string;
  entry: string;
  enabled: boolean;
  disabledReason: string;
  hooks: string[];
  mounts: string[];
  services: string[];
}

export interface PluginHealResult {
  ok: boolean;
  disabled: boolean;
  fused: boolean;
  restartRecommended: boolean;
  message: string;
}

/** 扫描到的插件场景 */
export interface Scene {
  plugins: PluginView[];
  restartRecommended: boolean;
  heal: { fused: boolean; plugins: string[] };
}

export interface PluginLogEntry {
  at: string;
  plugin: string;
  kind: string;
  message: string;
  stack: string;
  fused: boolean;
}

export interface PluginMarketItem {
  id: string;
  name: string;
  version: string;
  description: string;
  repo: string;
  stars: number;
  installed: boolean;
  source: string;
  icon: string | null;
}
`;
  fs.writeFileSync(path, text.slice(0, at) + types);
  console.log("data.ts types rewritten");
}

/* 2) core.ts：接口 / Mock / Tauri 三处换成新命令 */
{
  const path = "src/core.ts";
  let text = fs.readFileSync(path, "utf8");

  const newIfaces = `  scan(): Promise<Scene>;
  pluginSetEnabled(id: string, enabled: boolean): Promise<void>;
  pluginRemove(id: string): Promise<void>;
  pluginSource(id: string): Promise<string>;
  pluginStyle(id: string): Promise<string | null>;
  pluginHeal(id: string, kind: string, message: string, stack: string): Promise<PluginHealResult>;
  pluginLog(limit?: number): Promise<PluginLogEntry[]>;
  pluginClearLog(): Promise<void>;
  pluginOpenFolder(id: string): Promise<void>;
  appRestart(): Promise<void>;
  pluginMarket(refresh?: boolean, query?: string): Promise<PluginMarketItem[]>;
  pluginInstall(repo: string): Promise<PluginView>;
  pluginImport(): Promise<PluginView | null>;`;

  const start = text.indexOf("  pluginMarket(refresh?: boolean, query?: string): Promise<PluginMarketItem[]>;");
  if (start < 0) throw new Error("iface marker");
  const endMarker = "\n\n  /** 内核插件";
  let end = text.indexOf(endMarker, start);
  if (end < 0) {
    // 接口里没有内核注释就直接找到下一个方法块结束（右花括号前的空行）
    end = text.indexOf("\n}", start);
  }
  text = text.slice(0, start) + newIfaces + text.slice(end);

  fs.writeFileSync(path, text);
  console.log("core.ts interface rewritten");
}
