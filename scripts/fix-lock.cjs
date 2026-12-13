const fs = require("fs");
const path = "src-tauri/Cargo.lock";
const text = fs.readFileSync(path, "utf8");
const blocks = text.split(/(?=\[\[package\]\])/);
const names = [];
for (const block of blocks) {
  const name = (block.match(/^name = "([^"]+)"/m) || [])[1];
  const version = (block.match(/^version = "([^"]+)"/m) || [])[1];
  if (version === "0.2.6" && name && name !== "novalink-lumen-next") names.push(name);
}
console.log(names.join("\n") || "(none)");
