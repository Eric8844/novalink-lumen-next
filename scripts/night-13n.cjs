const fs = require("fs");
let v = fs.readFileSync("src/views.ts", "utf8");
v = v.replace("function greeting(name: string): string {", 'function greeting(name = "玩家"): string {');
v = v.replace("esc(note.title)}</span>", 'esc(note.title.replace(/^[0-9.]+：/, ""))}</span>');
fs.writeFileSync("src/views.ts", v, "utf8");
console.log("greeting default + title trim");
