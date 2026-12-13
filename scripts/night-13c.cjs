const fs = require("fs");
let css = fs.readFileSync("src/styles.css", "utf8");
const add = fs.readFileSync("scripts/night-css.css", "utf8");
if (!css.includes("===== 0.1.3：底栏")) {
  fs.writeFileSync("src/styles.css", css + "\n" + add, "utf8");
  console.log("styles.css +=", add.length);
} else console.log("styles already");

let icons = fs.readFileSync("src/icons.ts", "utf8");
const need = {
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z",
};
let out = icons;
for (const [k, d] of Object.entries(need)) {
  if (!out.includes("  " + k + ":")) {
    out = out.replace(
      "const PATHS: Record<string, string> = {",
      'const PATHS: Record<string, string> = {\n  ' + k + ': "' + d + '",',
    );
    console.log("icon+", k);
  }
}
fs.writeFileSync("src/icons.ts", out, "utf8");
