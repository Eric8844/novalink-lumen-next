const fs = require("fs");
const file = "scripts/e2e.mjs";
const lines = fs.readFileSync(file, "utf8").split("\n");

// 647..734（1-based）是旧插件系统的断言段，整段替换成新规范下的断言
const start = 647 - 1;
const end = 734 - 1;
const old = lines.slice(start, end + 1).join("\n");
if (!old.includes("插件：市场与已装两个子页")) {
  console.error("锚点不对，先人工看一眼");
  process.exit(1);
}

const fresh = `// 插件：统一规范（plugin.toml + index.js + 扩展点），管理页列出已装插件
await click('[data-act="nav"][data-view="plugins"]');
await sleep(1000);
const pluginCards = await count(".pcards .pcard");
check("插件页列出已装插件", pluginCards >= 1, \`\${pluginCards} 张\`);
const blockedBefore = await count(".pcard.is-blocked");
check("出过错的插件被停用", blockedBefore >= 1, \`\${blockedBefore} 张\`);
const blockedReason = await text(".pcard.is-blocked .pcard-src");
check("停用原因写成人话", blockedReason.includes("已停用"), blockedReason);
if (blockedBefore >= 1) {
  await click('.pcard.is-blocked [data-act="plugin-enable"]');
  await sleep(1000);
  const afterEnable = await count(".pcard.is-blocked");
  check("重新启用后不算停用", afterEnable === blockedBefore - 1, \`\${blockedBefore} → \${afterEnable}\`);
}
const enabledBefore = await count('[data-act="plugin-disable"]');
if (enabledBefore >= 1) {
  await click('[data-act="plugin-disable"]');
  await sleep(1000);
  const blockedAfter = await count(".pcard.is-blocked");
  check("停用一张卡会变成已停用", blockedAfter >= blockedBefore + 1, \`\${blockedBefore} → \${blockedAfter}\`);
  await click('.pcard.is-blocked [data-act="plugin-enable"]');
  await sleep(1000);
}
check("自愈日志单独一块", (await count(".plug-log")) === 1);
check("插件页有脚手架入口", (await count("#new-plugin-id")) === 1);
const cardsBeforeScaffold = await count(".pcards .pcard");
await typeInto("#new-plugin-id", "acme.test");
await click('[data-act="plugin-scaffold"]');
await sleep(1600);
check("脚手架能生成插件骨架", (await count('[data-plugin="acme.test"]')) === 1, \`\${cardsBeforeScaffold} → \${await count(".pcards .pcard")}\`);
await click('[data-plugin="acme.test"] [data-act="plugin-remove"]');
await sleep(900);

// 插件开发文档：内置 PLUGIN_SPEC.md 与 EXTENSIONS.md，离线也能翻
await click('[data-act="plugin-docs"]');
await sleep(900);
check("开发文档能打开", (await text(".head-title")).includes("插件开发规范"), await text(".head-title"));
check("规范写清了目录结构", (await text(".doc")).includes("plugin.toml"), "");
check("开发文档有章节", (await count(".doc h2")) >= 8, \`\${await count(".doc h2")} 节\`);
check("开发文档有表格", (await count(".doc .md-table table")) >= 1, \`\${await count(".doc .md-table table")} 张\`);
check("开发文档带代码示例", (await count(".doc pre code")) >= 3, \`\${await count(".doc pre code")} 段\`);
await click('[data-act="plugin-docs-tab"][data-tab="ext"]');
await sleep(700);
check("扩展点页能切过去", (await text(".head-title")).includes("扩展点"), await text(".head-title"));
check("扩展点页写了钩子与锚点", (await text(".doc")).includes("kernel.launchArgs") && (await text(".doc")).includes("home.afterCards"), "");
await click('[data-act="nav"][data-view="plugins"]');
await sleep(800);`;

const next = [...lines.slice(0, start), ...fresh.split("\n"), ...lines.slice(end + 1)];
fs.writeFileSync(file, next.join("\n"), "utf8");
console.log("replaced", end - start + 1, "lines with", fresh.split("\n").length);
