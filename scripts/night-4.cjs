const fs = require("fs");

let mod_ = fs.readFileSync("src-tauri/src/plugin/mod.rs", "utf8");
const cmds = fs.readFileSync("scripts/plugin_docs_cmds.rs.txt", "utf8");

if (!mod_.includes("lumen_example_plugin")) {
  const marker = "\n#[cfg(test)]\nmod tests {";
  if (!mod_.includes(marker)) throw new Error("找不到 tests 模块");
  mod_ = mod_.replace(marker, "\n" + cmds + marker);
  fs.writeFileSync("src-tauri/src/plugin/mod.rs", mod_, "utf8");
  console.log("plugin/mod.rs: 示例插件与文档导出命令");
}

let lib = fs.readFileSync("src-tauri/src/lib.rs", "utf8");
if (!lib.includes("plugin::lumen_export_docs")) {
  const anchor = "            plugin::lumen_plugin_scaffold,";
  if (!lib.includes(anchor)) throw new Error("找不到 scaffold 注册");
  lib = lib.replace(
    anchor,
    anchor +
      "\n            plugin::lumen_example_plugin,\n            plugin::lumen_example_install,\n            plugin::lumen_export_docs,",
  );
  fs.writeFileSync("src-tauri/src/lib.rs", lib, "utf8");
  console.log("lib.rs: 注册 3 条文档命令");
}
