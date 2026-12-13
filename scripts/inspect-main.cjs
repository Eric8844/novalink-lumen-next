const fs = require("fs");
const m = fs.readFileSync("src/main.ts", "utf8");
const show = (needle, after = 900) => {
  const at = m.indexOf(needle);
  console.log("\n===== " + needle + " @" + at + " =====");
  if (at < 0) return;
  console.log(m.slice(at, at + after));
};
show("function paintPanel(", 700);
show("async function launchGame(", 900);
