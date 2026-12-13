const fs = require("fs");
const L = fs.readFileSync("src-tauri/src/plugin/mod.rs", "utf8").split(/\r?\n/);
let inBlockComment = false;
for (let i = 0; i < L.length; i++) {
  let line = L[i];
  let out = "";
  let j = 0;
  let inStr = false;
  while (j < line.length) {
    if (inBlockComment) {
      const close = line.indexOf("*/", j);
      if (close < 0) {
        j = line.length;
        break;
      }
      inBlockComment = false;
      j = close + 2;
      continue;
    }
    if (!inStr && line.startsWith("//", j)) break;
    if (!inStr && line.startsWith("/*", j)) {
      inBlockComment = true;
      j += 2;
      continue;
    }
    const c = line[j];
    if (inStr) {
      if (c === "\\") {
        j += 2;
        continue;
      }
      if (c === '"') inStr = false;
      j++;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += "Q";
      j++;
      continue;
    }
    j++;
  }
  if (inStr) {
    // 这行结束时还开着字符串：大概率就是断点
    console.log("line", i + 1, "ends inside a string:", line.trim().slice(0, 160));
  }
}
