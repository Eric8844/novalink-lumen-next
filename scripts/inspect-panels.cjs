const fs = require("fs");
const v = fs.readFileSync("src/views.ts", "utf8");
const blocks = [...v.matchAll(/data-block="([^"]+)"/g)].map((m) => m[1]);
console.log("blocks:", [...new Set(blocks)].join(", "));
for (const m of v.matchAll(/^export function (\w+)\(/gm)) console.log("export:", m[1]);
const lib = fs.readFileSync("src-tauri/src/lib.rs", "utf8");
const at = lib.indexOf("fn lumen_launch");
console.log("---- lumen_launch ----");
console.log(lib.slice(at, at + 700));
