# NovaLink Lumen 插件开发规范

本文描述 NovaLink Lumen 插件「怎么写、怎么被加载、出错会发生什么」。所有结论都对应本仓库的实现，标注了源码位置；凡是实现尚未做到的地方，本文会直接写明，不写成「将来会支持」。

- 启动器版本：**0.1.3**（以 `package.json` 的 `version` 为准，本文随该版本校订）
- 扩展点：**6 个钩子 + 9 个界面锚点**（`src-tauri/src/plugin/mod.rs` 的 `HOOKS` / `MOUNTS`）
- 配套文档：[EXTENSIONS.md](EXTENSIONS.md) 是同一批扩展点的速查表，本文负责讲清楚规则与取舍

## 1 概述与适用对象

### 1.1 插件是什么

一个插件就是 `plugins/<id>/` 下的一个目录，里面至少两个文件：

- `plugin.toml`：清单（身份、入口、声明用到的扩展点）
- `index.js`：入口，导出一个 `init(host)` 函数

宿主扫描插件目录，把入口当成 **ES 模块** 动态 import 进来，调用 `init(host)`，收回它返回的 `hooks` / `ui` / `dispose`，然后注册钩子、把界面挂进锚点。插件代码跑在启动器的界面进程里，可以直接操作 DOM，也可以通过 `host.invoke` 借用宿主能力。

### 1.2 适用对象与前置知识

写插件只需要前端技能，不需要碰 Rust：

| 你需要会 | 用在哪 |
| --- | --- |
| JavaScript（ES 模块语法） | 入口、钩子、挂载函数 |
| DOM 操作 | 往锚点里写界面、读宿主界面状态 |
| CSS | `ui.css`（可选），配色走宿主的 CSS 变量 |
| TOML | 只写清单，字段见第 3 章 |

不需要会：Rust、Tauri 命令、打包工具、Node.js 依赖管理。插件是**单文件运行**的，没有 npm 依赖机制（原因见 2.3）。

### 1.3 支持版本与对应源码

| 主题 | 权威位置 |
| --- | --- |
| 钩子 / 锚点常量、清单元数据、禁用标记、日志 | `src-tauri/src/plugin/mod.rs` |
| 前端宿主实现（`init` 契约、责任链、挂载、自愈入口） | `src/pluginRuntime.ts` |
| 每个钩子在什么业务时机被派发 | `src/main.ts`（`dispatchHook(` 调用点） |
| 类型声明（编辑器补全用） | `plugins/host.d.ts` |
| 界面锚点的真实位置 | `src/views.ts`（搜 `data-mount=`） |
| 商店收录与安装 | `src-tauri/src/plugin_market.rs` |

`plugins/host.d.ts` 是**声明文件**，不参与运行；它给编辑器补全用，个别地方与当前实现有差异，逐条列在 6.8。以本文和源码为准。

### 1.4 术语

| 术语 | 含义 |
| --- | --- |
| 清单 | `plugin.toml`，含 `[plugin]` 与 `[extensions]` 两段 |
| 钩子（hook） | 宿主在某个业务时机调用的回调，由宿主派发、插件响应 |
| 锚点 / 挂载点（mount point） | 宿主页面里标记了固定位置的容器，插件往里写界面 |
| 挂载（mount） | 把界面写进锚点这件事；宿主每次重建页面会重新挂一次 |
| 自愈（heal） | 插件出错后的统一处理：写禁用标记、记日志、必要时重启启动器 |
| 熔断（fuse） | 同一个插件 2 分钟内再次出错时只记日志、不再重启，防无限重启 |

### 1.5 五分钟上手

```bash
# 在 src-tauri 目录下执行，默认写到 %APPDATA%\com.novalink.lumennext\plugins\<id>
cargo run --bin new-plugin -- demo.hello
```

打开启动器 → 「插件」页 → 点「重新扫描」。卡片出现即表示清单与入口都通过了校验；主页底部会多一张卡片。也可以不装工具链，直接在「插件」页输入 id 点「生成骨架」，效果等价（差别见 11.1）。

## 2 插件包结构

### 2.1 目录布局

```text
plugins/
  demo.hello/            # 目录名必须等于清单里的 id
    plugin.toml          # 必填
    index.js             # 必填（或由 entry 指向另一个 .js）
    ui.css               # 可选，注入为页面样式
    README.md            # 可选，本地不读；发布到商店时作为说明页
```

### 2.2 文件职责与校验

| 文件 | 必填 | 宿主怎么读 | 校验与限制 |
| --- | --- | --- | --- |
| `plugin.toml` | 是 | `parse_manifest` | 目录名必须等于 `id`；解析失败会让插件被禁用（见 10.6） |
| 入口 `.js` | 是 | `lumen_plugin_source` 读文本，包成 Blob 后 `import()` | 必须 `.js` 结尾、存在、相对路径、不含 `..` 与 `:`、长度 ≤ 240 |
| `ui.css` | 否 | `lumen_plugin_style` | 超过 **256 KB** 视为没有样式，不报错 |
| `README.md` | 否 | 本地任何代码都不读 | 商店说明页读的是**仓库根**的 README，见 12.1 |
| `ui.js` | — | **不加载** | 当前版本没有这个入口，不要依赖 |
| 其它静态资源 | 否 | 没有对外暴露的路径 | 插件代码基于 Blob 运行，相对路径取不到同目录文件；图片请内联（data URI），见 2.3 |

入口的 `entry` 字段默认 `"index.js"`，只有想换文件名时才需要写。

### 2.3 禁止事项

- **不要用 `require` / `module.exports`**：入口按 ES 模块加载，只认 `export function init(host)`。
- **不要 `import` 相对路径的其它文件**：模块来自内存中的 Blob，没有可解析的相对基址，会直接加载失败。一个插件就是一个文件，需要拆分就自己拼成一份。
- **不要依赖 npm 包**：没有依赖安装步骤，也没有打包器。要么手写，要么内联。
- **不要用 `ui.js`**：见上表，当前版本不加载。
- **不要改宿主全局样式**：`ui.css` 是全局注入的（7.3），选择器必须自己加前缀。
- **不要为了等界面出现而轮询**：宿主自己会重挂（7.4），你只需要写幂等的挂载函数。
- **不要在模块顶层做重活**：顶层代码在 import 时就执行，抛错会算作加载失败并让插件被禁用。把初始化放进 `init`。

## 3 plugin.toml 字段

### 3.1 `[plugin]`

| 字段 | 类型 | 必填 | 默认 | 语义与校验 | 示例 |
| --- | --- | --- | --- | --- | --- |
| `id` | string | 是 | — | 插件唯一标识，同时是目录名。非空、≤ 64 字符、只能是 `a-z0-9._-`、不能是 `.` 或 `..` | `"eric8844.runner"` |
| `name` | string | 是 | — | 展示名，去空白后不能为空 | `"奔跑吧，角色"` |
| `version` | string | 是 | — | 必须**以数字开头**（建议语义化版本）；商店卡片直接显示 | `"1.1.0"` |
| `entry` | string | 否 | `"index.js"` | 入口相对路径。必须存在、`.js` 结尾、不含 `..`、不以 `/` 开头、不含 `:`、≤ 240 字符 | `"index.js"` |
| `author` | string | 否 | — | 作者署名，显示在插件卡片上 | `"Eric8844"` |
| `description` | string | 否 | — | 一句说明，显示在插件卡片上；可以写多句 | `"让主页的方块小人跑起来"` |
| `icon` | string | 否 | — | **宿主不认**：本地加载时被忽略；只有商店卡片读它，见 12.1 | `"icon.png"` |

`[plugin]` 段里出现未列出的键不会报错，会被忽略（TOML 反序列化不拒绝未知字段）。别指望它们生效。

### 3.2 `[extensions]`

三个字段都是字符串数组，缺省即空数组。

| 字段 | 类型 | 必填 | 语义与校验 | 示例 |
| --- | --- | --- | --- | --- |
| `hooks` | string[] | 否 | 声明要用的钩子。不在 `HOOKS` 白名单里的条目**被忽略**并在扫描报告里记一条说明；重复项去重 | `["app.startup", "app.routeChanged"]` |
| `ui` | string[] | 否 | 声明要用的界面锚点。不在 `MOUNTS` 白名单里的条目被忽略；重复项去重 | `["home.afterCards"]` |
| `services` | string[] | 否 | 声明要替换的服务名。必须非空、≤ 48 字符、只能是 `a-zA-Z0-9._-`；**统一转小写**后去重 | `["runner.step"]` |

需要说明的一点：`hooks` / `ui` 目前只是**声明与展示**（卡片上「N 个钩子 / N 处界面」由它们渲染）。宿主实际接入的是 `init` 返回的 `hooks` 与 `ui.mount`，不会拿清单去过滤。写全仍然有意义：它是插件能力的事前约定，也是商店与用户判断插件是否越界的依据。

### 3.3 完整示例

```toml
[plugin]
id = "demo.hello"
name = "示例插件"
version = "0.1.0"
entry = "index.js"
author = "你的名字"
description = "在主页加一张卡片，并在启动时打一行日志"

[extensions]
hooks = ["app.startup", "app.routeChanged"]
ui = ["home.afterCards"]
services = []
```

### 3.4 校验与容错行为

- 清单解析失败（缺必填字段、TOML 语法错、`id` 与目录名不一致、入口不合法）→ 插件被**禁用**并触发自愈重启，理由写进 `.disabled`。
- 单个字段不合法只影响该字段：`hooks` / `ui` 里的未知名字被丢弃，插件照常加载。
- 扫描按 `name` 小写排序决定加载顺序，进而决定 `dispatchHook` 时插件的执行先后。

## 4 `init(host)` 生命周期与返回值

### 4.1 装载顺序

```text
scan()                 Rust 扫描 plugins/，产出 PluginView 列表
  ↓
startPluginRuntime()   清掉上一轮（dispose + 清空锚点）
  ↓
loadPlugin(id)         读入口 → Blob → import() → 校验 init
  ↓
await init(host)       你的代码在这里跑；host 已可用
  ↓
收 hooks / ui / dispose → 注入 ui.css → 立即挂一次锚点
  ↓
app.startup 派发       所有插件装载完成后统一派发
  ↓
MutationObserver       之后页面重建，自动补挂
```

关键点：`init` 返回之前，宿主还没有注册任何钩子、也没有挂任何界面；`init` 里可以安全地调 `host.getMountPoint` 和 `host.addSettingsSection`，但要等宿主收回返回值后才会真正渲染。

### 4.2 返回值契约

```ts
interface PluginApi {
  hooks?: Record<string, HookHandler>;
  ui?: { mount?: Record<string, (el: HTMLElement, host: PluginHost) => void | Promise<void>> | (() => void | Promise<void>) };
  dispose?: () => void;
}

export function init(host: PluginHost): PluginApi | Promise<PluginApi>;
```

| 返回形态 | 宿主行为 |
| --- | --- |
| 返回对象 | 正常：注册 `hooks`、收集 `ui.mount`、记下 `dispose` |
| 返回 `undefined` / `null` | 视为 `{}`：插件加载成功，但什么都不做（卡片上显示 0 个钩子、0 处界面） |
| 返回非对象（字符串、数字、函数） | 判为 `init` 失败，插件被禁用并重启 |
| 返回 Promise | 会被 await；`init` 内可以 `await` 异步准备，抛错同样算失败 |
| `hooks[名字]` 不是函数 | 判为 `hook.registration` 失败：**整个插件被禁用**。要挂多个处理函数就注册多个键吗？不行，键是钩子名——同名想挂多个，用同一个键是覆盖，请在一个函数里依次做 |
| `hooks` 里出现未声明的钩子名 | 会被注册，但只有 6 个名字真的会被派发；其它名字永远不会被调用（无报错） |

`hooks` 的值支持返回 Promise（`async` 函数），宿主会 await。

### 4.3 `dispose` 时机

`dispose` 在以下场景被调用：

- 插件运行时要重来：重新扫描、启用或停用任意插件（宿主先 `disposePlugins()` 清空上一轮，再重新装载）
- 宿主逐个调用，**单个 `dispose` 抛错会被吞掉**，不影响其它插件

`dispose` 应该做的事：断开自己创建的 `MutationObserver`、清定时器、还原改动过的宿主 DOM（见 13.4 的 `clearStage`）、移除自己加到 `document` 上的监听。不要在这里做异步等待，它不会被 await。

### 4.4 错误传播

`init` 阶段的任何抛出（顶层代码、`init` 本身、返回 Promise 的 reject）都会走自愈通道，结果是**插件被禁用 + 启动器重启**，理由写进日志与 `.disabled`。开发期这意味着：一个手误就会让插件消失，改完要手动「重新启用」。所以先把最小骨架跑通，再往上加。

## 5 宿主 API

### 5.1 一览

| 方法 | 签名 | 同步性 | 用途 |
| --- | --- | --- | --- |
| `registerHook` | `(name, fn) => void` | 同步 | 注册钩子；一般在 `init` 返回值里用，不直接调 |
| `getMountPoint` | `(name) => HTMLElement` | 同步 | 拿到锚点容器，立刻可写 |
| `addSettingsSection` | `(spec) => void` | 同步 | 在设置页占一个整栏 |
| `invoke` | `(method, params?) => Promise` | 异步 | 借用宿主能力（导航、提示、启动等） |
| `log` | `(...args) => void` | 同步 | 打日志到开发者控制台 |

### 5.2 `registerHook(name, fn)`

```ts
registerHook(name: string, fn: (payload: any, next: () => Promise<any>) => any): void
```

- 同一个插件对同一个钩子注册多次会组成**链**，按注册顺序执行。
- `fn` 不是函数 → 直接判 `hook.registration` 失败（整插件禁用）。所以从配置里动态拼钩子时要自己先判断类型。
- 不校验名字；写了不存在的钩子名不会报错，只是永远不会被调用。

### 5.3 `getMountPoint(name)`

```ts
getMountPoint(name: string): HTMLElement
```

- 先按 `[data-mount="name"]` 找当前页面的锚点；找不到时**创建一个离屏占位容器**返回给你，等锚点出现后宿主会把里面的子节点整体搬过去。
- 因此它**永远返回一个元素，不会返回 `null`**（`host.d.ts` 里写的 `HTMLElement | null` 是保守声明，可以放心当非空用）。
- 占位容器带 `display: contents`，往里面加节点不会影响布局；但如果你在等锚点期间测量尺寸，拿到的是 0，正确做法是等 `remount` 之后（即挂载函数被重新调用时）再测量。
- 名字拼错不会有任何提示，内容永远不显示。锚点名请从 [EXTENSIONS.md](EXTENSIONS.md) 里抄。

### 5.4 `addSettingsSection(spec)`

```ts
addSettingsSection(spec: { id: string; label: string; mount: (el: HTMLElement) => void | Promise<void> }): void
```

- 效果：设置页左侧多出一个分区（`设置 → <label>`），点进去后右侧区域交给你的 `mount` 渲染。启动器把它当作「由插件提供，设置随插件一起保存」的一栏展示。
- 校验：`id` 必须匹配 `^[a-z0-9][a-z0-9._-]*$`（不区分大小写）、`label` 非空、`mount` 是函数、`id` 不能被别的插件占用；任一不满足即 `settings.section` 失败（整插件禁用）。
- `mount` 每次切到该分区都会被调用一次，元素是新的：先 `el.replaceChildren()` 再画，别假设里面是空的。
- 设置内容自己持久化（`localStorage` 即可，插件之间用前缀区分，参考 `nl.runner`）。

### 5.5 `invoke(method, params?)`

一个受控的白名单，当前支持 6 个方法：

| method | params | 返回 | 行为与限制 |
| --- | --- | --- | --- |
| `state.get` | 无 | `{ view, playing, theme: { accent }, versions: [{ id, mc, loader, ready }] }` | 只读快照；`view` 是当前页面 id，`playing` 是运行中的版本或 `null` |
| `nav.open` | `{ view }` | `true` | 只能去 `home` / `versions` / `install` / `progress` / `plugins` / `settings`，其它值 reject |
| `toast` | `{ text, kind? }` | `true` | 右上角提示。`text` 超过 140 字会被截断；`kind` 实际取值 `"ok"` / `"warn"` / `"bad"`，缺省 `"ok"` |
| `theme.set` | `{ accent }` | `true` | 只改强调色，必须是 `#rrggbb`，写错 reject；`dark` 参数被忽略 |
| `launch` | `{ id }` | `true` | 启动指定版本；`id` 必填 |
| `plugins.list` | 无 | `[{ id, name, version, enabled, hooks, ui }]` | 当前已安装插件概况 |

调用不存在的方法会 reject（`没有「x」这个方法`）。所以要用 `try/catch`，或者 `.catch(() => null)`：一次未捕获的 reject 会顺着钩子/挂载冒到自愈通道，代价是插件被禁用。

### 5.6 `log(...args)`

```ts
log(...args: unknown[]): void
```

- 当前实现只写开发者控制台的 `[plugin <id>]` 一行，**不写** `plugin.log`（那个文件只记自愈事件，见 10.4）。
- 参数个数不限，宿主用 `console.log("[" + "plugin " + id + "]", ...args)` 原样转出。
- 生产环境没有控制台可看时，用它留下的信息就丢了；需要留痕请自己写 `localStorage` 或界面。

### 5.7 关于 `host.id` / `host.name` / `host.version`

`host.d.ts` 声明了这三个只读字段，**运行时并没有**（`makeHost` 只挂了 5 个方法）。`host.id` 在插件里是 `undefined`，不会抛错但拿到的是空。需要标识时用自己的常量（`const PLUGIN_ID = "demo.hello"`），或从清单里读一次写死。

## 6 扩展点：钩子

### 6.1 责任链语义

```ts
type HookHandler = (payload: any, next: () => Promise<any>) => any | Promise<any>;
```

宿主派发一个钩子时：

1. 按插件加载顺序（`name` 小写排序）逐个插件处理；
2. 对每个插件，把它在该钩子上注册的函数按注册顺序串成链；
3. 每个函数拿到当前 `payload` 和 `next`；调 `next()` 继续，返回它的结果；
4. **返回值合并规则**：返回对象 → 用它替换当前 `payload`；返回其它类型（含 `undefined`）→ 沿用当前 `payload`；
5. 日志/界面类钩子的返回值被忽略，只有 `kernel.launchArgs` 的返回会被真正使用。

三条容易踩的规则：

- **想「改一个字段」必须返回整份 payload。** 返回 `{ jvm: [...] }` 会把 payload 整个替换成只有 `jvm` 的对象，后面的插件和你自己下游都会丢掉别的字段。
- **不调 `next()` 只影响你自己这个插件的后续函数**，不会打断别的插件；但你自己注册在后面的处理函数会被跳过。
- **单个插件的钩子抛错 → 该插件被禁用并触发重启**（`kind = "hook"`），宿主不会回滚你已经做的 DOM 改动，也不会重派发一次。

### 6.2 `app.startup`

| 项 | 内容 |
| --- | --- |
| 触发时机 | 所有插件装载完成之后，运行时启动的最后一步（`src/pluginRuntime.ts` 的 `startPluginRuntime`） |
| 载荷 | `{ startedAt: number }`，毫秒时间戳 |
| 返回值 | 忽略 |
| 用途 | 插件自检、按当前状态初始化界面、打印一次启动日志 |

```js
return {
  hooks: {
    "app.startup": (payload, next) => {
      host.log("启动于", payload.startedAt);
      apply();          // 把界面调整到当前设置
      return next();
    },
  },
};
```

### 6.3 `app.routeChanged`

| 项 | 内容 |
| --- | --- |
| 触发时机 | 每次切换页面之后（`src/main.ts` 的 `goto` 收尾处） |
| 载荷 | `{ view: string }`，当前页面 id |
| 返回值 | 忽略 |
| 用途 | 页面相关的刷新；钩子跑完宿主还会顺手补挂一次锚点 |

```js
"app.routeChanged": ({ view }, next) => {
  host.log("当前页面", view);   // home / versions / install / progress / plugins / settings
  return next();
},
```

注意：**没有 `previous` 字段**（`host.d.ts` 里声明了，实际没传）。需要「上一页」就自己记一个变量。

### 6.4 `ui.themeChanged`

| 项 | 内容 |
| --- | --- |
| 触发时机 | 外观设置改变时（主题、强调色） |
| 载荷 | `{ theme, accent }`（theme 为 "light" 或 "dark"） |
| 返回值 | 忽略 |
| 用途 | 按主题调整自己注入的样式或画布 |

主题的真实表现是 `<html data-theme="…">` 加上同名 CSS 变量覆盖，所以**优先只用变量**，大多数情况下不需要监听这个钩子。

### 6.5 `kernel.launchArgs`

这是唯一能改宿主行为的钩子。

| 项 | 内容 |
| --- | --- |
| 触发时机 | 用户点启动、真正拉起游戏之前 |
| 载荷 | `{ versionId: string, patch: { jvm: string[], game: string[], env: Record<string, string> } }` |
| 返回值 | 必须返回对象，宿主取 **`返回.patch`** 交给启动流程；返回没有 `patch` 的对象等于把补丁清空 |
| 用途 | 追加 JVM 参数、游戏参数、环境变量 |

```js
"kernel.launchArgs": (payload, next) => {
  const patch = payload.patch ?? { jvm: [], game: [], env: {} };
  return next().then((current) => ({
    ...current,
    patch: {
      ...current.patch,
      jvm: [...(current.patch?.jvm ?? []), "-Ddemo.plugin=1"],
    },
  }));
},
```

要点：

- 载荷里**没有** `mc` / `loader` / `javaMajor`（`host.d.ts` 的 `LaunchArgsPayload` 与实现不一致，见 6.8）。
- 想拿版本信息，用 `payload.versionId` 自己判断，或先 `host.invoke("state.get")`。
- 返回的 `patch` 会原样传给启动流程，宿主不做字段校验；写不存在的字段不会报错，只是没效果。

### 6.6 `kernel.afterLaunch`

| 项 | 内容 |
| --- | --- |
| 触发时机 | 启动指令发出之后（不等待游戏真正进入主界面） |
| 载荷 | `{ versionId: string }` |
| 返回值 | 忽略 |
| 用途 | 记录「刚刚启动了什么」、刷新界面状态 |

没有 `pid`；想知道游戏是否真的在跑，用 `state.get` 的 `playing`。

### 6.7 `kernel.gameExit`

| 项 | 内容 |
| --- | --- |
| 触发时机 | **当前版本不会触发**：常量表里有这个名字，但没有任何地方派发它 |
| 载荷 | 按常量表占位，实际收不到 |
| 返回值 | — |

写在清单里不会出错，但不要指望它被调用。需要感知退出，目前只能自己轮询 `state.get().playing`。

### 6.8 类型声明与当前实现的差异

`plugins/host.d.ts` 是给编辑器补全的，下面这些地方它比实现「更先进」，写代码时按右列来：

| 声明文件里写的 | 实际行为 |
| --- | --- |
| `app.startup` 载荷 `{ version, plugins }` | 只有 `{ startedAt }` |
| `app.routeChanged` 载荷 `{ view, previous }` | 只有 `{ view }` |
| `ui.themeChanged` 载荷 `{ dark, accent }` | `{ theme, accent }`（theme 为 "light" 或 "dark"） |
| `kernel.launchArgs` 载荷含 `mc` / `loader` / `javaMajor` | 只有 `{ versionId, patch }` |
| `kernel.launchArgs` 返回值是「只写要改的字段」 | 返回值整份替换载荷，必须回填 `patch` |
| `kernel.afterLaunch` 载荷 `{ id, pid }` | `{ versionId }` |
| `kernel.gameExit` 会触发 | 不派发 |
| `host.id` / `host.name` / `host.version` | 不存在，值为 `undefined` |
| `host.log(message, level)` 写入插件日志 | 只写控制台，参数不限 |
| `toast` 的 `kind: "info" / "success" / "warn" / "error"` | 实际是 `"ok" / "warn" / "bad"` |
| `theme.set` 支持 `dark` | 只支持 `accent` |
| `getMountPoint` 可能返回 `null` | 永不返回 `null` |
| `PluginServices` / `services` 可替换 | 未实现，见第 8 章 |

## 7 界面挂载点

### 7.1 清单

| 锚点名 | 所在页面 | 插入位置 | 当前状态 |
| --- | --- | --- | --- |
| `nav.footer` | 全站左侧导航 | 导航列表之后、页脚之前 | 可用 |
| `home.afterHero` | 主页 | 主视觉之后 | **页面上没有这个容器，不会挂上** |
| `home.afterCards` | 主页 | 三张入口卡之后 | 可用 |
| `versions.afterList` | 版本页 | 版本列表之后 | 可用 |
| `downloads.afterTabs` | 下载页 | 分区标签之后 | 可用 |
| `settings.afterGeneral` | 设置 → 通用 | 该分区末尾 | 可用 |
| `settings.afterGame` | 设置 → 游戏 | 该分区末尾 | 可用 |
| `settings.afterLook` | 设置 → 外观 | 该分区末尾 | 可用 |
| `settings.afterAccount` | 设置 → 账号 | 该分区末尾 | 可用 |

九个常量都真实存在于 `MOUNTS`，但 `home.afterHero` 在 `src/views.ts` 里没有对应的 `data-mount` 容器，所以往那里挂的内容永远不会出现。这是当前实现与规范清单之间唯一的缺口。

### 7.2 容器与样式约定

锚点容器本身是 `<div class="plug-mount" data-mount="…">`，样式为 `display: block; margin: 14px 0`；`empty` 时不占高度。为了让插件看起来像启动器的一部分：

- 主页 / 版本 / 下载这类列表型区域：给根节点加 `plug-card`（宿主已为 `.plug-mount .plug-card` 配好卡片底、描边、圆角、内边距）。
- 设置页：给根节点加 `set-card`，需要标题栏再配 `set-card-h` / `set-card-ic` / `set-card-t`（结构参考 `src/views.ts` 的 `setCard()`）。
- 排版只用 CSS 变量，别写死颜色，否则深色主题下会刺眼。

可用的 CSS 变量（`src/styles.css` 顶部定义，深色主题整体覆盖同名变量）：

| 变量 | 用途 | 浅色 | 深色 |
| --- | --- | --- | --- |
| `--bg` | 页面底色 | `#f4f3f0` | `#17191b` |
| `--surface` | 卡片底 | `#ffffff` | `#1e2124` |
| `--surface-2` | 次级底（表头、内嵌块） | `#faf9f7` | `#23272a` |
| `--surface-3` | 更深的填充 | `#eeebe5` | `#282d31` |
| `--ink` / `--ink-2` / `--ink-3` | 主 / 次 / 弱文本 | `#1a1b1d` / `#5a5f66` / `#8e939b` | `#e9eaec` / `#a9aeb5` / `#787e86` |
| `--line` / `--line-strong` | 描边 | `#e9e6e0` / `#d8d4cc` | `#2c3034` / `#3a3f44` |
| `--accent` / `--accent-soft` | 强调色 / 强调浅底 | `#1e7a58` / `#e7f2ed` | 随设置 / `#17322a` |
| `--danger` / `--danger-soft` / `--danger-ink` | 危险操作 | 见 `styles.css` | 见 `styles.css` |
| `--ok-soft` / `--ok-ink` / `--warn-soft` / `--warn-ink` | 状态色 | 见 `styles.css` | 见 `styles.css` |
| `--r-lg` / `--r-md` / `--r-sm` | 圆角 20 / 14 / 11 px | — | — |
| `--ease` | 统一缓动 `cubic-bezier(.2,0,0,1)` | — | — |

### 7.3 `ui.css` 的注入方式

`ui.css` 被读成文本后，作为 `<style data-plugin="<id>">` 追加到 `document.head`。这意味着：

- **它是全局样式**，没有作用域隔离。选择器必须带自己的前缀（示例见 13.3），不要命中 `.btn` / `.card` 这种通用类，更不要 `*`。
- 文件超过 256 KB 会**静默失效**（不报错、也不加载）。
- 停用或删除插件时样式标签会被清掉；改动 CSS 后需要「重新扫描」才会重新注入。

### 7.4 重挂与生命周期

宿主每次重建页面都会换掉整块 DOM，所以挂载函数会被反复调用：

- 挂载函数应做成**幂等**的：`el.replaceChildren()` 之后重新画，不要假设里面是空的，也不要靠「已经画过」来跳过。
- 宿主给锚点打 `data-plug-mounted="1"` 表示「挂过了」，页面重建后新锚点没有这个标记，`MutationObserver`（60 ms 防抖）会自动补挂。
- `ui.mount` 写成函数（而不是对象）时，宿主只在启动时调一次，传参被忽略，靠你自己 `host.getMountPoint` 找锚点；这种写法**不会**在页面重建后自动重挂，除非你像 `eric8844.runner` 那样自己观察 DOM。能用对象写法就用对象写法。
- 不要在挂载函数里 `await` 很久：宿主按顺序 await 每个挂载，慢挂载会拖住整个插件运行时。

## 8 服务替换（services）

| 项 | 现状 |
| --- | --- |
| 清单里声明 `services` | 可以，会通过校验、去重、小写化，并在插件卡片上显示为「替换 xxx」 |
| 插件返回 `services` | 不会被读取（`loadPlugin` 只收 `hooks` / `ui` / `dispose`） |
| 用服务名调用 | 不存在。`host.invoke` 只认 6 个内置方法，找不到就 reject |
| 结论 | **当前版本（0.1.3）不支持服务替换**，声明它只是事前约定 |

限制之所以写死，是因为服务解析需要宿主侧的路由与冲突策略（同名服务谁优先、热替换时旧实现如何退场），这些在 0.1.3 还没有实现。现在要扩展行为，走「钩子 + 挂载点 + `invoke`」这三条路：

- 想改变启动参数 → `kernel.launchArgs`
- 想加界面 → 挂载点 / `addSettingsSection`
- 想读状态、导航、提示 → `invoke`

## 9 权限与边界

### 9.1 能做什么

| 能力 | 是否可行 | 说明 |
| --- | --- | --- |
| 读写宿主 DOM | 可行 | 插件与宿主同上下文，可以改任何节点；这是能力也是风险 |
| 读写 `localStorage` | 可行 | 推荐用插件 id 前缀做命名空间 |
| 发网络请求 | 可行 | 普通 `fetch`；宿主不代理、不加签名 |
| 调用宿主能力 | 仅白名单 | `host.invoke` 的 6 个方法 |
| 读写插件自己目录的文件 | 不可行 | 没有文件系统接口，也没有暴露 asset 根地址 |
| 读写账号 / 令牌 | 不可行 | 插件 API 不提供；但同上下文意味着**能读宿主留在 DOM / localStorage 里的一切**，见 9.3 |

### 9.2 不能碰什么

- **账号与令牌**：没有 API；也不要试图从 DOM 里扒——这属于越界，商店审核会直接拒。
- **文件系统 / 进程 / 注册表**：Rust 侧只暴露 `lumen_plugin_*` 这组命令，插件拿不到任意命令调用。
- **启动器自身的资源与清单**：不要写 `plugins/` 以外的路径，不要改别的插件的目录。
- **别的主页状态**：不要用 monkey-patch 覆盖宿主的全局函数；页面重建后你的补丁会失效，而且很难排查。

### 9.3 信任模型与 UI 沙箱现状

当前**没有沙箱**：插件代码不是 iframe、不走 worker，与宿主共享同一个 `window`。也就是说：

- 插件能做宿主能做的所有前端操作，包括读取宿主渲染出来的账号信息。
- 唯一的技术约束是「你没有 API 直接拿到令牌/文件」，而不是「你拿不到」。
- 因此**安装插件 = 信任它的作者**，与浏览器扩展的信任模型一致。发布到商店时请把权限写清楚，用户也应据此判断。

如果将来引入沙箱，形态会是「插件只通过 `host` 与消息通道通信」，届时本文第 5、7 章会跟着改；在 0.1.3 上不要按沙箱假设写代码（例如指望 `document` 指向插件自己的文档）。

## 10 错误处理与自愈

### 10.1 出错环节

宿主把插件生命周期分成几段，任何一段抛错都带上衔级（`kind`）进自愈通道：

| kind | 触发场景 | 典型原因 |
| --- | --- | --- |
| `load` | 读入口 / 动态 import 失败 | 入口不存在、语法错、`import` 了相对路径、入口是空的 |
| `init` | 没有导出 `init`，或 `init` 抛错 / reject | 顶层代码就抛错、返回值不是对象 |
| `hook.registration` | `hooks` 里某项不是函数 | 配置拼错、传了数组 |
| `hook` | 某个钩子执行时抛错 | 空引用、`invoke` 未捕获的 reject |
| `mount` | 挂载函数抛错 | 锚点里取不到元素、`invoke` reject |
| `settings.section` | `addSettingsSection` 参数不合法或 id 冲突 | `id` 含非法字符、`label` 空 |
| `manifest` | 清单解析失败（Rust 侧） | TOML 语法错、缺必填字段、`id` 与目录名不一致 |

### 10.2 处理流程

```text
插件抛错
  → 前端 fail(id, kind, err)
  → core.pluginHeal(id, kind, message, stack)
  → Rust：判断熔断 → 写 .disabled → 计数 plugin-heal.json → 追加 plugin.log
  → 返回 { action, fused }
  → 前端：action = restart → 提示「已经停用，正在重启启动器」+ 400ms 后重启
          fused  → 提示「反复出错，已熔断：这次只记日志」
          disabled → 提示「停用标记没写进去，下次启动可能还会加载」
```

失败是**硬失败**：不做降级重试，直接禁用 + 重启。这样下一次启动不会再加载它，用户能正常用启动器。

### 10.3 熔断

- 窗口 **120 秒**（`FUSE_WINDOW_MS`），范围是**同一个插件 id**。
- 窗口内出现第二次及以后的自愈事件 → 只记日志（`fused: true`），不再写禁用标记、不再重启。
- 目的很直接：防止「重启 → 又加载 → 又崩」的死循环。
- 熔断只作用于自愈重启这一条路径；手动点「重新启用」不受它限制（但仍会先校验清单）。

### 10.4 日志

| 项 | 说明 |
| --- | --- |
| 位置 | 数据目录（Windows：`%APPDATA%\com.novalink.lumennext\`）下的 `plugin.log` |
| 格式 | JSON Lines，每行 `{ at, plugin, kind, message, stack, fused }` |
| 轮转 | 超过 **512 KB** 时整份改名为 `plugin.log.1`，新的从空开始 |
| 界面 | 「插件」页的「日志」标签读最近 12 条，含熔断标记；页脚给出完整路径 |
| 清空 | 日志页的「清空」按钮（`lumen_plugin_clear_log`） |
| 谁写进去 | 只有自愈事件（清单错误、加载、钩子、挂载失败）和启用/停用动作；`host.log` **不写**这里 |

### 10.5 如何自救

1. 打开「插件」页 → 看卡片上的红字理由，或切到「日志」看 `kind` 与 `message`。
2. 修代码。改完在插件页点「重新扫描」不会自动启用被停用的插件——必须先「重新启用」。
3. 「重新启用」会重新校验清单：清单还有错时会直接弹出失败原因，不会写禁用标记。
4. 想彻底清空痕迹：删除插件目录下的 `.disabled`（JSON，含 `reason` 与 `at`）与 `plugin-heal.json` 里的计数；界面上没有按钮，删除目录再装一次同样有效。
5. 如果已经进入熔断（反复出错），先让它安静下来：修好 → 重新启用 → 重扫，别在坏代码上连点。

### 10.6 清单错误

清单解析失败也会自愈，但走的是 Rust 侧：标记禁用 + 记 `manifest` 日志 + 场景返回 `restartRecommended`（前端弹「有插件没能加载，已经先停用」）。已经被禁用且清单坏掉的目录不会再每次扫描都记一遍日志，避免噪音。

## 11 本地开发与调试

### 11.1 脚手架

两种入口，产物不一样：

| 方式 | 命令 / 位置 | 产物 |
| --- | --- | --- |
| 命令行 | `cargo run --bin new-plugin -- <id>`（在 `src-tauri` 下；`--dir <目录>` 可改落点） | 写 `plugin.toml` / `index.js` / `ui.css`；id 已存在会拒绝；默认落 `%APPDATA%\com.novalink.lumennext\plugins` |
| 内置 | 「插件」页输入 id → 点「生成骨架」 | 同样三个文件的最小版本，走 `lumen_plugin_scaffold`，写完自动重扫 |

两者生成的骨架里有一处要注意：`new-plugin` 的入口用了 `host.state?.view`（宿主的 `host` 上没有 `state`，拿到 `undefined`，不抛错但也没信息），`lumen_plugin_scaffold` 的入口用了 `host.id`（同为 `undefined`）。当模板看待，别当 API 文档。

### 11.2 开发循环

```bash
# 前端热更新（浏览器里调界面，调试最方便）
pnpm dev

# 连 Tauri 外壳跑（更接近真实环境）
pnpm app:dev

# 只跑构建，确认类型与产物没问题
pnpm build
```

改了插件之后的重载路径：

- 改 `index.js` / `ui.css` / `plugin.toml` → 「插件」页点「**重新扫描**」。宿主会清掉上一轮（`dispose` + 清空锚点 + 移除样式）再重新装载，不需要重启应用。
- 改完想确认真的重新加载了：在入口里 `host.log` 一行带版本号的日志，控制台里应该出现新的一行。
- 插件被停用后重新扫描**不会**启用它，要单独点「重新启用」。

### 11.3 看日志与禁用状态

| 想知道什么 | 看哪里 |
| --- | --- |
| 自己的调试输出 | 开发者控制台，前缀 `[plugin <id>]` |
| 插件为什么被停用 | 插件卡片上的红字；日志页的 `kind` + `message`；`plugin.log` |
| 有哪些插件、是否启用 | 「插件」页卡片（`v版本`、`N 个钩子`、`N 处界面`、`已停用：理由`） |
| 日志完整路径 | 日志页页脚；或直接开数据目录下的 `plugin.log` |
| 禁用标记 | 插件目录里的 `.disabled`（JSON） |
| 想打开目录 | 卡片上的「文件夹」按钮（`lumen_plugin_open_folder`） |

### 11.4 建议

- 先只留 `app.startup` + 一个锚点，跑通再加钩子；每加一段就重扫一次，出错时范围小得多。
- 钩子里的 `invoke` 一律 `catch`，否则一次网络/参数错误就把插件送进禁用状态。
- 动宿主 DOM 前先记下改了什么，`dispose` 里改回去（参考 13.4）。
- 需要跨重载保留的状态放 `localStorage`，不要放模块变量——重载会重新 import，模块级变量会重置。

## 12 发布到商店

### 12.1 仓库要求

| 项 | 要求 |
| --- | --- |
| GitHub 仓库 | 公开仓库，并打上 topic `**novalink-plugin**`（商店只搜这个 topic） |
| 清单位置 | `plugin.toml` 在**仓库根**。商店按 `raw.githubusercontent.com/<repo>/HEAD/plugin.toml` 取元数据，取不到或解析失败就从列表里消失 |
| 说明页 | 仓库根的 `README.md`，商店详情页直接按 Markdown 渲染（读 HEAD / main / master，去 BOM、统一换行） |
| 默认分支 | 必须是 `main` 或 `master`（安装走 `codeload.github.com/<repo>/zip/refs/heads/{main,master}`） |
| 源码布局 | 清单在根时，入口与 `ui.css` 也放根；也允许整个插件装在一层子目录里（安装时会递归找 `plugin.toml`） |
| 图标 | 商店卡片读 `plugin.toml` 里 `[plugin].icon`（本地宿主不读），建议相对路径指向仓库内图片 |

### 12.2 版本号

- 必须**以数字开头**，建议 `主.次.修`；宿主不校验语义化，但商店按版本号展示与升级。
- 每次发布请递增 `version`：用户看到的是版本号，不递增会让人以为没更新。
- `id` 一旦发布就别改：它是安装目录名，改了等于新插件，旧目录会留下。

### 12.3 zip 布局

用户也可以从本地 zip 导入（`lumen_plugin_import`），结构与仓库一致即可：

```text
demo.hello.zip
  plugin.toml         ← 根，或唯一的一层子目录里（如 demo.hello-main/plugin.toml）
  index.js
  ui.css
  README.md
```

解包时会拒绝 `..` 与绝对路径，识别到清单后装到 `plugins/<id>/`；同名目录会被整份覆盖。

### 12.4 上架检查清单

- [ ] 仓库打了 `novalink-plugin` topic，`plugin.toml` 在根
- [ ] `id` 与目录/仓库名无冲突，`version` 已递增且以数字开头
- [ ] 入口是 ES 模块、单文件、无 `require`、无相对 `import`
- [ ] `[extensions]` 只声明真实用到的钩子与锚点，`services` 留空
- [ ] `README.md` 里有：能做什么、怎么用、权限（改了哪些界面/钩子/是否联网）
- [ ] 本地从零装一遍：删掉目录 → 商店安装 → 不重启即可用
- [ ] 出错时的表现可接受：日志里有清楚的 `message`，不会让启动器崩溃
- [ ] `ui.css` 全部选择器带前缀，深色主题下检查过

## 13 完整示例：奔跑吧，角色

`eric8844.runner` 是一个真实插件（清单、入口 251 行、样式 6.5 KB），把主页上的方块小人做成会跑的小人，并在设置页加一整栏。它覆盖了本文的大部分概念，下面只摘关键段。

### 13.1 清单

```toml
[plugin]
id = "eric8844.runner"
name = "奔跑吧，角色"
version = "1.1.0"
author = "Eric8844"
description = "让主页上的方块小人跑起来：默认是游戏里那种四肢前后摆的跑法，也可以换成生动奔跑。设置 → 奔跑里可以开开关、挑跑法、调快慢。"

[extensions]
hooks = ["app.startup", "app.routeChanged"]
ui = []
services = []
```

注意 `ui = []`：它没有用锚点，而是走 `addSettingsSection` 在设置页占一栏。清单里空着是诚实的写法，宿主不会因此拒绝任何东西。

### 13.2 入口与扩展点对应

```js
/// <reference path="../host.d.ts" />

const STORE_KEY = "nl.runner";

export async function init(host) {
  state = load();                                   // ① 同步读设置（localStorage + try/catch）
  host.log(`奔跑吧，角色：${state.on ? "开" : "关"}`);

  watcher = new MutationObserver(() => { /* 80ms 防抖后 apply() */ });
  watcher.observe(document.body, { childList: true, subtree: true });   // ② 主页重建就重贴
  apply();

  return {
    hooks: {
      // ③ 两个钩子都只是「再贴一次」，然后把链交下去
      "app.startup": (_payload, next) => { apply(); return next(); },
      "app.routeChanged": (_payload, next) => { apply(); return next(); },
    },
    ui: {
      // ④ 单函数形式的 ui.mount：宿主只调一次，锚点自己找
      mount() {
        host.addSettingsSection({ id: "runner", label: "奔跑", mount: (el) => buildSection(host, el) });
      },
    },
    // ⑤ 卸载时把改过的宿主节点还原、断开观察、清定时器
    dispose() {
      watcher?.disconnect();
      watcher = null;
      if (pending) window.clearTimeout(pending);
      clearStage();
    },
  };
}
```

| 段落 | 对应扩展点 / API | 说明 |
| --- | --- | --- |
| ① `load()` | 无 | 插件自带持久化，不碰宿主设置 |
| ② `MutationObserver` | 无 | 因为 `ui.mount` 是函数形式，宿主不会替它重挂，所以自己盯着 |
| ③ 两个钩子 | `app.startup` / `app.routeChanged` | 钩子里只做「同步界面」，耗时逻辑不放这里 |
| ④ `addSettingsSection` | 宿主 API 5.4 | 设置页新增「奔跑」一栏，内容是开关 + 跑法 + 快慢 |
| ⑤ `dispose` | 生命周期 4.3 | 还原 `.avatar-stage` 上的 `data-nl-runner*` 与 `--nl-runner-step` |

### 13.3 样式

它的 `ui.css` 共 6.5 KB，主体是针对 `.avatar-stage` 的部件动画；下面只留与本例相关的几段（节选，省略号表示省略了无关声明）。

```css
/* 前缀 nl-runner- 与 data-nl-runner，避免命中宿主样式 */
.avatar-stage[data-nl-runner="on"] {
  --nl-runner-step: 0.62s;
}

.nl-runner-section { display: flex; flex-direction: column; gap: 10px; }

.nl-runner-switch {
  width: 40px; height: 22px; border-radius: 999px;
  background: var(--surface-3); border: 1px solid var(--line);
  transition: background .24s var(--ease), border-color .24s var(--ease);
}
.nl-runner-switch.is-on { background: var(--accent); border-color: var(--accent); }
```

整套样式只依赖宿主变量（`--surface-3`、`--line`、`--accent`、`--ease`），所以主题切换、强调色改变都不用额外处理。

### 13.4 值得学的三件事

1. **改宿主 DOM 必须能还原。** 它只改 `.avatar-stage` 上的 `data-*` 与一个 CSS 变量，`dispose` 里逐个删掉（`clearStage`）；不往里加节点，也就不会和宿主的重绘打架。
2. **函数形式的 `ui.mount` 要自己负责重挂。** 它用 `MutationObserver` 观察 `document.body`，80 ms 防抖后再贴——这是对象写法不需要做、但更灵活时不得不做的工作。
3. **设置自己存。** `load` / `save` 都是 `try/catch` + 默认值，`localStorage` 不可用时退回默认而不是抛错，插件永远不会因为存不了设置而崩掉。

## 14 常见问题

### 14.1 `init` 没被执行

按顺序排查：

1. 目录名和 `id` 是否完全一致（含大小写）？
2. 入口文件名是否等于 `entry`（默认 `index.js`），后缀是否 `.js`？
3. 文件里是 `export function init(host)` 吗？`module.exports` / `export default` 都不行。
4. 顶层有没有 `import` 相对路径或 `require`？这会让 import 阶段就失败（`kind = "load"`）。
5. 插件是不是已经被停用（卡片红字）？日志页会有 `init` 或 `load` 的原因是更好线索。

### 14.2 界面不出现

1. 锚点名是否拼错？从第 7.1 的表里抄。
2. 是不是挂到了 `home.afterHero`？那个锚点在页面上不存在。
3. 挂载函数是不是抛错了？看日志 `kind = "mount"`。
4. 是不是 `ui.mount` 用了函数形式、又没自己重挂？函数形式只在启动时跑一次，之后页面重建就没了。
5. 用的容器是不是 `display: none` 或零高度？`plug-mount:empty` 不占位，但内容写入后被宿主清空会重新变空。

### 14.3 钩子没被调用

1. 名字拼错（`kernel.afterLaunch` 不是 `kernel.afterlaunch`）。
2. 是不是 `kernel.gameExit`？当前版本不派发。
3. 是不是在 `hooks` 里挂了数组或非函数？那会让整个插件注册失败。
4. 你把钩子写在 `init` 外面、或者注册在 `return` 之后——宿主只收 `init` 的返回值。
5. 插件被停用了，自然也不会被调用。

### 14.4 插件被禁用了怎么办

看日志页的 `kind` 与 `message` → 修代码 → 点「重新启用」（会重新校验清单）→ 再「重新扫描」。被熔断时先让它停下来，别在坏代码上连点；`.disabled` 文件里写的是停用理由，可以对照确认。

### 14.5 `invoke` 报「没有这个方法」

`host.invoke` 只支持 6 个内置方法（5.5）。想调用不存在的服务不会成功，也不会被转发到别处；这是设计上的白名单，不是 bug。

### 14.6 `services` 声明了没反应

当前版本不支持服务替换（第 8 章）。声明只影响卡片展示，不会有运行效果。

### 14.7 样式不生效

1. `ui.css` 是否超过 256 KB（超了会被静默忽略）？
2. 改完是否重新扫描？样式只在装载时注入。
3. 选择器是否太通用、被宿主样式盖住？加前缀或用更高特异性。
4. 深色主题下用了写死的浅色？换成 CSS 变量。

### 14.8 插件能读游戏日志/账号吗

不能。没有文件系统与进程接口；账号方面只有 `state.get` 的版本视图，没有令牌。同时注意 9.3：插件与宿主同上下文，技术上能读页面上的东西，所以**安装即信任**，写插件时不要把宿主不该暴露的内容顺手读走。
