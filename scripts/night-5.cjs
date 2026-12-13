const fs = require("fs");

const block = fs.readFileSync("scripts/plugin_docs_cmds.rs.txt", "utf8");
let mod_ = fs.readFileSync("src-tauri/src/plugin/mod.rs", "utf8");
const start = mod_.indexOf("const SPEC_DOC: &str = include_str!");
const end = mod_.indexOf("#[cfg(test)]\nmod tests {");
if (start < 0 || end < 0 || start > end) throw new Error("找不到命令块");
mod_ = mod_.slice(0, start) + block.trim() + "\n\n" + mod_.slice(end);
fs.writeFileSync("src-tauri/src/plugin/mod.rs", mod_, "utf8");
console.log("plugin/mod.rs: 命令块已替换");
