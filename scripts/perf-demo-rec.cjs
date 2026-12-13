const fs = require("fs");
let c = fs.readFileSync("src/core.ts", "utf8");
if (!c.includes('slug: "sodium",\n    title: "Sodium",\n    description: "把渲染重写一遍，帧数几乎翻倍。",')) {
  // 占位：结构变了就手动看
}
c = c.replace(
  '    title: "Sodium",\n    description: "把渲染重写一遍，帧数几乎翻倍。",',
  '    title: "Sodium",\n    recommended: true,\n    description: "把渲染重写一遍，帧数几乎翻倍。",',
);
c = c.replace(
  '    title: "Iris Shaders",\n    description: "让光影包在 Sodium 上也能跑。",',
  '    title: "Iris Shaders",\n    recommended: true,\n    description: "让光影包在 Sodium 上也能跑。",',
);
fs.writeFileSync("src/core.ts", c, "utf8");
console.log("core.ts: 演示数据加推荐标");
