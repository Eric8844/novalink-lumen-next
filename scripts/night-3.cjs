const fs = require("fs");
let u = fs.readFileSync("src/update.ts", "utf8");

const entry = `export const VERSION_NOTES: VersionNote[] = [
  {
    version: "0.1.3",
    date: "2026-12-12",
    title: "0.1.3：启动器重新数了一遍版本",
    updateTitle: "这一版改了不少手感上的地方",
    items: [
      { kind: "better", text: "版本号从 0.2.7 收回来，重新按 0.1.x 数：插件有自己的版本，不跟着启动器一起跳。" },
      { kind: "new", text: "问候语按时段配一句短诗：早上、中午、下午、晚上、深夜各有几句，跨天换一句。" },
      { kind: "fix", text: "更新说明铺满窗口时这回真的在正中间，内容太长就在卡片里滚动，不会顶到边上。" },
      { kind: "new", text: "设置页改成纵向分区：通用 / 游戏 / 外观 / 账号，切换时右边内容条横着滑过去。" },
      { kind: "new", text: "插件说明页是完整一页：在商店点开就是资料页，可以接着「在启动器里打开」装进来。" },
      { kind: "better", text: "进度页把正在跑的任务也列在最上面，不再只显示做完的历史。" },
      { kind: "new", text: "开发文档页多了两个按钮：生成示例插件、导出开发文档，插件作者不用再翻源码。" },
      { kind: "better", text: "底栏写清左边是音乐、右边是设置和账号，滑上去会自己说明。" },
    ],
  },
`;

const marker = "export const VERSION_NOTES: VersionNote[] = [";
if (!u.includes(marker)) throw new Error("没找到 VERSION_NOTES");
if (u.includes('version: "0.1.3"')) {
  console.log("已经有 0.1.3，跳过");
} else {
  u = u.replace(marker, entry.trimEnd());
  fs.writeFileSync("src/update.ts", u, "utf8");
  console.log("update.ts: 0.1.3 说明已置顶");
}
