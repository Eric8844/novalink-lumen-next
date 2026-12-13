const fs = require("fs");
let L = fs.readFileSync("src/main.ts", "utf8").split(/\r?\n/);

// 1) 去掉重复的 pluginBody（保留第一个）
const seen = [];
for (let i = L.length - 1; i >= 0; i--) {
  if (L[i].trim() === "pluginBody,") seen.push(i);
}
if (seen.length > 1) {
  for (const at of seen.slice(0, -1)) L.splice(at, 1);
}

// 2) 重建被 split 切坏的那两行
const bad = L.findIndex((l) => l.includes("downloadPrefsSection   pluginBody"));
if (bad >= 0) {
  L.splice(bad, 2, 'import { downloadPrefsSection } from "./views";');
}

fs.writeFileSync("src/main.ts", L.join("\n"), "utf8");
console.log("main.ts repaired; pluginBody count:", L.filter((l) => l.trim() === "pluginBody,").length);
