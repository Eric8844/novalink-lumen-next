const fs = require("fs");
const v = fs.readFileSync("src/views.ts", "utf8");
const at = v.indexOf("export function panel(");
console.log(v.slice(at, at + 1800));
