const fs = require("fs");

// 1) LaunchPatch 插到了 #[tauri::command] 与 fn 之间，挪到属性前面。
{
  const path = "src-tauri/src/lib.rs";
  let text = fs.readFileSync(path, "utf8");
  const startMarker = "\n/// 插件钩子 kernel.launchArgs";
  const start = text.indexOf(startMarker);
  if (start < 0) throw new Error("struct not found");
  const fnAt = text.indexOf("async fn lumen_launch(", start);
  const structEnd = text.lastIndexOf("}\n", fnAt);
  let struct = text.slice(start, structEnd + 2);
  let rest = text.slice(structEnd + 2);
  // 把 #[tauri::command] 从 struct 之后提到 struct 之前
  const attr = "#[tauri::command]\n";
  const attrAt = rest.indexOf(attr);
  if (attrAt < 0) throw new Error("attr not found");
  rest = rest.slice(0, attrAt) + rest.slice(attrAt + attr.length);
  text = text.slice(0, start) + attr + struct + rest;
  fs.writeFileSync(path, text);
  console.log("lib.rs struct order fixed");
}

// 2) shell::reveal 的真实名字
{
  const shell = fs.readFileSync("src-tauri/src/shell.rs", "utf8");
  const names = [...shell.matchAll(/pub fn (\w+)\s*\(/g)].map((m) => m[1]);
  console.log("shell fns:", names.join(","));
}

// 3) toml 依赖塞进 [dependencies]
{
  const path = "src-tauri/Cargo.toml";
  let text = fs.readFileSync(path, "utf8");
  text = text.replace(/\n*toml = "0\.8"\s*$/, "");
  if (!/^toml = /m.test(text)) {
    text = text.replace('serde_json = "1"', 'serde_json = "1"\ntoml = "0.8"');
  }
  fs.writeFileSync(path, text);
  console.log("cargo has toml:", /^toml = /m.test(text));
}

// 4) MarketItem 要能反序列化；5) 去掉未用 import / 变量
{
  const path = "src-tauri/src/plugin_market.rs";
  let text = fs.readFileSync(path, "utf8");
  text = text.replace("#[derive(Debug, Clone, Serialize)]\n#[serde(rename_all = \"camelCase\")]\npub struct MarketItem", "#[derive(Debug, Clone, Serialize, Deserialize)]\n#[serde(rename_all = \"camelCase\")]\npub struct MarketItem");
  text = text.replace("for (index, prefix) in MIRRORS.iter().enumerate()", "for prefix in MIRRORS.iter()");
  fs.writeFileSync(path, text);
  console.log("market derive:", text.includes("pub struct MarketItem") && text.includes("Serialize, Deserialize)]\n#[serde(rename_all = \"camelCase\")]\npub struct MarketItem"));
}

// 6) plugin/mod.rs 去未用 import
{
  const path = "src-tauri/src/plugin/mod.rs";
  let text = fs.readFileSync(path, "utf8");
  text = text.replace("use tauri::{AppHandle, Manager, State};", "use tauri::{AppHandle, State};");
  fs.writeFileSync(path, text);
}
