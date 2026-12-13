const fs = require("fs");
let m = fs.readFileSync("src/main.ts", "utf8");
m = m.replace(
  'import { downloadPrefsSection, pluginDocsPanel, pluginLogBody, pluginMarketBody } from "./views";',
  'import { downloadPrefsSection, pluginDocsBody, pluginDocsPanel, pluginLogBody, pluginMarketBody } from "./views";',
);
fs.writeFileSync("src/main.ts", m, "utf8");
console.log("main.ts: import pluginDocsBody");
