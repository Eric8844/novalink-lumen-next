const fs = require("fs");
const path = "src-tauri/src/lib.rs";
let text = fs.readFileSync(path, "utf8");

const anchor =
  "async fn lumen_launch(state: State<'_, Arc<Hub>>, id: String) -> Result<(), String> {";
if (!text.includes(anchor)) {
  throw new Error("anchor missing");
}

const struct = [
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
  "",
].join("\n");

const replaced =
  "async fn lumen_launch(state: State<'_, Arc<Hub>>, id: String, patch: Option<LaunchPatch>) -> Result<(), String> {";

text = text.replace(anchor, struct + replaced);
fs.writeFileSync(path, text);
console.log("ok");
