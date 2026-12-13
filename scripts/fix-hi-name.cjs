const fs = require("fs");

const file = "src/views.ts";
let src = fs.readFileSync(file, "utf8");
const needle = 'account?.name ?? env?.username ?? "玩家"';
const count = src.split(needle).length - 1;
src = src.split(needle).join("hiName(account, env)");
fs.writeFileSync(file, src, "utf8");
console.log("replaced", count, "->", src.split("hiName(account, env)").length - 1);
