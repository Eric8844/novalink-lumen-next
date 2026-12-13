const fs = require("fs");

/* HealResult 的真实字段是 { action, fused, markerOk, count, message }，
   前端一直在读不存在的 restartRecommended，所以「出错 → 重启」这一步从来没真的发生过。 */

const dataFile = "src/data.ts";
let data = fs.readFileSync(dataFile, "utf8");
const oldType = /export interface PluginHealResult \{[\s\S]*?\n\}/;
const newType = `export interface PluginHealResult {
  action: "restart" | "fused" | "disabled";
  fused: boolean;
  markerOk: boolean;
  count: number;
  message: string;
}`;
if (oldType.test(data)) {
  data = data.replace(oldType, newType);
  fs.writeFileSync(dataFile, data, "utf8");
  console.log("data.ts: PluginHealResult 对齐后端");
} else {
  console.log("MISS data.ts PluginHealResult");
}

const mainFile = "src/main.ts";
let main = fs.readFileSync(mainFile, "utf8");
const oldHeal = `    if (result.restartRecommended) {
      toast(\`插件「\${id}」出错了，已经停用它，正在重启启动器…\`, "warn", 4000);
      await core.appRestart();
    } else if (result.fused) {
      toast(\`插件「\${id}」反复出错，已经熔断：这次只记日志。\`, "warn", 5200);
    }`;
const newHeal = `    if (result.action === "restart") {
      toast(\`插件「\${id}」出错了，已经停用它，正在重启启动器…\`, "warn", 4000);
      await core.appRestart();
    } else if (result.fused) {
      // 熔断：同一个插件刚出过错，这次只记日志，绝不重启，免得无限重启
      toast(\`插件「\${id}」反复出错，已经熔断：这次只记日志。\`, "warn", 5200);
    } else if (result.action === "disabled") {
      toast(\`插件「\${id}」出错了，已经停用；停用标记没写进去，下次启动可能还会加载。\`, "warn", 5200);
    }`;
if (main.includes(oldHeal)) {
  main = main.replace(oldHeal, newHeal);
  console.log("main.ts: heal 按 action 判断");
} else {
  console.log("MISS main.ts heal");
}
fs.writeFileSync(mainFile, main, "utf8");
