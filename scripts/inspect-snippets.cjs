const fs = require("fs");
const v = fs.readFileSync("src/views.ts", "utf8");
const show = (needle, before = 120, after = 420) => {
  const at = v.indexOf(needle);
  console.log("\n===== " + needle + " @" + at + " =====");
  if (at < 0) return;
  console.log(v.slice(Math.max(0, at - before), at + after));
};
show('data-block="list"');
show('data-block="dltabs"', 200, 400);
show('data-block="general"', 100, 300);
show('class="rail-foot"', 300, 500);
