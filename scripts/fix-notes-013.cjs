const fs = require("fs");
const path = "src/update.ts";
const lines = fs.readFileSync(path, "utf8").split(/\r?\n/);

const idx = (needle) => lines.findIndex((l) => l.includes(needle));

// 1) 0.1.3 的条目重写：不再提 0.2.x、不再提已经删掉的底栏与快捷入口
const noteStart = idx('version: "0.1.3"');
const itemsStart = lines.findIndex((l, i) => i > noteStart && l.trim() === "items: [");
const itemsEnd = lines.findIndex((l, i) => i > itemsStart && l.trim() === "],");
const items = [
  '      { kind: "new", text: "问候语按时段配一句短诗：早上、中午、下午、晚上、深夜各有几句，跨天换一句。" },',
  '      { kind: "better", text: "主页只留一句问候和「这一版改了什么」，下面的快捷入口收起来了，看着清爽些。" },',
  '      { kind: "new", text: "设置回到左侧栏最下面；底栏整条去掉，账号按钮收进主页头像那一块。" },',
  '      { kind: "better", text: "音乐挪到左侧栏最下方，点一下就能播，播放中会显示跳动的三根条。" },',
  '      { kind: "new", text: "进度页会把正在跑的任务列在最上面，做完的留一条历史，资源下载、游戏安装、启动、插件安装都算。" },',
  '      { kind: "new", text: "插件说明页是完整一页：在商店点开就是资料页，可以接着「在启动器里打开」装进来。" },',
  '      { kind: "new", text: "开发文档页多了两个按钮：生成示例插件、导出开发文档，插件作者不用再翻源码。" },',
  '      { kind: "fix", text: "缺 Java 时会自己下一份对应的运行时，并把它登记进用户 PATH，别的启动器也扫得到。" },',
];
lines.splice(itemsStart + 1, itemsEnd - itemsStart - 1, ...items);

// 2) 删掉 0.2.1–0.2.7 的整段记录：那几版作废停用了，当作没发生过
const start = lines.findIndex((l) => l.includes('version: "0.2.7"')) - 1;
const stop = lines.findIndex((l) => l.includes('version: "0.1.2"')) - 1;
if (start < 0 || stop <= start) throw new Error("找不到 0.2.x 段落");
lines.splice(start, stop - start);

fs.writeFileSync(path, lines.join("\n"), "utf8");

const left = [...fs.readFileSync(path, "utf8").matchAll(/version: "(0\.[0-9.]+)"/g)].map((m) => m[1]);
console.log("versions:", left.join(", "));
