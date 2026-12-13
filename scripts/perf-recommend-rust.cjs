const fs = require("fs");
const path = "src-tauri/src/modrinth.rs";
let m = fs.readFileSync(path, "utf8");

/* 1) 结构体加字段（两个结构体都有搜到的位置，只改前面那个 SearchItem） */
if (!m.includes("pub recommended: bool")) {
  m = m.replace(
    "    /// 合并项目在 CurseForge 那边的数字编号，查那一侧的版本时要用\n    pub curseforge_id: Option<u64>,\n}",
    [
      "    /// 合并项目在 CurseForge 那边的数字编号，查那一侧的版本时要用",
      "    pub curseforge_id: Option<u64>,",
      "    /// 推荐条目：界面上永远排在最前面",
      "    pub recommended: bool,",
      "}",
    ].join("\n"),
  );
}

/* 2) 推荐名单：只认 slug，改名、换镜像都不影响 */
if (!m.includes("fn is_recommended")) {
  m = m.replace(
    "impl SearchItem {",
    [
      "/// 推荐名单。不按下载量算——下载量大的不一定是好用的；",
      "/// 这里挑的是「大多数人装完就不想卸」的那几个，按 slug 认。",
      "const RECOMMENDED: &[&str] = &[",
      '    "sodium",',
      '    "iris",',
      '    "fabric-api",',
      '    "lithium",',
      '    "immediatelyfast",',
      '    "ferrite-core",',
      '    "modmenu",',
      '    "jei",',
      '    "xaeros-minimap",',
      '    "appleskin",',
      '    "continuity",',
      '    "krypton",',
      '    "c2me-fabric",',
      '    "complementary-reimagined",',
      '    "bsl-shaders",',
      '    "fresh-animations",',
      "];",
      "",
      "fn is_recommended(slug: &str) -> bool {",
      "    RECOMMENDED.contains(&slug.to_ascii_lowercase().as_str())",
      "}",
      "",
      "impl SearchItem {",
    ].join("\n"),
  );
}

/* 3) 填值：Modrinth 与 CurseForge 两条来源都要有 */
if (!m.includes("recommended: is_recommended(&slug)")) {
  m = m.replace(
    "            sources: vec![\"modrinth\".to_string()],\n            curseforge_id,",
    "            sources: vec![\"modrinth\".to_string()],\n            curseforge_id,\n            recommended: is_recommended(&slug),",
  );
}

fs.writeFileSync(path, m, "utf8");
console.log("modrinth.rs: recommended");
