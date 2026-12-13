const fs = require("fs");

/* data.ts：日志时间用毫秒数（后端就是 now_ms），别再用 ISO 字符串 */
let data = fs.readFileSync("src/data.ts", "utf8");
const oldEntry = `export interface PluginLogEntry {
  at: string;`;
const newEntry = `export interface PluginLogEntry {
  at: number;`;
if (data.includes(oldEntry)) {
  data = data.replace(oldEntry, newEntry);
  fs.writeFileSync("src/data.ts", data, "utf8");
  console.log("data.ts: PluginLogEntry.at 改成毫秒");
} else {
  console.log("MISS data.ts log entry");
}

/* core.ts：MockCore 补两个 Map（预览里也能演示熔断） */
let core = fs.readFileSync("src/core.ts", "utf8");
const anchor = "  private pluginLogEntries: PluginLogEntry[] = [];";
const extra = `  private pluginLogEntries: PluginLogEntry[] = [];
  private pluginHealAt = new Map<string, number>();
  private pluginHealCount = new Map<string, number>();`;
if (core.includes(anchor) && !core.includes("pluginHealAt")) {
  core = core.replace(anchor, extra);
  fs.writeFileSync("src/core.ts", core, "utf8");
  console.log("core.ts: MockCore 熔断状态就位");
} else {
  console.log(core.includes("pluginHealAt") ? "core.ts already patched" : "MISS core.ts anchor");
}
