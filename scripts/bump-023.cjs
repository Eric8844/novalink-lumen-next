const fs = require("fs");
const NEW = "0.2.3";

const bump = (file, pattern, to) => {
  const src = fs.readFileSync(file, "utf8");
  if (!pattern.test(src)) throw new Error(`没找到版本号：${file}`);
  fs.writeFileSync(file, src.replace(pattern, to), "utf8");
};

bump("package.json", /"version":\s*"0\.2\.2"/, `"version": "${NEW}"`);
bump("src-tauri/Cargo.toml", /^version\s*=\s*"0\.2\.2"/m, `version = "${NEW}"`);
bump("src-tauri/tauri.conf.json", /"version":\s*"0\.2\.2"/, `"version": "${NEW}"`);

let u = fs.readFileSync("src/update.ts", "utf8");
if (!u.includes('version: "0.2.3"')) {
  u = u.replace(
    "export const VERSION_NOTES: VersionNote[] = [",
    [
      "export const VERSION_NOTES: VersionNote[] = [",
      "  {",
      `    version: "${NEW}",`,
      '    date: "2026-12-12",',
      '    title: "0.2.3：更省内存，也更顺手",',
      '    updateTitle: "这几处现在都更顺手了",',
      "    items: [",
      '      { kind: "better", text: "界面换成更省的渲染路径，常驻内存明显下来；分配多少内存可以在 设置 → 通用 → 内存 里自己填，勾「自动」就按版本推荐。" },',
      '      { kind: "better", text: "同时开多少条下载连接能自己定（设置 → 通用 → 同时下载的连接数，0 = 自动），大文件与依赖库都按这个数来。" },',
      '      { kind: "better", text: "整份数据默认跟着启动器走：把文件夹拷到别处就能用，不往系统目录写东西。" },',
      '      { kind: "better", text: "资源卡只留一句简介，点开再看全文；「推荐」排在列表最前面。" },',
      '      { kind: "better", text: "多角色的 LittleSkin / 正版账号，账号卡下面能直接点角色换人，名字和皮肤一起换。" },',
      '      { kind: "better", text: "删掉插件后商店里马上就能重装；开着自动播放时，启动器一醒就接着放上次那首。" },',
      "    ],",
      "  },",
    ].join("\n"),
  );
  fs.writeFileSync("src/update.ts", u, "utf8");
}

const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
console.log("版本 →", pkg.version);
