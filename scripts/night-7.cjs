const fs = require("fs");
let s = fs.readFileSync("src/core.ts", "utf8");
s = s.replace('return invoke("lumen_example_plugin"', 'return this.invoke("lumen_example_plugin"');
s = s.replace('return invoke("lumen_example_install"', 'return this.invoke("lumen_example_install"');
s = s.replace('return invoke("lumen_export_docs"', 'return this.invoke("lumen_export_docs"');
fs.writeFileSync("src/core.ts", s, "utf8");
console.log("core.ts: this.invoke 已修");
