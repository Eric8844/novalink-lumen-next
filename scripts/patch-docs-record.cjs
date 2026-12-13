const fs = require("fs");
const path = "E:\\NovaLink 软件系列\\novalink-lumen-next\\src\\pluginDocs.ts";
let text = fs.readFileSync(path, "utf8");

const pairs = [
  ["| \\`record.state\\` | \\`state.read\\` |", "| \\`record.state\\` | \\`record.capture\\` |"],
  ["| \\`record.start\\` | \\`state.read\\` |", "| \\`record.start\\` | \\`record.capture\\` |"],
  ["| \\`record.stop\\` | \\`state.read\\` |", "| \\`record.stop\\` | \\`record.capture\\` |"],
  [
    "、\\`scaleWidth\\`，没给的沿用上次的设置 |",
    "、\\`scaleWidth\\`、\\`encoder\\`、\\`saveDir\\`，没给的沿用上次的设置 |",
  ],
];

for (const [from, to] of pairs) {
  if (!text.includes(from)) {
    console.error("没找到：" + from);
    process.exit(1);
  }
  text = text.split(from).join(to);
}

// 在 record.stop 那行后面补 record.pick
const stopLine = "| \\`record.stop\\` | \\`record.capture\\` | 结束录制；返回里的 \\`saved\\` 是一句「存到哪、多大」 |";
if (!text.includes(stopLine)) {
  console.error("record.stop 行没对上");
  process.exit(1);
}
text = text.replace(
  stopLine,
  stopLine + "\n" + "| \\`record.pick\\` | \\`record.capture\\` | 弹出选文件夹的窗口，返回用户挑的路径（取消时空串）；要不要记住由插件自己决定 |",
);

const oldNote = "录制这三个方法只借用 \\`state.read\\` 这一项权限：";
const newNote =
  "录制能力单独占一项权限 \\`record.capture\\`：它会把画面写成文件，比只读状态更重，所以不能借用 \\`state.read\\`。打开它之后，录制界面（设置、按钮、计时）全部由插件自己画——启动器里没有录制分区，没装这个插件就没有这个功能。原来的说明：只借 \\`state.read\\`：";
if (!text.includes(oldNote)) {
  console.error("权限说明没对上");
  process.exit(1);
}
text = text.replace(oldNote, newNote);

fs.writeFileSync(path, text, "utf8");
console.log("ok");
