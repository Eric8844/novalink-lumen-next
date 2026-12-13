const fs = require("fs");
const path = require("path");

const icons = new Set(
  [...fs.readFileSync("src/icons.ts", "utf8").matchAll(/^\s{2}([a-zA-Z][a-zA-Z0-9]*):/gm)].map((m) => m[1]),
);
const used = new Map();
for (const file of fs.readdirSync("src")) {
  if (!file.endsWith(".ts")) continue;
  const text = fs.readFileSync(path.join("src", file), "utf8");
  for (const m of text.matchAll(/icon\("([a-zA-Z][a-zA-Z0-9]*)"/g)) {
    if (!used.has(m[1])) used.set(m[1], file);
  }
  for (const m of text.matchAll(/glyph: "([a-zA-Z][a-zA-Z0-9]*)"/g)) {
    if (!used.has(m[1])) used.set(m[1], file);
  }
}
const missing = [...used].filter(([name]) => !icons.has(name));
console.log("missing:", missing.map(([n, f]) => `${n}(${f})`).join(" ") || "none");
