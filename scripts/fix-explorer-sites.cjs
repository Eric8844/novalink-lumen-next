const fs = require("fs");

const replaceOnce = (file, from, to) => {
  const s = fs.readFileSync(file, "utf8");
  if (!s.includes(from)) throw new Error("pattern missing in " + file);
  fs.writeFileSync(file, s.replace(from, to), "utf8");
};

// contents.rs：整段内联的 explorer 调用换成 shell 的公共实现
{
  const file = "src-tauri/src/contents.rs";
  const s = fs.readFileSync(file, "utf8");
  const start = s.indexOf("    // 目录名同样可能带空格");
  const endMarker = '        .map_err(|_| "资源管理器没能打开，稍等一下再试一次。".to_string())';
  const end = s.indexOf(endMarker);
  if (start < 0 || end < 0) throw new Error("contents block not found");
  const replaced =
    "    // 引号规则收在 shell::explorer_arg，见那里的注释。\n" +
    "    crate::shell::spawn_explorer(&crate::shell::explorer_arg(&dir))";
  fs.writeFileSync(file, s.slice(0, start) + replaced + s.slice(end + endMarker.length), "utf8");
  console.log("contents.rs -> shell helper");
}

// plugin/mod.rs：同上
{
  const file = "src-tauri/src/plugin/mod.rs";
  const s = fs.readFileSync(file, "utf8");
  const start = s.indexOf("    // 见 lumen_reveal");
  const endMarker = "    Ok(())\n}";
  const end = s.indexOf(endMarker, start);
  if (start < 0 || end < 0) throw new Error("plugin block not found");
  const replaced =
    "    // 引号规则收在 shell::explorer_arg，见那里的注释。\n" +
    "    let _ = crate::shell::spawn_explorer(&crate::shell::explorer_arg(&dir));\n";
  fs.writeFileSync(file, s.slice(0, start) + replaced + s.slice(end), "utf8");
  console.log("plugin/mod.rs -> shell helper");
}
