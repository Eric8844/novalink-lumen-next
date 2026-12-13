const fs = require("fs");
let e2e = fs.readFileSync("scripts/e2e.mjs", "utf8");

/* 1) 推荐版本置顶的断言，接在前置卡那条后面 */
const anchor = `check("需要前置的模组列出前置卡", (await count(".res-sheet .dep")) >= 1, \`\${await count(".res-sheet .dep")} 张\`);`;
const added = `${anchor}
check("推荐版本单独顶在版本列表最上面", (await count(".res-sheet .vpin")) === 1);
check(
  "推荐段排在分组前面",
  (await evaluate(\`(() => {
    const pin = document.querySelector(".res-sheet .vpin");
    const grp = document.querySelector(".res-sheet .vgroup-wrap, .res-sheet .vrow:not(.vpin .vrow)");
    if (!pin || !grp) return false;
    return pin.getBoundingClientRect().top <= grp.getBoundingClientRect().top;
  })()\`)) === true,
);
check(
  "推荐那一行不在分组里重复",
  (await evaluate(\`document.querySelectorAll(".res-sheet .vgroup-body .vrow.is-rec").length\`)) === 0,
);`;

if (!e2e.includes(anchor)) throw new Error("前置卡断言没找到");
e2e = e2e.replace(anchor, added);

fs.writeFileSync("scripts/e2e.mjs", e2e, "utf8");
console.log("e2e.mjs: 推荐置顶断言");
