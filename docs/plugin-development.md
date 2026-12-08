# NovaLink Lumen Next 插件开发文档

> 这份文档与启动器「插件 → 开发文档」里的内容一致，方便在仓库里直接阅读。
> 对应启动器版本 0.1.1。

# NovaLink Lumen Next 插件开发指南

这是一份写给开发者的内置文档。读完你应该能做出一个能被启动器安装、能出现在插件市场、并且不会把启动器弄崩的插件。

## 1. 插件是什么

插件是一个**独立的小网页**：一个文件夹、一份清单、一个入口页面。启动器负责把它装到本地、校验版本范围、在你点「打开」时用一个单独的窗口加载它。

它不是启动器的内核扩展：插件进程里没有游戏启动、下载、账号这些内部能力，也拿不到登录令牌。这是刻意设计的边界——插件拿到的东西越少，用户敢装的插件就越多。

## 2. 最小的一个插件

目录结构：

```text
my-plugin/
├─ plugin.json     清单，唯一必填的文件
├─ index.html      入口页面（也可以在清单里改）
├─ app.js          你自己的脚本
└─ style.css       样式
```

`plugin.json`：

```json
{
  "id": "my-plugin",
  "name": "我的插件",
  "version": "1.0.0",
  "author": "你的名字",
  "description": "一句话说清它是干什么的。",
  "entry": "index.html",
  "minLauncher": "0.1.0"
}
```

装进启动器后出现在「插件 → 已装」里；点「打开」就是加载 `index.html`。

## 3. 清单字段

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 是 | 唯一编号，只用小写字母、数字、连字符；装到本地后就是文件夹名 |
| `name` | 是 | 显示名，市场上与你自己的窗口标题都用它 |
| `version` | 是 | 插件自己的版本，形如 `1.2.3`；升级时靠它比较 |
| `author` | 是 | 作者，显示在卡片上 |
| `description` | 是 | 一两句话，卡片里最多显示两行 |
| `entry` | 否 | 入口页面，默认 `index.html`；必须是插件目录内的相对路径 |
| `icon` | 否 | 图标地址，可以是插件目录内的相对路径，也可以是 https 地址 |
| `minLauncher` | 是 | 至少要哪个启动器版本，例如 `0.1.0` |
| `maxLauncher` | 否 | 只支持到这个版本为止，不写表示不限 |

`entry` 与 `icon` 里的相对路径会被限制在插件自己的目录内：`..`、绝对路径、盘符一律拒绝，越界时插件根本不会启动。

## 4. 版本范围

启动器按 `minLauncher` / `maxLauncher` 判断兼容性，规则与 semver 的主干比较一致：

- 当前启动器版本低于 `minLauncher` → 卡片标「和现在的版本不搭」，装了也会被拦下。
- 高于 `maxLauncher` → 同样拦下。
- 写成 `0.1.0` 表示「0.1.0 及以上」；不要写 `^0.1.0` 这类范围表达式，比较器只认数字主干。

## 5. 边界与权限

插件窗口是普通网页窗口，能力边界如下：

- **拿不到启动器账号**：账号、令牌、皮肤这些接口在插件窗口里被直接拒绝，不是靠插件自觉。
- **只能读自己目录**：入口与静态资源都限制在插件文件夹内。
- **不能改启动器设置**：插件没有改外观、路径这些设置的通道；唯一会落盘的是 `record.start` 带过来的那套录制设置，它成为下一次的默认值。
- **联网不受限**：页面里正常的 `fetch` 可用，但请自己处理失败——启动器默认塞给你的网络环境不保证任何站点可达。

需要用户授权的事情（改名、装模组）都不应该由插件代劳，那是启动器自己的职责。插件能把界面接进启动器，这件事本身要在清单里声明，见下一节。

## 6. 贡献界面（`ui` 与 `permissions`）

插件不只在自己窗口里跑，也能把内容放进启动器本体：加一个侧边栏页、在主页/版本/下载/设置里放卡片、改一段样式。这些都在清单里声明，启动器按声明渲染。

```json
{
  "ui": {
    "nav": [{ "id": "servers", "title": "服务器", "icon": "plug", "entry": "ui/servers.html" }],
    "slots": [{ "id": "home-ping", "slot": "home", "title": "常玩的服务器", "entry": "ui/home.html", "height": 168 }],
    "style": "ui/theme.css"
  },
  "permissions": ["state.read", "toast", "nav.open"]
}
```

| 字段 | 说明 |
| --- | --- |
| `ui.nav[]` | 侧边栏多一项；`icon` 用内置图标名（`plug` / `home` / `layers` / `download` / `settings` 等），不认识就退回 `plug` |
| `ui.slots[]` | 卡片位置：`home`、`versions`、`downloads`、`settings`；`height` 收敛在 80–720 之间 |
| `ui.style` | 一段 CSS，注入启动器界面；同名插件重复加载会替换掉旧的那份 |
| `permissions[]` | 允许调用哪些宿主方法，见下表；没声明的调用直接失败并返回原因 |

所有 `entry` 必须是插件目录内的相对路径：`..`、盘符、以斜杠开头的一律丢弃，写错只是不显示，不会把启动器带出目录。

### 宿主方法

插件页面装在没有同源资格的沙箱 iframe 里，只能通过 `postMessage` 说话：

```js
window.addEventListener("message", (event) => {
  const msg = event.data;
  if (msg?.ns !== "lumen.host") return;
  if (msg.type === "hello") {
    // msg.plugin / msg.permissions / msg.state
  }
});

let seq = 0;
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const onReply = (event) => {
      const msg = event.data;
      if (msg?.ns !== "lumen.host" || msg.type !== "result" || msg.id !== id) return;
      window.removeEventListener("message", onReply);
      msg.ok ? resolve(msg.data) : reject(new Error(msg.error));
    };
    window.addEventListener("message", onReply);
    parent.postMessage({ ns: "lumen.plugin", type: "call", id, method, params }, "*");
  });
}

const { versions } = await call("state.get");
```

| 方法 | 需要的权限 | 做什么 |
| --- | --- | --- |
| `state.get` | `state.read` | 拿版本清单、当前页、深浅色与强调色 |
| `nav.open` | `nav.open` | 切到 `home` / `versions` / `install` / `settings` / `plugins` |
| `version.launch` | `version.launch` | 启动本机已有的某个版本 |
| `toast` | `toast` | 弹一句提示：`text` 与 `kind`（`ok` / `warn` / `bad`） |
| `theme.set` | `theme.write` | 改强调色 `accent` 或深浅色 `dark` |
| `record.state` | `state.read` | 看录制状态：在不在录、这次录的是游戏窗口还是整块屏幕、这台电脑能录哪些声音、上次用的设置 |
| `record.start` | `state.read` | 开始录制；可选 `audio`（`none` / `system` / `mic`）、`fps`、`bitrateKbps`、`scaleWidth`，没给的沿用上次的设置 |
| `record.stop` | `state.read` | 结束录制；返回里的 `saved` 是一句「存到哪、多大」 |

录制这三个方法只借用 `state.read` 这一项权限：它们读写的是录制状态，碰不到账号、令牌和文件系统。游戏没在跑时 `record.start` 会直接失败，并说明原因——别替用户硬开一次录制。

卡片高度由宿主给，页面里也可以发 `{ ns: "lumen.plugin", type: "resize", height: 260 }` 让它跟着内容长。

### 拿不到的东西

- 账号、令牌、皮肤、微软 client id：`state.get` 的返回里没有这些字段，插件窗口里的账号类命令也会被拒绝。
- 文件系统与进程：没有读写任意路径、没有执行命令的通道。
- 别的插件的界面与数据。
- 启动器的内部 DOM：iframe 不带 `allow-same-origin`，读不到宿主页面与存储。

## 7. 崩溃守卫

启动器在把插件窗口打开时会写一条「正在运行」的标记；正常关闭会清掉。

如果上一次退出时标记还在，说明那次是异常退出（插件把启动器带崩了），启动器下次打开会把**这个插件先停用**并提示用户。所以：

- 不要在页面加载时做重活，尤其是同步的大循环。
- 不要在 `beforeunload` 里挂耗时逻辑。
- 出问题先用「已装」里的开关把它关掉，再排查。

## 8. 本地调试

开发时不打包，直接把文件夹放进插件目录再重启启动器即可：

```text
%APPDATA%\com.novalink.lumennext\plugins\my-plugin\
```

改完页面按 `Ctrl+F5`（或在插件窗口里重新打开）就能看到最新内容；清单字段改完需要重启启动器，因为它只在启动时读一遍。

想快速验证清单有没有写错，可以在「插件 → 已装」里点「文件夹」，看目录结构与权限是否符合预期。

## 9. 打包与发布

市场按 GitHub 仓库挑选插件：仓库需要打上 `novalink-plugin` 标识（topic），根目录放 `plugin.json`。

发布流程：

1. 本地跑通之后，把插件目录推到 GitHub，加上 topic `novalink-plugin`。
2. 确认 `plugin.json` 在仓库根目录，`version` 递增。
3. 在启动器「插件 → 插件市场」里搜到它，安装一次，确认能打开。
4. 后续升级只需要改 `version` 并推代码，用户重装即拿到新版本。

启动器会优先从官方线路取，取不到再走备用线路；如果你在说明里写了外链，记得那只是给人看的，插件本身不依赖它。

## 10. 编译（前端工程）

插件页面本身就是网页，用你熟悉的工具链即可。一个最小的 Vite 例子：

```bash
pnpm create vite my-plugin --template vanilla-ts
cd my-plugin
pnpm install
pnpm build
```

构建产物在 `dist/`，把它里面的文件连同 `plugin.json` 一起作为插件目录：

```text
dist/
├─ index.html
└─ assets/...
plugin.json
```

要点：

- `base` 设成 `"./"`（相对路径）。启动器是按本地文件加载页面的，绝对路径 `/assets/...` 会 404。
- 不要开 hash 路由依赖服务端回退；本地文件加载没有服务端。
- 产物里不要留 sourcemap 之外的开发依赖，插件目录越干净，安装越快。
- 如果要兼容旧浏览器内核，构建目标设 `es2020` 就够。

## 11. 发布检查清单

- [ ] `plugin.json` 的 `id` 全小写、没空格
- [ ] `version` 比上一版大
- [ ] `minLauncher` 写的是你实际测试过的版本
- [ ] 入口页面在插件目录内，路径用相对写法
- [ ] 断网、慢网各点一次，页面不会白屏
- [ ] 关掉插件窗口后，启动器里没有残留的「运行中」

## 12. 常见问题

**装上了但列表里没有？**
看「已装」页是不是被筛掉了；再看文件夹名是否与 `id` 一致——启动器以文件夹名作为权威编号。

**点打开没反应？**
多半是 `entry` 写错或越界。启动器会给出「入口写错了，打不开」的提示，改正后重启。

**升级后还是旧界面？**
WebView 会缓存静态资源，关掉插件窗口重新打开；仍然旧的话清一次插件目录重装。

**能不能读写游戏目录？**
不能。插件窗口只拿到自己目录的读取权限。需要动游戏内容请引导用户用启动器自己的功能。
## 13. 最近的变化（0.1.1）

- 市场下载改成多线路 + 分片：几百 KB 的插件包通常几秒就装好，不再卡在 GitHub 直连上。
- 录制不再写死一个编码器：启动器先试显卡的编码能力（NVIDIA / Intel / AMD 依次），都编不出来才退到 CPU。
- 宿主方法没有删改，老插件不用跟着改；只想装在 0.1.1 以上，把 minLauncher 写成 0.1.1 即可。
- 启动器更新也走多线程，下载完成后会先问一句，再拉起安装程序，装完自动重开。
