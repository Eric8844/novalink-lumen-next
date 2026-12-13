const fs = require("fs");
const p = "src-tauri/src/modrinth.rs";
let m = fs.readFileSync(p, "utf8");

if (!m.includes("let recommended = is_recommended(&project.slug);")) {
  m = m.replace(
    "        let number = project.id;\n        Self {",
    "        let number = project.id;\n        let recommended = is_recommended(&project.slug);\n        Self {",
  );
}
m = m.replace(
  '            sources: vec!["curseforge".to_string()],\n            curseforge_id: Some(number),',
  '            sources: vec!["curseforge".to_string()],\n            curseforge_id: Some(number),\n            recommended,',
);
m = m.replace(
  '            sources: vec!["curseforge".to_string()],\n            curseforge_id: Some(raw.id),',
  '            sources: vec!["curseforge".to_string()],\n            curseforge_id: Some(raw.id),\n            recommended: is_recommended(&project.slug),',
);
fs.writeFileSync(p, m, "utf8");
console.log("cf 补全");
