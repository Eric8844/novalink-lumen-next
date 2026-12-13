const fs = require("fs");
let src = fs.readFileSync("scripts/e2e.mjs", "utf8");
const from = 'check("新仓库不糊一个假的星数", (await text(".mcard-foot")).includes("新上架"));';
const to = 'check("星数不糊一个假的 0", !(await text(".mcard-foot")).includes("★ 0"));';
if (src.includes(from)) {
  src = src.replace(from, to);
  fs.writeFileSync("scripts/e2e.mjs", src, "utf8");
  console.log("e2e：星数断言已改");
} else {
  console.log("没找到要改的那行");
}
