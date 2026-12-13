const fs = require("fs");
const path = "src-tauri/src/modrinth.rs";
let m = fs.readFileSync(path, "utf8");

// 1) 推荐名单与判定函数
if (!m.includes("fn is_recommended")) {
  const block = [
    "/// 推荐名单：装完基本不会卸的那几个，按 slug 认，换镜像也不影响。",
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
    "",
  ].join("\n");
  m = m.replace("impl From<RawHit> for SearchItem {", block + "impl From<RawHit> for SearchItem {");
}

// 2) 计算放在构造之前（slug 会被移动进结构体）
if (!m.includes("let recommended = is_recommended(&hit.slug);")) {
  m = m.replace(
    '        let id = format!("mr:{}", hit.project_id);',
    '        let id = format!("mr:{}", hit.project_id);\n        let recommended = is_recommended(&hit.slug);',
  );
}

// 3) 结构体里用变量（Modrinth 那条）
m = m.replace("            recommended: is_recommended(&slug),", "            recommended,");

// 4) CurseForge 那条也补上
if (!m.includes("recommended,\n        }\n    }\n}")) {
  m = m.replace(
    '            sources: vec!["curseforge".to_string()],\n            curseforge_id: Some(number),',
    '            sources: vec!["curseforge".to_string()],\n            curseforge_id: Some(number),\n            recommended: is_recommended(&slug),',
  );
  m = m.replace(
    '            sources: vec!["curseforge".to_string()],\n            curseforge_id: Some(raw.id),',
    '            sources: vec!["curseforge".to_string()],\n            curseforge_id: Some(raw.id),\n            recommended: is_recommended(&slug),',
  );
}

fs.writeFileSync(path, m, "utf8");
console.log("modrinth.rs 补全");
