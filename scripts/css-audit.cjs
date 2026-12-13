const fs = require("fs");
const css = fs.readFileSync("src/styles.css", "utf8");
const ts = ["src/main.ts", "src/views.ts", "src/theme.ts", "src/dropdown.ts"]
  .map((f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8") : ""))
  .join("\n");

const used = new Map();
for (const m of css.matchAll(/var\((--[a-z0-9-]+)/g)) used.set(m[1], (used.get(m[1]) || 0) + 1);
const defs = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
for (const m of (css + ts).matchAll(/setProperty\(\s*["'`](--[a-z0-9-]+)/g)) defs.add(m[1]);
for (const m of (css + ts).matchAll(/style\.setProperty\(["'`](--[a-z0-9-]+)/g)) defs.add(m[1]);

const missing = [...used].filter(([v]) => !defs.has(v)).sort((a, b) => b[1] - a[1]);
console.log(missing.map(([v, n]) => `${v} x${n}`).join("\n") || "none");
