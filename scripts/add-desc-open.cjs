// 给资源详情加「默认只给一句、展开才看全文」需要的字段与初始值
const fs = require("fs");

let t = fs.readFileSync("src/data.ts", "utf8");
if (!t.includes("detailMd")) {
  t = t.replace(
    "  detailHtml: string;",
    "  detailHtml: string;\n  /** 详情原文（Markdown）；默认只渲染开头一句，展开时才给全文 */\n  detailMd: string;\n  /** 简介是否点了「展开全部」 */\n  descOpen: boolean;",
  );
  fs.writeFileSync("src/data.ts", t, "utf8");
  console.log("data.ts ok");
}

let m = fs.readFileSync("src/main.ts", "utf8");
let n = 0;
m = m.replace(/detailHtml: "",/g, () => {
  n += 1;
  return 'detailHtml: "",\n    detailMd: "",\n    descOpen: false,';
});
fs.writeFileSync("src/main.ts", m, "utf8");
console.log("main.ts inits patched", n);
