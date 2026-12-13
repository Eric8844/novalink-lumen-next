const fs = require("fs");
let s = fs.readFileSync("scripts/night-13d.cjs", "utf8");
s = s.replace(
  `      if (store.view !== "plugins") await goto("plugins");
      switchPluginsTab("docs");`,
  `      if (store.view === "plugins") switchPluginsTab("docs");
      else void goto("plugins").then(() => switchPluginsTab("docs"));`,
);
s = s.replace(
  `      if (store.view !== "plugins") await goto("plugins");
      switchPluginsTab("log");`,
  `      if (store.view === "plugins") switchPluginsTab("log");
      else void goto("plugins").then(() => switchPluginsTab("log"));`,
);
fs.writeFileSync("scripts/night-13d.cjs", s, "utf8");
console.log("patched script");
