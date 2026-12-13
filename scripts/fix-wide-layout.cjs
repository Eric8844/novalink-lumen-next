const fs = require("fs");

const file = "src/styles.css";
let css = fs.readFileSync(file, "utf8");
const before = css;

// 宽屏：把内容列的上限放宽，窗口越大越多放一点
css = css.replace(
  /@media \(min-width:\s*1340px\) \{\s*\.panel > \* \{\s*max-width:\s*1180px;/,
  (m) => m.replace(/max-width:\s*1180px;/, "max-width: min(1520px, 92vw);"),
);

// 顺带把基础上限也放宽一档
css = css.replace(
  /max-width:\s*clamp\(660px,\s*78vw,\s*1240px\);/,
  "max-width: clamp(660px, 84vw, 1420px);",
);

fs.writeFileSync(file, css, "utf8");
console.log(
  "changed:",
  css !== before,
  "wide:",
  css.includes("min(1520px, 92vw)"),
  "base:",
  css.includes("clamp(660px, 84vw, 1420px)"),
);
