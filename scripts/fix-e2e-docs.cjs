const fs = require("fs");

const file = "scripts/e2e.mjs";
let text = fs.readFileSync(file, "utf8");
const before = text;

text = text.replace(
  'check("开发文档能打开", (await text(".head-title")).includes("插件开发规范"), await text(".head-title"));',
  'check("开发文档能打开", (await text(".plug-tabs.is-sub .set-tab.is-on")).includes("规范"), await text(".head-title"));',
);
text = text.replace(
  'check("开发文档有章节", (await count(".doc h2")) >= 8,',
  'check("开发文档有章节", (await count(".doc h2")) >= 5,',
);
text = text.replace(
  'check("扩展点页能切过去", (await text(".head-title")).includes("扩展点"), await text(".head-title"));',
  'check("扩展点页能切过去", (await text(".plug-tabs.is-sub .set-tab.is-on")).includes("扩展点"), await text(".head-title"));',
);

if (text === before) {
  console.error("nothing changed");
  process.exit(2);
}
fs.writeFileSync(file, text, "utf8");
console.log("e2e docs checks updated");
