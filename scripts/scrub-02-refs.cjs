const fs = require("fs");

const edits = [
  {
    file: "src/core.ts",
    from: 'minLauncher: "0.2.0"',
    to: 'minLauncher: "0.1.3"',
    all: true,
  },
  {
    file: "PLUGIN_SPEC.md",
    from: "- 启动器版本：**0.2.7**（以 `package.json` 的 `version` 为准，本文随该版本校订）",
    to: "- 启动器版本：**0.1.3**（以 `package.json` 的 `version` 为准，本文随该版本校订）",
  },
  {
    file: "PLUGIN_SPEC.md",
    from: "| 结论 | **当前版本（0.2.7）不支持服务替换**，声明它只是事前约定 |",
    to: "| 结论 | **当前版本（0.1.3）不支持服务替换**，声明它只是事前约定 |",
  },
  {
    file: "PLUGIN_SPEC.md",
    from: "这些在 0.2.7 还没有实现",
    to: "这些在 0.1.3 还没有实现",
  },
  {
    file: "PLUGIN_SPEC.md",
    from: "在 0.2.7 上不要按沙箱假设写代码",
    to: "在 0.1.3 上不要按沙箱假设写代码",
  },
  {
    file: "scripts/release-0.1.3.md",
    from: "- **更新日志只留该留的**：列表里不再堆着 0.1.4 到 0.2.7 那些已经不合时宜的条目，只从 0.1.3 往下看；「更新日志」入口也补上了图标。",
    to: "- **更新日志只留该留的**：列表按实际发布过的版本走，0.1.3 往下；「更新日志」入口补上了图标。",
  },
];

for (const e of edits) {
  let text = fs.readFileSync(e.file, "utf8");
  if (!text.includes(e.from)) {
    console.log(`MISS ${e.file}: ${e.from.slice(0, 40)}`);
    continue;
  }
  text = e.all ? text.split(e.from).join(e.to) : text.replace(e.from, e.to);
  fs.writeFileSync(e.file, text, "utf8");
  console.log(`ok ${e.file}`);
}
