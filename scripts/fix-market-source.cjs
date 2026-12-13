const fs = require("fs");
const path = "src/core.ts";
let t = fs.readFileSync(path, "utf8");
if (!t.includes('source: "GitHub"')) {
  t = t.split("    compatible: true,\n  },").join('    compatible: true,\n    source: "GitHub",\n  },');
  fs.writeFileSync(path, t, "utf8");
  console.log("core.ts: source 字段补上");
} else {
  console.log("已有 source");
}
