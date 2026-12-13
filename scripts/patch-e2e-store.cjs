const fs = require("fs");
const path = "scripts/e2e.mjs";
let text = fs.readFileSync(path, "utf8");
const before = text;

const head = `// 插件：统一规范（plugin.toml + index.js + 扩展点），商店装、管理开关、日志单列
await click('[data-act="nav"][data-view="plugins"]');
await sleep(1200);
check("插件商店有卡片", (await count(".mcards .mcard")) >= 1, \`\${await count(".mcards .mcard")} 张\`);
check("商店卡片带安装按钮", (await count('[data-act="plugin-install"]')) >= 1);
await typeInto("#plug-q", "zzzzz");
await sleep(500);
check("商店搜索能筛空", (await count(".mcards .mcard")) === 0, \`\${await count(".mcards .mcard")} 张\`);
check("搜不到会说一句", (await text(".plug-body")).includes("没有和"), "");
await typeInto("#plug-q", "");
await sleep(500);
check("清空搜索后卡片回来", (await count(".mcards .mcard")) >= 1);
await click('[data-act="plugin-tab"][data-tab="manage"]');
await sleep(800);
`;

text = text.replace(
  `// 插件：统一规范（plugin.toml + index.js + 扩展点），管理页列出已装插件
await click('[data-act="nav"][data-view="plugins"]');
await sleep(1000);
`,
  head,
);
if (text === before) throw new Error("插件页开头没替换掉");

text = text.replace(
  `check("自愈日志单独一块", (await count(".plug-log")) === 1);`,
  `await click('[data-act="nav"][data-view="pluglog"]');
await sleep(800);
check("日志单独一栏", (await text(".head-title")).includes("日志"), await text(".head-title"));
check("日志页有清空按钮", (await count('[data-act="plugin-log-clear"]')) === 1);
await click('[data-act="nav"][data-view="plugins"]');
await sleep(800);
await click('[data-act="plugin-tab"][data-tab="manage"]');
await sleep(700);`,
);

if (!text.includes("日志单独一栏")) throw new Error("日志断言没插进去");
fs.writeFileSync(path, text, "utf8");
console.log("e2e.mjs: 商店 / 管理 / 日志 断言改好");
