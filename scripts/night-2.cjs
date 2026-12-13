const fs = require("fs");

function read(p) { return fs.readFileSync(p, "utf8"); }
function write(p, s) { fs.writeFileSync(p, s, "utf8"); }

/* 1) 欢迎层：flex → grid 居中（CSS 是 CRLF，用正则跨行匹配） */
let css = read("src/styles.css");
const before = css;
css = css.replace(/\.welcome-layer\.is-on \{(\s*)display: flex;/, (m, ws) => `.welcome-layer.is-on {${ws}display: grid;${ws}place-items: center;`);
console.log("css grid:", css !== before);
write("src/styles.css", css);

/* 2) 版本号 0.2.7 → 0.1.3（启动器自己重新数：插件单独走） */
for (const [file, from, to] of [
  ["src-tauri/Cargo.toml", 'version = "0.2.7"', 'version = "0.1.3"'],
  ["package.json", '"version": "0.2.7"', '"version": "0.1.3"'],
  ["src-tauri/tauri.conf.json", '"version": "0.2.7"', '"version": "0.1.3"'],
]) {
  let s = read(file);
  if (s.includes(from)) {
    write(file, s.replace(from, to));
    console.log(file, "→ 0.1.3");
  } else {
    console.log(file, "没找到", from);
  }
}

/* 3) 更新说明：只留启动器的改动，不放插件内容 */
let update = read("src/update.ts");
const marker = "export const VERSION_NOTES";
const idx = update.indexOf(marker);
if (idx > 0) {
  const end = update.indexOf("\n};", idx);
  const notes = `export const VERSION_NOTES: Record<string, string[]> = {
  "0.1.3": [
    "问候语按时段配一句短诗：早上、中午、下午、晚上、深夜各有几句，跨天换一句。",
    "更新说明铺满窗口时真正居中，并且只有一张卡、内容超出就在卡里滚动。",
    "设置页新增纵向分区：通用 / 游戏 / 外观 / 账号，切换时右侧内容条横向滑动。",
    "插件说明页拆成完整页面：商店卡点开就是资料页，可以「在启动器里打开」接着装。",
    "进度页把正在跑的任务也列出来，不再只显示历史。",
    "开发文档页多了两个按钮：生成示例插件、导出开发文档。",
    "底栏写清左侧音乐、右侧设置与账号各管什么。",
  ],
};`;
  update = update.slice(0, idx) + notes + update.slice(end + 3);
  console.log("update.ts: 0.1.3 说明（不含插件内容）");
}
write("src/update.ts", update);
