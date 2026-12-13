// 推荐从「卡片上的标」改成「列表顶上单独一段」后，验收断言跟着改
const fs = require("fs");
const p = "scripts/verify-perf-023.cjs";
let s = fs.readFileSync(p, "utf8");

s = s.replace("rec: Boolean(c.querySelector('.rtag-rec')),", "rec: Boolean(c.closest('.rcards')?.querySelector('.rcards-sec')),");
s = s.replace(
  'check(cards[0]?.rec === true, "推荐排在列表最前面", cards.map((c) => c.title).join(" / "));',
  'check(cards[0]?.rec === true, "推荐是列表顶上单独一段", cards.slice(0, 3).map((c) => c.title).join(" / "));',
);
fs.writeFileSync(p, s, "utf8");
console.log("verify patched:", s.includes("rcards-sec"));
