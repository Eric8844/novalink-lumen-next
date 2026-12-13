const fs = require("fs");

/* ---------- shell.rs：拆成 open_arg / select_arg ---------- */
{
  const file = "src-tauri/src/shell.rs";
  let s = fs.readFileSync(file, "utf8");

  const start = s.indexOf("/// explorer 的命令行参数");
  const endMarker = "/// 用资源管理器打开一个目录";
  const end = s.indexOf(endMarker);
  if (start < 0 || end < 0) throw new Error("helper block missing");

  const block = `/// 打开一个目录时给 explorer 的参数：带引号的路径。
///
/// 引号必须自己写进字符串。路径里常有空格（安装目录就叫 \`NovaLink Lumen Next\`），
/// 交给 \`Command\` 自动加引号时 explorer 只认到空格前那一截，找不到就回落到「文档」。
pub fn open_arg(path: &Path) -> String {
    format!("\\"{}\\"", path.to_string_lossy())
}

/// 在目录里选中一个文件时给 explorer 的参数：\`/select,"path"\`。
pub fn select_arg(path: &Path) -> String {
    format!("/select,\\"{}\\"", path.to_string_lossy())
}

`;
  s = s.slice(0, start) + block + s.slice(end);

  s = s.replace(
    "    spawn_explorer(&explorer_arg(dir))",
    "    spawn_explorer(&open_arg(dir))",
  );

  // 测试改成直接断言两个参数函数
  const tStart = s.indexOf("#[cfg(test)]");
  if (tStart > 0) s = s.slice(0, tStart);

  s += `#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folders_keep_their_spaces() {
        let dir = std::env::temp_dir().join("NovaLink Lumen Next").join("mods");
        let arg = open_arg(&dir);
        assert!(arg.starts_with('"') && arg.ends_with('"'), "目录参数必须自带引号：{arg}");
        assert!(arg.contains("NovaLink Lumen Next"), "空格不能被当成参数分隔：{arg}");
    }

    #[test]
    fn files_are_selected_with_a_quoted_path() {
        let file = std::env::temp_dir().join("a b").join("x.jar");
        let arg = select_arg(&file);
        assert!(
            arg.starts_with("/select,\\"") && arg.ends_with('"'),
            "选文件的参数要形如 /select,\\"path\\"：{arg}"
        );
    }
}
`;
  fs.writeFileSync(file, s, "utf8");
  console.log("shell.rs helper split");
}

/* ---------- 三个调用点改用新函数 ---------- */
{
  const file = "src-tauri/src/lib.rs";
  let s = fs.readFileSync(file, "utf8");
  s = s.replace(
    "    shell::spawn_explorer(&shell::explorer_arg(&target))",
    `    let arg = if target.is_dir() {
        shell::open_arg(&target)
    } else {
        shell::select_arg(&target)
    };
    shell::spawn_explorer(&arg)`,
  );
  fs.writeFileSync(file, s, "utf8");
  console.log("lib.rs -> open_arg/select_arg");
}

for (const file of ["src-tauri/src/contents.rs", "src-tauri/src/plugin/mod.rs"]) {
  let s = fs.readFileSync(file, "utf8");
  s = s.split("crate::shell::explorer_arg(&dir)").join("crate::shell::open_arg(&dir)");
  fs.writeFileSync(file, s, "utf8");
}
console.log("contents.rs / plugin/mod.rs -> open_arg");
