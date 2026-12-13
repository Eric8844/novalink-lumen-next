const fs = require("fs");
let main = fs.readFileSync("src/main.ts", "utf8");
main = main.replace(
  "  syncDropdowns(panelEl);\n  syncTabInk(panelEl);",
  "  // 有些视图走 applyViewBlocks 早退，等这一帧画完再统一对齐\n  requestAnimationFrame(() => {\n    syncDropdowns(panelEl);\n    syncTabInk(panelEl);\n  });",
);
fs.writeFileSync("src/main.ts", main, "utf8");
console.log("排队对齐");
