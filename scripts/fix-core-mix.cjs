const fs = require("fs");
const path = "src/core.ts";
let L = fs.readFileSync(path, "utf8").split(/\r?\n/);

/* 1) 类型 import 补齐 */
L = L.map((l) =>
  l === "  PluginHealResult," || l === "  PluginLogEntry," || l === "  PluginView," || l === "  Scene,"
    ? l
    : l,
);
const importAt = L.findIndex((l) => l.trim() === "PluginMarketItem,");
if (importAt < 0) throw new Error("import anchor");
L.splice(
  importAt,
  0,
  "  PluginHealResult,",
  "  PluginLogEntry,",
  "  PluginView,",
  "  Scene,",
);

/* 2) 补 MsCodeEvent 类型 */
const bridgeAt = L.findIndex((l) => l.startsWith("interface TauriBridge"));
L.splice(bridgeAt, 0, "interface MsCodeEvent {", "  code: string | null;", "  error: string | null;", "}", "");

/* 3) 删 MockCore 里残留的旧插件方法（从 pluginMarket 到新 scan 之前） */
const startOld = L.findIndex((l) => l.trim().startsWith("async pluginMarket(_refresh"));
const startNew = L.findIndex((l, i) => i > startOld && l.trim() === "async scan(): Promise<Scene> {");
if (startOld < 0 || startNew < 0) throw new Error("old mock block");
L.splice(startOld, startNew - startOld);

/* 4) MockCore 补 pluginOpenFolder */
const mockScan = L.findIndex((l) => l.trim() === "async scan(): Promise<Scene> {");
L.splice(mockScan, 0, "  async pluginOpenFolder(_id: string): Promise<void> {", "    /* 预览里没有真的文件夹 */", "  }", "");

fs.writeFileSync(path, L.join("\n"));
console.log("core.ts fixed");
