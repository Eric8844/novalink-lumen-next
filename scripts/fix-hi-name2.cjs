const fs = require("fs");

const file = "src/views.ts";
let src = fs.readFileSync(file, "utf8");
const count = src.split("hiName(account, env)").length - 1;
src = src.split("hiName(account, env)").join("hiName(account)");
fs.writeFileSync(file, src, "utf8");
console.log("call sites:", count);
