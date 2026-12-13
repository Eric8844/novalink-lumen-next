const fs = require("fs");
let v = fs.readFileSync("src/views.ts", "utf8");
v = v.replace(
  "const mine = s.plugins?.plugins.find((p) => p.repo === doc.repo) ?? null;",
  "const mine = s.plugins?.plugins.find((p) => p.id === item?.id) ?? null;",
);
fs.writeFileSync("src/views.ts", v, "utf8");
console.log("views: mine 按 id 找");
