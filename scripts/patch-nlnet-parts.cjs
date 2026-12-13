// 小文件也要能多分片：资源站的 jar 常见 1–3 MB，原来 MIN_PART 1MB + FLOOR 1MB
// 等于所有模组都单连接下载，慢的那条线路就是 30 KB/s。
const fs = require("node:fs");
const path = "E:\\NovaLink 软件系列\\shared\\nl-net\\src\\lib.rs";
let text = fs.readFileSync(path, "utf8");
const before = text;
text = text.replace("const PARALLEL_FLOOR: u64 = 1024 * 1024;", "const PARALLEL_FLOOR: u64 = 512 * 1024;");
text = text.replace("const MIN_PART: u64 = 1024 * 1024;", "const MIN_PART: u64 = 256 * 1024;");
if (text === before) {
  console.error("nothing replaced");
  process.exit(1);
}
fs.writeFileSync(path, text);
console.log("ok");
