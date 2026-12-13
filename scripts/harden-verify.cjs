const fs = require("fs");

let t = fs.readFileSync("scripts/verify-plugins-real.cjs", "utf8");

const helper = `
async function waitFor(ws, expression, label, timeoutMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      if (await evaluate(ws, expression)) return true;
    } catch {
      /* 页面还在换 */
    }
    await sleep(250);
  }
  console.log("等待超时: " + label);
  return false;
}
`;

if (!t.includes("async function waitFor(")) {
  t = t.replace("const results = [];", helper + "\nconst results = [];");
  console.log("加上 waitFor");
}

/* 每次导航后都等标题出现，而不是死睡 */
t = t.replace(
  `  await evaluate(ws, \`document.querySelector('[data-act="nav"][data-view="plugins"]')?.click()\`);
  await sleep(1200);
  const cards`,
  `  await evaluate(ws, \`document.querySelector('[data-act="nav"][data-view="plugins"]')?.click()\`);
  await waitFor(ws, \`document.querySelector('.head-title')?.textContent?.includes('插件') === true\`, "插件页标题");
  await waitFor(ws, \`document.querySelectorAll('.pcard').length >= 4\`, "插件卡片渲染");
  const cards`,
);

t = t.replace(
  `  await evaluate(ws, \`document.querySelector('[data-act="plugin-docs"]')?.click()\`);
  await sleep(1200);`,
  `  await evaluate(ws, \`document.querySelector('[data-act="plugin-docs"]')?.click()\`);
  await waitFor(ws, \`document.querySelectorAll('.doc h2').length >= 8\`, "开发文档渲染");`,
);

t = t.replace(
  `  await evaluate(ws, \`document.querySelector('[data-act="nav"][data-view="plugins"]')?.click()\`);
  await sleep(1000);
  await evaluate(`,
  `  await evaluate(ws, \`document.querySelector('[data-act="plugin-docs"]')?.click()\`); // 在文档页时先回插件页
  await sleep(300);
  await evaluate(ws, \`document.querySelector('[data-act="nav"][data-view="plugins"]')?.click()\`);
  await waitFor(ws, \`document.querySelector('#new-plugin-id') !== null\`, "脚手架输入框");
  await evaluate(`,
);

t = t.replace(
  `  await evaluate(ws, \`document.querySelector('[data-act="nav"][data-view="home"]')?.click()\`);
  await sleep(1400);`,
  `  await evaluate(ws, \`document.querySelector('[data-act="nav"][data-view="home"]')?.click()\`);
  await waitFor(ws, \`document.querySelector('[data-mount="home.afterCards"]') !== null\`, "主页锚点");
  await sleep(900);`,
);

fs.writeFileSync("scripts/verify-plugins-real.cjs", t, "utf8");
console.log("脚本已加固");
