const fs = require("fs");
const path = "src-tauri/Cargo.lock";
let text = fs.readFileSync(path, "utf8");
let fixed = 0;
const blocks = text.split(/(?=\[\[package\]\])/);
const out = blocks.map((block) => {
  const name = (block.match(/^name = "([^"]+)"/m) || [])[1];
  const bump = ["piper", "try-lock", "zerotrie"].includes(name);
  if (!bump) return block;
  const next = block.replace(/^version = "0\.2\.6"$/m, 'version = "0.2.5"');
  if (next !== block) fixed += 1;
  return next;
});
text = out.join("");
fs.writeFileSync(path, text, "utf8");
console.log(`fixed ${fixed} entries`);
