const fs = require("fs");
let views = fs.readFileSync("src/views.ts", "utf8");
const before = views;
// greeting() 现在自带一小段 HTML（诗句那个 span），外层不要再 esc
views = views.split("${esc(greeting())}").join("${greeting()}");
if (views !== before) console.log("views.ts: greeting 不再二次转义");
fs.writeFileSync("src/views.ts", views, "utf8");
