const fs = require("fs");

for (const f of ["src-tauri/Cargo.toml", "package.json", "src-tauri/tauri.conf.json"]) {
  const s = fs.readFileSync(f, "utf8");
  const m = s.match(/"?version"?\s*[:=]\s*"[^"]+"/);
  console.log(f, "→", m && m[0]);
}

const cargo = fs.readFileSync("src-tauri/Cargo.toml", "utf8");
console.log("plugins:", (cargo.match(/tauri-plugin-[a-z-]+/g) || []).join(", "));
console.log("dialog:", cargo.includes("tauri-plugin-dialog"));
console.log("fs:", cargo.includes("tauri-plugin-fs"));
console.log("shell:", cargo.includes("tauri-plugin-shell"));

const notes = fs.readFileSync("src/update.ts", "utf8");
console.log("notes versions:", (notes.match(/version: "[^"]+"/g) || []).slice(0, 6).join(" "));
