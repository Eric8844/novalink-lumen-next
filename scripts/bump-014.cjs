const fs = require("fs");

const bump = (file, from, to) => {
  const s = fs.readFileSync(file, "utf8");
  if (!s.includes(from)) throw new Error("no match: " + file);
  fs.writeFileSync(file, s.split(from).join(to), "utf8");
};

bump("package.json", '"version": "0.1.3"', '"version": "0.1.4"');
bump("src-tauri/Cargo.toml", 'version = "0.1.3"', 'version = "0.1.4"');
bump("src-tauri/tauri.conf.json", '"version": "0.1.3"', '"version": "0.1.4"');

const updateFile = "src/update.ts";
let u = fs.readFileSync(updateFile, "utf8");
if (!u.includes('version: "0.1.4"')) {
  const entry = `  {
    version: "0.1.4",
    date: "2026-12-13",
    title: "0.1.4：打开文件夹不再跑偏",
    updateTitle: "修好了「打开文件夹」",
    items: [
      { kind: "fix", text: "点「打开游戏文件夹」「打开文件夹」时，以前会跳到「文档」，现在会真的打开那一格（安装目录带空格时最容易遇到）。" },
      { kind: "fix", text: "版本、资源、插件三处的「打开文件夹」都按同一套方式打开，路径带空格、带中文都认得。" },
    ],
  },
`;
  u = u.replace("export const VERSION_NOTES: VersionNote[] = [\n", "export const VERSION_NOTES: VersionNote[] = [\n" + entry);
  fs.writeFileSync(updateFile, u, "utf8");
}

console.log("versions bumped to 0.1.4");
