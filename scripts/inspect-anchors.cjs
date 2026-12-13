const fs = require("fs");
const d = fs.readFileSync("src/data.ts", "utf8");
console.log("data LaunchPatch:", /LaunchPatch/.test(d));
const c = fs.readFileSync("src/core.ts", "utf8");
for (const m of c.matchAll(/\n\s*(async )?launch\(([^)]*)\)/g)) console.log("core launch:", m[2]);
const v = fs.readFileSync("src/views.ts", "utf8");
const mounts = [...v.matchAll(/data-mount="([^"]+)"/g)].map((m) => m[1]);
console.log("现有锚点:", mounts.join(", "));
for (const key of ['data-block="vlist"', "mtabs", "home-hero", "plug-mount"]) {
  const at = v.indexOf(key);
  console.log(key, "→", at);
}
