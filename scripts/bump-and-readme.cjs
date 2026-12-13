const fs = require("fs");

/* 版本号 0.1.2 -> 0.2.0 */
for (const [file, from, to] of [
  ["package.json", '"version": "0.1.2"', '"version": "0.2.0"'],
  ["src-tauri/Cargo.toml", 'version = "0.1.2"', 'version = "0.2.0"'],
  ["src-tauri/tauri.conf.json", '"version": "0.1.2"', '"version": "0.2.0"'],
]) {
  const text = fs.readFileSync(file, "utf8");
  if (!text.includes(from)) throw new Error("版本号锚点没找到: " + file);
  fs.writeFileSync(file, text.replace(from, to), "utf8");
  console.log("版本号:", file, "-> 0.2.0");
}

/* README 的插件章节整段换新 */
const section = `### 插件系统

插件不是「塞进启动器的网页」，而是一份有清单、有入口、有生命周期的扩展包。放进 \`%APPDATA%\\com.novalink.lumennext\\plugins\\<id>\\\` 就出现，删掉目录就消失。

\`\`\`
plugins/acme.hello/
  plugin.toml     # 清单：我是谁、我能改什么
  index.js        # 入口：导出 init(host)
  ui.css          # 可选：插件自己的样式
\`\`\`

\`\`\`toml
[plugin]
id = "acme.hello"
name = "你好，启动器"
version = "1.0.0"
entry = "index.js"

[extensions]
hooks = ["app.startup", "kernel.launchArgs"]
ui = ["home.afterCards"]
services = []
\`\`\`

\`\`\`js
export function init(host) {
  host.registerHook("kernel.launchArgs", (payload, next) => {
    payload.jvm.push("-Xmx4G");
    return next();
  });

  const card = host.getMountPoint("home.afterCards");
  card.innerHTML = "<p>这是插件画的卡片。</p>";

  return {
    hooks: ["kernel.launchArgs"],
    ui: { mount: () => {} },
    services: {},
  };
}
\`\`\`

界面、前端逻辑、内核编排、新增内容四类改动，全部走这一套扩展点，没有第二条路：6 个钩子（\`app.startup\`、\`app.routeChanged\`、\`ui.themeChanged\`、\`kernel.launchArgs\`、\`kernel.afterLaunch\`、\`kernel.gameExit\`）、9 个界面锚点（主页、版本、下载、设置四页各就各位，加上左栏底部）、6 个内置服务（\`state.get\`、\`nav.open\`、\`toast\`、\`theme.set\`、\`launch\`、\`plugins.list\`，插件声明同名服务即可替换）。钩子是责任链：不调 \`next()\` 就到此为止。完整名单见 [EXTENSIONS.md](EXTENSIONS.md)。

**出错了会自己退场。** 清单读不出、\`init\` 抛错、返回值不合规、钩子抛错、界面挂不上——任何一种都会：写禁用标记 → 记一条带堆栈和时间的日志 → 重启启动器 → 重启后跳过这个插件 → 设置里留下「已禁用」和原因，点「重新启用」就再给它一次机会。如果刚重启完又炸，熔断生效：只记日志，不再重启，不会把启动器拖进重启循环。

**写插件的人从这里开始：**

- [PLUGIN_SPEC.md](PLUGIN_SPEC.md) —— 规范全文：目录、清单每个字段、\`init(host)\` 契约、每个扩展点的输入输出、生命周期、错误处理。
- [EXTENSIONS.md](EXTENSIONS.md) —— 所有扩展点名与类型。
- [plugins/host.d.ts](plugins/host.d.ts) —— 把 \`host\` 的类型放进编辑器，写的时候有补全。
- [examples/plugins/](examples/plugins/) —— 四个现成例子：\`demo-normal\`（钩子 + 锚点 + 服务）、\`demo-broken-init\`、\`demo-broken-hook\`、\`demo-broken-mount\`（三个故障，用来看自愈）。
- 脚手架：\`cargo run --release --bin new-plugin -- acme.hello\`，直接生成能加载的骨架；也可以在「插件」页底下填 id 点「生成骨架」。

启动器里的「插件」页就是这几件事：装了什么、开着还是停着、为什么停、错误日志，以及「开发文档」——规范与扩展点就在里面，离线也能翻。

`;

const readme = fs.readFileSync("README.md", "utf8").split("\n");
const start = readme.findIndex((l) => l.startsWith("### 插件能改造启动器"));
const end = readme.findIndex((l, i) => i > start && l.startsWith("## 现在就能看"));
if (start < 0 || end < 0) throw new Error("README 插件章节定位失败");
const next = [...readme.slice(0, start), ...section.split("\n"), ...readme.slice(end)];
fs.writeFileSync("README.md", next.join("\n"), "utf8");
console.log("README: 插件章节已替换（" + (end - start) + " 行 -> " + section.split("\n").length + " 行）");
