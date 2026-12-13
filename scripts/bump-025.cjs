const fs = require("fs");
const bump = (file, from, to) => {
  const s = fs.readFileSync(file, "utf8");
  if (!s.includes(from)) throw new Error(`${file} 里没找到 ${from}`);
  fs.writeFileSync(file, s.replace(from, to), "utf8");
  console.log(`${file}: ${from} → ${to}`);
};
bump("src-tauri/tauri.conf.json", '"version": "0.2.4"', '"version": "0.2.5"');
bump("src-tauri/Cargo.toml", 'version = "0.2.4"', 'version = "0.2.5"');
bump("package.json", '"version": "0.2.4"', '"version": "0.2.5"');

let upd = fs.readFileSync("src/update.ts", "utf8");
if (!upd.includes('version: "0.2.5"')) {
  const entry = `  {
    version: "0.2.5",
    date: "2026-12-12",
    title: "0.2.5：下拉、分栏、输入框都归成一套",
    updateTitle: "细节整了一遍",
    items: [
      { kind: "better", text: "所有下拉菜单换成自己的浮层：展开时有动画，圆角和配色跟界面其它部分一致，不再出现系统自带的白底列表。" },
      { kind: "better", text: "下载页与设置页的横向菜单统一成胶囊，切换时有一块底板滑过去，跟左侧主菜单的手感一致。" },
      { kind: "better", text: "设置里的内存和连接数改成统一的圆角输入框，「自动」也换成了胶囊开关。" },
      { kind: "better", text: "下载列表不再分「推荐 / 全部」两段，推荐的那几个仍然排在前面。" },
    ],
  },
`;
  upd = upd.replace("VERSION_NOTES: VersionNote[] = [", `VERSION_NOTES: VersionNote[] = [\n${entry}`);
  fs.writeFileSync("src/update.ts", upd, "utf8");
  console.log("update.ts: 0.2.5 说明");
}
