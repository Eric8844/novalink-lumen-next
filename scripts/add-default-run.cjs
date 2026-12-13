const fs = require("fs");
const file = "src-tauri/Cargo.toml";
let t = fs.readFileSync(file, "utf8");
if (!t.includes("default-run")) {
  t = t.replace("[package]\n", '[package]\ndefault-run = "novalink-lumen-next"\n');
  fs.writeFileSync(file, t, "utf8");
  console.log("added default-run");
} else {
  console.log("already there");
}
console.log(t.split("\n").slice(0, 8).join(" | "));
