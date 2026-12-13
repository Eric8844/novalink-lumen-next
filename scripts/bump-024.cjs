const fs = require("fs");

const bump = (file, from, to) => {
  const s = fs.readFileSync(file, "utf8");
  if (!s.includes(from)) throw new Error(`${file} 里没找到 ${from}`);
  fs.writeFileSync(file, s.replace(from, to), "utf8");
  console.log(`${file}: ${from} → ${to}`);
};

bump("src-tauri/tauri.conf.json", '"version": "0.2.3"', '"version": "0.2.4"');
bump("src-tauri/Cargo.toml", 'version = "0.2.3"', 'version = "0.2.4"');
bump("package.json", '"version": "0.2.3"', '"version": "0.2.4"');

/* 更新说明：0.2.4 这一版 */
let upd = fs.readFileSync("src/update.ts", "utf8");
const entry = `  {
    version: "0.2.4",
    date: "2026-12-12",
    title: "0.2.4：下载列表更直给",
    updateTitle: "这两处顺了下手",
    items: [
      { kind: "better", text: "资源详情里「推荐的那一版」单独钉在版本列表最上面，不用再展开分组找；分组里也不会重复出现。" },
      { kind: "better", text: "设置 → 外观 →「启动时自动播放」换成了跟其它开关一致的胶囊开关，点一下就翻。" },
    ],
  },
`;
if (!upd.includes('version: "0.2.4"')) {
  upd = upd.replace("VERSION_NOTES: VersionNote[] = [", `VERSION_NOTES: VersionNote[] = [\n${entry}`);
  fs.writeFileSync("src/update.ts", upd, "utf8");
  console.log("update.ts: 0.2.4 说明");
}

/* README 的自检项数跟上 */
let readme = fs.readFileSync("README.md", "utf8");
readme = readme.replace("# 浏览器里 235 项断言", "# 浏览器里 241 项断言");
fs.writeFileSync("README.md", readme, "utf8");
console.log("README.md: 自检项数 241");
