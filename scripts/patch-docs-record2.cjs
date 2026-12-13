const fs = require("fs");
const path = "E:\\NovaLink 软件系列\\novalink-lumen-next\\src\\pluginDocs.ts";
let text = fs.readFileSync(path, "utf8");
const old = "原来的说明：只借 \\`state.read\\`：它们读写的是录制状态，碰不到账号、令牌和文件系统。";
const next = "这几个方法读写的是录制状态，碰不到账号、令牌和其它文件。";
if (!text.includes(old)) {
  console.error("no match");
  process.exit(1);
}
fs.writeFileSync(path, text.split(old).join(next), "utf8");
console.log("fixed");
