const fs = require("fs");

let src = fs.readFileSync("scripts/e2e.mjs", "utf8");

if (!src.includes("点卡片能看说明")) {
  src = src.replace(
    `check("商店卡片带安装按钮", (await count('[data-act="plugin-install"]')) >= 1);`,
    `check("商店卡片带安装按钮", (await count('[data-act="plugin-install"]')) >= 1);
check("新仓库不糊一个假的星数", (await text(".mcard-foot")).includes("新上架"));
await click('.mcards .mcard[data-act="plugin-doc"]');
await sleep(900);
check("点卡片能打开说明页", (await count(".plug-doc-body")) === 1);
check("说明按 Markdown 渲染出标题", (await count(".plug-doc-body h1")) >= 1);
check("说明页有「回商店」", (await count('[data-act="plugin-doc-back"]')) === 1);
await click('[data-act="plugin-doc-back"]');
await sleep(600);
check("能从说明页退回商店", (await count(".plug-doc-body")) === 0);`,
  );
  console.log("e2e：商店说明页断言");
}

fs.writeFileSync("scripts/e2e.mjs", src, "utf8");
