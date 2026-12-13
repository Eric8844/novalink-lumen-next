const fs = require("fs");

/* 1) core.ts：熔断状态字段插到 MockCore 的 pluginLogEntries 旁边 */
let core = fs.readFileSync("src/core.ts", "utf8");
const anchor = "  private pluginLogEntries: PluginLogEntry[] = [];";
const extra = `  private pluginLogEntries: PluginLogEntry[] = [];
  private pluginHealAt = new Map<string, number>();
  private pluginHealCount = new Map<string, number>();`;
if (!core.includes("private pluginHealAt")) {
  if (core.includes(anchor)) {
    core = core.replace(anchor, extra);
    fs.writeFileSync("src/core.ts", core, "utf8");
    console.log("core.ts: 熔断字段已插入");
  } else {
    console.log("MISS core.ts anchor");
  }
} else {
  console.log("core.ts already has fields");
}

/* 2) views.ts：日志时间从毫秒数格式化成“今天 12:34:56” */
let views = fs.readFileSync("src/views.ts", "utf8");
const oldTime = "        <time>${esc(row.at)}</time>";
const newTime = "        <time>${logTime(row.at)}</time>";
if (views.includes(oldTime)) {
  views = views.replace(oldTime, newTime);
  console.log("views.ts: 日志时间改用 logTime");
} else {
  console.log("MISS views.ts time cell");
}

const helperAnchor = "export function pluginsPanel(";
const helper = `function logTime(at: number): string {
  if (!at) return "";
  const date = new Date(at);
  const clock = date.toLocaleTimeString("zh-CN", { hour12: false });
  return \`\${String(date.getMonth() + 1).padStart(2, "0")}-\${String(date.getDate()).padStart(2, "0")} \${clock}\`;
}

export function pluginsPanel(`;
if (views.includes(helperAnchor) && !views.includes("function logTime(")) {
  views = views.replace(helperAnchor, helper);
  console.log("views.ts: logTime 助手就位");
} else {
  console.log(views.includes("function logTime(") ? "views.ts already has logTime" : "MISS views.ts export anchor");
}
fs.writeFileSync("src/views.ts", views, "utf8");
