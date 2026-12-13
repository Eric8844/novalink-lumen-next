const fs = require("fs");
let res = fs.readFileSync("src/res.ts", "utf8");

const before =
  "function groupHtml(s: ResDetail, g: { key: string; label: string; rows: ResVersion[] }, single: boolean): string {\n  const open = single || s.openGroups.includes(g.key);";

const after =
  "function groupHtml(s: ResDetail, g: { key: string; label: string; rows: ResVersion[] }, single: boolean): string {\n  const open = single || s.openGroups.includes(g.key);\n  // 推荐那一行已经被钉到列表顶上，组里只数剩下的\n  const rest = g.rows.filter((v) => v.id !== s.recommendedId);";

if (!res.includes(before)) throw new Error("groupHtml 锚点没找到");
res = res.replace(before, after);

const countBefore = '        <span class="vgroup-n">${g.rows.length} 个版本</span>';
const countAfter = '        <span class="vgroup-n">${rest.length} 个版本</span>';
if (!res.includes(countBefore)) throw new Error("组头数量锚点没找到");
res = res.replace(countBefore, countAfter);

const bodyBefore =
  '  const body = open ? g.rows.filter((v) => v.id !== s.recommendedId).map((v) => vrow(v, s)).join("") : "";';
const bodyAfter = '  const body = open ? rest.map((v) => vrow(v, s)).join("") : "";';
if (!res.includes(bodyBefore)) throw new Error("组内容锚点没找到");
res = res.replace(bodyBefore, bodyAfter);

fs.writeFileSync("src/res.ts", res, "utf8");
console.log("groupHtml: 组头与组内容都按去掉推荐行后的数量");
