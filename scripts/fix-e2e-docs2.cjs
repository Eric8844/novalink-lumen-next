const fs = require("fs");

const file = "scripts/e2e.mjs";
let text = fs.readFileSync(file, "utf8");
const before = text;

text = text.replace(
  'await click(\'[data-act="plugin-docs"]\');',
  'await click(\'[data-act="plugin-tab"][data-tab="docs"]\');',
);

if (text === before) {
  console.error("nothing changed");
  process.exit(2);
}
fs.writeFileSync(file, text, "utf8");
console.log("e2e docs entry switched to plugin tab");
