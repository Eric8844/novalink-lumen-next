const fs = require("fs");
let v = fs.readFileSync("src/views.ts", "utf8");
if (!v.includes("recentTasks: Task[];")) {
  v = v.replace("  tasks: Task[];", "  tasks: Task[];\n  /** 刚跑完的几条，进度页留一会儿给人看 */\n  recentTasks: Task[];");
}
fs.writeFileSync("src/views.ts", v, "utf8");
console.log("views: Store.recentTasks");
