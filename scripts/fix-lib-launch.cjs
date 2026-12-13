const fs = require("fs");
const file = "src-tauri/src/lib.rs";
let L = fs.readFileSync(file, "utf8").split(/\r?\n/);

const start = L.findIndex((l) => l.includes("/// 启动：先确定 Java"));
const fnAt = L.findIndex((l, i) => i > start && l.startsWith("async fn lumen_launch("));
if (start < 0 || fnAt < 0) {
  console.error("anchors not found", start, fnAt);
  process.exit(1);
}

const rebuilt = [
  "/// 插件钩子 kernel.launchArgs 算出来的启动补丁：多几个 JVM 参数、多几个游戏参数、多几个环境变量。",
  "#[derive(Debug, Default, serde::Deserialize)]",
  '#[serde(rename_all = "camelCase")]',
  "struct LaunchPatch {",
  "    #[serde(default)]",
  "    jvm: Vec<String>,",
  "    #[serde(default)]",
  "    game: Vec<String>,",
  "    #[serde(default)]",
  "    env: std::collections::BTreeMap<String, String>,",
  "}",
  "",
  "/// 启动：先确定 Java（没有就下一份），再拉起客户端，最后把进程句柄留在启动器里。",
  "#[tauri::command]",
];

L.splice(start, fnAt - start, ...rebuilt);
fs.writeFileSync(file, L.join("\n"), "utf8");
console.log("lib.rs rebuilt around lumen_launch");
