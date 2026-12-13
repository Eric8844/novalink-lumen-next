const fs = require("fs");

const grep = (file, re) => {
  const text = fs.readFileSync(file, "utf8");
  const out = new Set();
  let m;
  while ((m = re.exec(text))) out.add(m[1]);
  return out;
};

const acts = new Set();
for (const f of ["src/views.ts", "src/recorderUi.ts", "src/appearance.ts", "src/viewer.ts", "src/update.ts"]) {
  if (!fs.existsSync(f)) continue;
  for (const a of grep(f, /data-act="([a-z0-9-]+)"/g)) acts.add(a);
}

const main = fs.readFileSync("src/main.ts", "utf8");
const handled = new Set();
for (const m of main.matchAll(/case "([a-z0-9-]+)":/g)) handled.add(m[1]);
for (const m of main.matchAll(/dataset\.act === "([a-z0-9-]+)"/g)) handled.add(m[1]);

const missing = [...acts].filter((a) => !handled.has(a)).sort();
console.log("视图里声明的动作数:", acts.size, "main 里处理:", handled.size);
console.log("没有对应分支的动作(" + missing.length + "):");
for (const a of missing) console.log("  " + a);
