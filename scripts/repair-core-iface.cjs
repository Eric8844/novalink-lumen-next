const fs = require("fs");
const path = "src/core.ts";
let L = fs.readFileSync(path, "utf8").split(/\r?\n/);

const start = L.findIndex((l) => l.includes("/* ---- 插件 ---- */"));
const docLine = L.findIndex((l, i) => i > start && l.includes("市场列表：线上仓库里带我们标记的那些"));
const body = L.findIndex((l, i) => i > docLine && l.includes("const t = window.__TAURI__;"));

const insert = [
  "  /* ---- 插件 ---- */",
  "  /** 扫一遍插件目录：拿到每个插件的清单、启用状态、出没出过事 */",
  "  scan(): Promise<Scene>;",
  "  pluginSetEnabled(id: string, enabled: boolean): Promise<void>;",
  "  pluginRemove(id: string): Promise<void>;",
  "  pluginSource(id: string): Promise<string>;",
  "  pluginStyle(id: string): Promise<string | null>;",
  "  pluginHeal(id: string, kind: string, message: string, stack: string): Promise<PluginHealResult>;",
  "  pluginLog(limit?: number): Promise<PluginLogEntry[]>;",
  "  pluginClearLog(): Promise<void>;",
  "  pluginOpenFolder(id: string): Promise<void>;",
  "  appRestart(): Promise<void>;",
  "  pluginMarket(refresh?: boolean, query?: string): Promise<PluginMarketItem[]>;",
  "  pluginInstall(repo: string): Promise<PluginView>;",
  "  pluginImport(): Promise<PluginView | null>;",
  "}",
  "",
  "export function watchMsCode(cb: (code: string) => void): () => void {",
];

L = [...L.slice(0, start), ...insert, ...L.slice(body)];
fs.writeFileSync(path, L.join("\n"));
console.log("core.ts interface repaired");
