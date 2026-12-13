const fs = require("fs");

const rsFile = "src-tauri/src/plugin/mod.rs";
let rs = fs.readFileSync(rsFile, "utf8");

const anchor = `#[tauri::command]
pub fn lumen_plugin_open_folder`;

const command = [
  "/// 在插件目录里生成一套最小骨架；和 `cargo run --bin new-plugin` 用的是同一份模板。",
  "#[tauri::command]",
  "pub fn lumen_plugin_scaffold(",
  "    state: State<'_, Arc<Hub>>,",
  "    id: String,",
  "    name: Option<String>,",
  ") -> Result<String, String> {",
  "    if !valid_id(&id) {",
  "        return Err(\"插件编号只能用小写字母、数字、点和短横线\".to_string());",
  "    }",
  "    let root = plugins_root(&hub_data(&state));",
  "    let dir = root.join(&id);",
  "    if dir.exists() {",
  "        return Err(format!(\"已经有一个叫 {id} 的插件了\"));",
  "    }",
  "    let label = name.unwrap_or_else(|| id.clone());",
  "    let manifest = format!(",
  "        \"[plugin]\\nid = \\\"{id}\\\"\\nname = \\\"{label}\\\"\\nversion = \\\"0.1.0\\\"\\nentry = \\\"index.js\\\"\\n\\n[extensions]\\nhooks = [\\\"app.startup\\\"]\\nui = [\\\"home.afterCards\\\"]\\nservices = []\\n\"",
  "    );",
  "    let script = [",
  "        \"export function init(host) {\",",
  "        \"  host.log(\\\"init\\\", \\\"插件起来了：\\\" + host.id);\",",
  "        \"  return {\",",
  "        \"    hooks: {\",",
  "        \"      \\\"app.startup\\\": async (payload, next) => next(),\",",
  "        \"    },\",",
  "        \"    ui: {\",",
  "        \"      mount: () => {\",",
  "        \"        const slot = host.getMountPoint(\\\"home.afterCards\\\");\",",
  "        \"        if (!slot) return;\",",
  "        \"        const card = document.createElement(\\\"div\\\");\",",
  "        \"        card.className = \\\"set-card\\\";\",",
  "        \"        card.style.marginTop = \\\"14px\\\";\",",
  "        \"        card.textContent = \\\"你好，我是 \\\" + host.name;\",",
  "        \"        slot.appendChild(card);\",",
  "        \"      },\",",
  "        \"    },\",",
  "        \"  };\",",
  "        \"}\",",
  "        \"\",",
  "    ]",
  "    .join(\"\\n\");",
  "    let css = \"/* 这套样式只对这个插件生效 */\\n\";",
  "    fs::create_dir_all(&dir).map_err(|e| format!(\"建不了插件目录：{e}\"))?;",
  "    fs::write(dir.join(MANIFEST_FILE), manifest).map_err(|e| format!(\"写不了 plugin.toml：{e}\"))?;",
  "    fs::write(dir.join(\"index.js\"), script).map_err(|e| format!(\"写不了 index.js：{e}\"))?;",
  "    fs::write(dir.join(\"ui.css\"), css.as_bytes()).map_err(|e| format!(\"写不了 ui.css：{e}\"))?;",
  "    Ok(dir.to_string_lossy().to_string())",
  "}",
  "",
  "#[tauri::command]",
  "pub fn lumen_plugin_open_folder",
].join("\n");

if (rs.includes("pub fn lumen_plugin_scaffold")) {
  console.log("rust already has scaffold");
} else if (rs.includes(anchor)) {
  rs = rs.replace(anchor, command);
  fs.writeFileSync(rsFile, rs, "utf8");
  console.log("rust: scaffold command added");
} else {
  console.log("MISS rust anchor");
}

const libFile = "src-tauri/src/lib.rs";
let lib = fs.readFileSync(libFile, "utf8");
const reg = "plugin::lumen_plugin_open_folder,";
if (lib.includes(reg) && !lib.includes("plugin::lumen_plugin_scaffold,")) {
  lib = lib.replace(reg, `${reg}\n            plugin::lumen_plugin_scaffold,`);
  fs.writeFileSync(libFile, lib, "utf8");
  console.log("lib.rs: scaffold registered");
} else {
  console.log(lib.includes("lumen_plugin_scaffold") ? "lib already registered" : "MISS lib anchor");
}
