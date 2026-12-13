const fs = require("fs");

/* main.ts：Scene 不再有 heal，改成看 restartRecommended；PluginView.mounts → ui */
let m = fs.readFileSync("src/main.ts", "utf8");
const beforeM = m;

m = m.replace(
  /    if \(scene\.heal\.fused\) \{\n[\s\S]*?\n    \} else if \(scene\.restartRecommended\) \{/,
  "    if (scene.restartRecommended) {",
);
m = m.replace(/        mounts: p\.mounts,/, "        ui: p.ui,");
if (m === beforeM) throw new Error("main.ts 没有变化");
fs.writeFileSync("src/main.ts", m, "utf8");
console.log("main.ts ok");

/* views.ts：healNote → reportNote（场景自带 report 文案） */
let v = fs.readFileSync("src/views.ts", "utf8");
if (!v.includes("function reportNote(")) {
  const anchor = "function restartNote(";
  if (!v.includes(anchor)) throw new Error("找不到 restartNote");
  v = v.replace(
    anchor,
    `function reportNote(scene: Scene): string {
  return \`<div class="plug-note">
    <div class="plug-note-main">
      <b>这次扫描有几句话要说</b>
      <span>\${scene.report.map(esc).join("　·　")}</span>
    </div>
  </div>\`;
}

${anchor}`,
  );
  fs.writeFileSync("src/views.ts", v, "utf8");
  console.log("views.ts reportNote");
} else {
  console.log("reportNote 已存在");
}
