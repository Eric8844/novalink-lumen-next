const fs = require("fs");
let e2e = fs.readFileSync("scripts/e2e.mjs", "utf8");

// 推荐现在是单独一行钉在顶上：检查它带着推荐标，而不是散在组里的 .vrec
const a1 = 'check("有推荐版本", (await count(".res-sheet .vrec")) >= 1);';
const b1 =
  'check("有推荐版本", (await count(".res-sheet .vpin .vrow.is-rec")) === 1, `${await count(".res-sheet .vrec")} 个标`);';
if (!e2e.includes(a1)) throw new Error("有推荐版本 锚点没找到");
e2e = e2e.replace(a1, b1);

// 胶囊开关没有 checked 属性，看 aria-checked / is-on
const a2 =
  'check("关掉后开关不勾了", (await evaluate(`document.querySelector(\'[data-act="music-autoplay"]\')?.checked`)) === false);';
const b2 =
  'check("关掉后开关不亮", (await evaluate(`document.querySelector(\'[data-act="music-autoplay"]\')?.getAttribute("aria-checked")`)) === "false");';
if (!e2e.includes(a2)) throw new Error("关掉后开关 锚点没找到");
e2e = e2e.replace(a2, b2);

fs.writeFileSync("scripts/e2e.mjs", e2e, "utf8");
console.log("e2e.mjs: 两条断言跟上新结构");
