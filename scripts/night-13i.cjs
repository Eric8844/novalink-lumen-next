const fs = require("fs");
let s = fs.readFileSync("src/main.ts", "utf8");
s = s.replace(
  '    case "docs-example":\n      await runDocTask("example");',
  '    case "docs-example":\n      void runDocTask("example");',
);
s = s.replace(
  '    case "docs-example-install":\n      await runDocTask("install");',
  '    case "docs-example-install":\n      void runDocTask("install");',
);
s = s.replace(
  '    case "docs-export":\n      await runDocTask("export");',
  '    case "docs-export":\n      void runDocTask("export");',
);
fs.writeFileSync("src/main.ts", s, "utf8");
console.log("ok");
