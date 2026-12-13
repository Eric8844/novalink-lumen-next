const fs = require("fs");
const path = "src-tauri/src/lib.rs";
let text = fs.readFileSync(path, "utf8");

const oldBlock = [
  "            plugin_market::lumen_plugin_market,",
  "            plugin_market::lumen_plugin_install,",
  "            plugin_market::lumen_plugin_import,",
  "            plugin_market::lumen_plugin_list,",
  "            plugin_market::lumen_plugin_set_enabled,",
  "            plugin_market::lumen_plugin_remove,",
  "            plugin_market::lumen_plugin_open_folder,",
  "            plugin_market::lumen_plugin_asset,",
  "            plugin_market::lumen_plugin_style,",
  "            plugin_market::lumen_plugin_boot_guard,",
  "            plugin_market::lumen_plugin_launch,",
  "            plugin_market::lumen_plugin_close,",
  "            lumen_kernel_plugins,",
  "            lumen_kernel_plugin_set_enabled,",
  "            lumen_kernel_plugin_dispatch,",
  "            lumen_kernel_plugin_log,",
].join("\n");

const newBlock = [
  "            plugin::lumen_plugins_scan,",
  "            plugin::lumen_plugin_set_enabled,",
  "            plugin::lumen_plugin_remove,",
  "            plugin::lumen_plugin_source,",
  "            plugin::lumen_plugin_style,",
  "            plugin::lumen_plugin_heal,",
  "            plugin::lumen_plugin_log,",
  "            plugin::lumen_plugin_clear_log,",
  "            plugin::lumen_plugin_open_folder,",
  "            plugin::lumen_app_restart,",
  "            plugin_market::lumen_plugin_market,",
  "            plugin_market::lumen_plugin_install,",
  "            plugin_market::lumen_plugin_import,",
].join("\n");

if (!text.includes(oldBlock)) throw new Error("handler block not found");
text = text.replace(oldBlock, newBlock);

const setupOld = "        let plugin_root = plugins::plugins_root(&hub.data_dir);";
const setupNew = "        let plugin_root = plugin::plugins_root(&hub.data_dir);";
if (!text.includes(setupOld)) throw new Error("setup line not found");
text = text.replace(setupOld, setupNew);

fs.writeFileSync(path, text);
console.log("lib.rs wired");
