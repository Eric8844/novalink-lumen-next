const fs = require("fs");

const file = "src/main.ts";
let src = fs.readFileSync(file, "utf8");
const before = src;

if (!src.includes("progressTools,")) {
  src = src.replace("  progressBody,\n", "  progressBody,\n  progressTools,\n");
}

src = src.split("patchBlocks(panelEl, { histlist: progressBody(store) })").join(
  "patchBlocks(panelEl, { histlist: progressBody(store), histtools: progressTools(store) })",
);

fs.writeFileSync(file, src, "utf8");
console.log(
  "changed:",
  src !== before,
  "patched sites:",
  (src.match(/histtools: progressTools\(store\)/g) || []).length,
);
