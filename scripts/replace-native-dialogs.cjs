const fs = require("fs");

let src = fs.readFileSync("src/main.ts", "utf8");
const before = src;

/* 1) 引入自己的对话框 */
if (!src.includes('from "./nask"')) {
  src = src.replace(
    'import { icon } from "./icons";',
    'import { icon } from "./icons";\nimport { askOk, askText } from "./nask";',
  );
}

/* 2) 清空进度记录 */
src = src.replace(
  '  if (!window.confirm("清空进度记录？清掉之后就没法回看以前下载和启动的经过了。")) return;',
  '  const clearOk = await askOk({\n    title: "清空进度记录？",\n    message: "清掉之后就没法回看以前下载和启动的经过了。",\n    ok: "清空",\n    danger: true,\n  });\n  if (!clearOk) return;',
);

/* 3) 改离线账号的名字 */
src = src.replace(
  '  const name = window.prompt("新的名字", current?.name ?? "")?.trim();\n  if (!name) return;',
  '  const typed = await askText({\n    title: "换个名字",\n    label: "新的名字",\n    value: current?.name ?? "",\n    hint: "只改这台电脑上显示的名字，不影响别处。",\n    ok: "改好",\n  });\n  const name = typed?.trim();\n  if (!name) return;',
);

/* 4) 删账号 */
src = src.replace(
  '  if (!window.confirm(`把「${current.name}」从列表里删掉？游戏本身不会被动。`)) return;',
  '  const removeOk = await askOk({\n    title: `把「${current.name}」删掉？`,\n    message: "只是从账号列表里拿掉，游戏本身不会被动。",\n    ok: "删掉",\n    danger: true,\n  });\n  if (!removeOk) return;',
);

if (src === before) {
  console.log("nothing changed");
} else {
  fs.writeFileSync("src/main.ts", src, "utf8");
  console.log(
    "native dialogs left:",
    (src.match(/window\.(prompt|confirm)\(/g) || []).length,
  );
}
