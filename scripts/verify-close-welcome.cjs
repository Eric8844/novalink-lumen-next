const fs = require("fs");
let v = fs.readFileSync("scripts/verify-ui-025.mjs", "utf8");
v = v.replace(
  'await send("Runtime.enable");\nawait send("Page.enable");\nawait sleep(1500);',
  'await send("Runtime.enable");\nawait send("Page.enable");\nawait sleep(1500);\n\n// 有新版本说明就先关掉，别挡着后面要看的界面\nawait ev(`document.querySelector(\'[data-act="welcome-close"]\')?.click(); true`);\nawait sleep(600);',
);
fs.writeFileSync("scripts/verify-ui-025.mjs", v, "utf8");
console.log("验证脚本：先关更新说明");
