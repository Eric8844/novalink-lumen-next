# 扩展点速查表

本页是 NovaLink Lumen 扩展点的索引：**6 个钩子 + 9 个界面锚点**，与 `src-tauri/src/plugin/mod.rs` 中的 `HOOKS` / `MOUNTS` 常量逐字一致。

- 规则、生命周期、错误处理、发布流程见 [PLUGIN_SPEC.md](PLUGIN_SPEC.md)；本页只列「叫什么、什么时候来、给什么、怎么用」。
- 命名统一为点分小写 camelCase（`app.startup`、`settings.afterGeneral`）。名字里的大小写是有意义的，`kernel.afterlaunch` 不会被调用。
- 钩子名写错：注册成功但永不触发；锚点名写错：挂载成功但内容永不显示；两者都不会报错。

## 1 总表

### 1.1 总表（6 个钩子 + 9 个锚点，另附 service 现状）

| 类型 | 名称 | 触发时机 | 入参 | 返回值语义 |
| --- | --- | --- | --- | --- |
| hook | `app.startup` | 所有插件装载完成、运行时启动收尾 | `{ startedAt }` | 忽略 |
| hook | `app.routeChanged` | 每次切换页面之后 | `{ view }` | 忽略 |
| hook | `ui.themeChanged` | 主题或强调色改变 | `{ theme, accent }` | 忽略 |
| hook | `kernel.launchArgs` | 点启动、拉起游戏之前 | `{ versionId, patch }` | **有效**：返回对象的 `patch` 交给启动流程 |
| hook | `kernel.afterLaunch` | 启动指令发出之后 | `{ versionId }` | 忽略 |
| hook | `kernel.gameExit` | **当前版本不派发** | — | — |
| mount | `nav.footer` | 左侧导航渲染后（每次重建都算） | 容器 `el`、`host` | 忽略 |
| mount | `home.afterHero` | 同上（**当前无容器，不会挂上**） | 容器 `el`、`host` | 忽略 |
| mount | `home.afterCards` | 同上 | 容器 `el`、`host` | 忽略 |
| mount | `versions.afterList` | 同上 | 容器 `el`、`host` | 忽略 |
| mount | `downloads.afterTabs` | 同上 | 容器 `el`、`host` | 忽略 |
| mount | `settings.afterGeneral` | 切到「通用」分区后 | 容器 `el`、`host` | 忽略 |
| mount | `settings.afterGame` | 切到「游戏」分区后 | 容器 `el`、`host` | 忽略 |
| mount | `settings.afterLook` | 切到「外观」分区后 | 容器 `el`、`host` | 忽略 |
| mount | `settings.afterAccount` | 切到「账号」分区后 | 容器 `el`、`host` | 忽略 |
| service | 插件自定义名（≤ 48 字符，`a-zA-Z0-9._-`） | **当前不解析、不替换** | — | — |

### 1.2 锚点位置速查

| 名称 | 页面 | 插入位置 | 状态 |
| --- | --- | --- | --- |
| `nav.footer` | 全站左侧导航 | 导航列表之后、页脚之前 | 可用 |
| `home.afterHero` | 主页 | 主视觉区之后 | **无容器** |
| `home.afterCards` | 主页 | 三张入口卡之后 | 可用 |
| `versions.afterList` | 版本页 | 版本列表之后 | 可用 |
| `downloads.afterTabs` | 下载页 | 分区标签之后 | 可用 |
| `settings.afterGeneral` | 设置 → 通用 | 分区末尾 | 可用 |
| `settings.afterGame` | 设置 → 游戏 | 分区末尾 | 可用 |
| `settings.afterLook` | 设置 → 外观 | 分区末尾 | 可用 |
| `settings.afterAccount` | 设置 → 账号 | 分区末尾 | 可用 |

## 2 钩子

每个钩子的统一签名：

```ts
type HookHandler = (payload: Payload, next: () => Promise<Payload>) => Payload | void | Promise<Payload | void>;
```

返回**对象**会替换后续插件看到的载荷；返回其它类型则沿用当前载荷。想「只改一个字段」也要返回整份对象。

### 2.1 `app.startup`

- **触发点**：`src/pluginRuntime.ts` 的 `startPluginRuntime` 收尾，所有插件 `init` 完成、锚点观察器启动之后
- **载荷**：`{ startedAt: number }`（毫秒时间戳）
- **返回**：忽略
- **用途**：自检一次、按存储里的设置同步界面、打一行启动日志

```js
export function init(host) {
  return {
    hooks: {
      "app.startup": (payload, next) => {
        host.log("启动于", payload.startedAt);
        document.documentElement.dataset.demoReady = "1";
        return next();
      },
    },
  };
}
```

注意：此时页面已经渲染过一次，锚点可能还没进 DOM（切到别的页才会出现）；要操作界面请用挂载点或 `getMountPoint` 的占位容器，不要假设某个节点一定在。

### 2.2 `app.routeChanged`

- **触发点**：`src/main.ts` 的 `goto` 收尾处，页面内容替换之后
- **载荷**：`{ view: string }`，取值 `home` / `versions` / `install` / `progress` / `plugins` / `settings`
- **返回**：忽略
- **用途**：按页面刷新自己的界面

```js
"app.routeChanged": ({ view }, next) => {
  if (view === "home") document.documentElement.dataset.demoHome = "1";
  return next();
},
```

注意：**没有 `previous` 字段**。需要「从哪来」就自己存上一次的 `view`。钩子跑完之后宿主还会补挂一次锚点，所以在这里挂界面不算晚。

### 2.3 `ui.themeChanged`

- **触发点**：`src/main.ts` 修改外观设置（主题 / 强调色）处
- **载荷**：`{ theme: "light" | "dark", accent: string }`
- **返回**：忽略
- **用途**：需要跟随主题改变的非 CSS 内容（canvas、内联 SVG、图片源）

```js
"ui.themeChanged": ({ theme, accent }, next) => {
  const canvas = document.querySelector("canvas#demo");
  if (canvas) canvas.dataset.theme = theme;
  host.log("主题", theme, accent);
  return next();
},
```

注意：主题是靠 `<html data-theme="dark">` + 同名 CSS 变量覆盖实现的，纯 CSS 的场景根本不用接这个钩子。载荷里没有 `dark` 布尔值。

### 2.4 `kernel.launchArgs`

- **触发点**：`src/main.ts` 点启动后，`core.launch(id, patch)` 之前
- **载荷**：`{ versionId: string, patch: { jvm: string[], game: string[], env: Record<string, string> } }`
- **返回**：**宿主取返回值的 `.patch`**；返回值里没有 `patch` 就等于清空补丁
- **用途**：追加 JVM 参数、游戏参数、环境变量

```js
"kernel.launchArgs": (payload, next) => {
  return next().then((current) => {
    const patch = current.patch ?? { jvm: [], game: [], env: {} };
    return {
      ...current,
      patch: {
        ...patch,
        jvm: [...patch.jvm, "-Ddemo.mod=true"],
        env: { ...patch.env, DEMO_PLUGIN: "1" },
      },
    };
  });
},
```

注意：

- 这是**唯一**会影响宿主行为的钩子，也最容易写坏：不返回对象、或返回了没有 `patch` 的对象，补丁就丢了（不会报错）。
- 载荷里**没有** `mc` / `loader` / `javaMajor`；需要版本信息用 `payload.versionId` 或 `await host.invoke("state.get")`。
- 多个插件串起来时，每个插件都会收到前一个插件改过的 `patch`，所以务必基于 `current.patch` 追加而不是覆盖。

### 2.5 `kernel.afterLaunch`

- **触发点**：`src/main.ts` 启动指令发出之后（不等待游戏真正起来）
- **载荷**：`{ versionId: string }`
- **返回**：忽略
- **用途**：记录最近一次启动、刷新自己的界面状态

```js
"kernel.afterLaunch": ({ versionId }, next) => {
  window.localStorage.setItem("demo.lastLaunch", versionId);
  return next();
},
```

注意：没有 `pid`；「是否真的在运行」用 `state.get` 的 `playing` 判断。启动失败也可能已经走到了这里（它只表示指令已发出）。

### 2.6 `kernel.gameExit`

- **现状**：常量表里有名字，但 `src/` 中没有任何 `dispatchHook("kernel.gameExit")` 调用，**注册了也不会被触发**
- **用途**：占位；需要感知退出目前只能轮询 `host.invoke("state.get")` 的 `playing`

```js
// 写了不会报错，但当前不会执行；别把关键逻辑放这里
"kernel.gameExit": (payload, next) => next(),
```

## 3 界面锚点

统一用法（对象写法，推荐）：锚点名作为 `ui.mount` 的键，函数收到容器，可以直接写。

```js
return {
  ui: {
    mount: {
      "home.afterCards": (el, host) => {
        el.replaceChildren();
        const card = document.createElement("div");
        card.className = "plug-card";     // 宿主给 .plug-mount .plug-card 配好了卡片样式
        card.textContent = "来自 demo 插件";
        el.appendChild(card);
      },
    },
  },
};
```

容器约定：`<div class="plug-mount" data-mount="锚点名">`，`display: block; margin: 14px 0;`，`empty` 时不占高度；页面重建后容器是新的，宿主会自动再调一次你的挂载函数（见 PLUGIN_SPEC.md 7.4）。

### 3.1 `nav.footer`

- **位置**：左侧导航栏（`.rail`）里，导航项列表之后、页脚（`rail-foot`）之前——`src/views.ts:253`
- **容器宽度**：侧栏宽度，内容应与导航项风格一致（小字号、整行）
- **示例**

```js
mount: {
  "nav.footer": (el) => {
    el.innerHTML = "";
    const note = document.createElement("div");
    note.className = "plug-card";
    note.style.fontSize = "12px";
    note.textContent = "demo 插件正在运行";
    el.appendChild(note);
  },
},
```

- **注意**：全站常驻，每次换页都会重建；内容别太高，否则挤压导航。

### 3.2 `home.afterHero`

- **位置**：主页主视觉区（`.home-stage`：问候、版本选择、人物模型、启动按钮那一整块）之后——**但当前 `src/views.ts` 里没有对应容器**
- **状态**：常量存在、页面缺锚点，挂这里的内容不会出现；等实现补上容器才会生效
- **示例**（写法对，但当前版本看不到效果）

```js
mount: {
  "home.afterHero": (el) => { el.textContent = "（当前版本不会显示）"; },
},
```

- **注意**：需要「主页靠上」的位置，暂时用 `home.afterCards`。

### 3.3 `home.afterCards`

- **位置**：主页三张入口卡片（`.home-foot`）之后——`src/views.ts:356`
- **容器宽度**：内容区整宽，适合卡片、横幅、快捷操作
- **示例**

```js
mount: {
  "home.afterCards": (el) => {
    el.replaceChildren();
    const row = document.createElement("div");
    row.className = "plug-card";
    row.textContent = "欢迎回来";
    el.appendChild(row);
  },
},
```

- **注意**：主页是最频繁重建的页面，挂载函数必须幂等（先清空再画）。

### 3.4 `versions.afterList`

- **位置**：版本页版本列表之后——`src/views.ts:284`
- **容器宽度**：内容区整宽；列表下方，适合放统计、批量操作、提示
- **示例**

```js
mount: {
  "versions.afterList": (el) => {
    el.replaceChildren();
    const tip = document.createElement("p");
    tip.style.color = "var(--ink-2)";
    tip.textContent = "安装的版本由你管理，插件只读不写。";
    el.appendChild(tip);
  },
},
```

- **注意**：版本列表会在安装/删除后重绘，锚点跟着重建，挂载会被再次调用。

### 3.5 `downloads.afterTabs`

- **位置**：下载页分区标签之后——`src/views.ts:796`
- **容器宽度**：内容区整宽
- **示例**

```js
mount: {
  "downloads.afterTabs": (el) => {
    el.replaceChildren();
    el.appendChild(Object.assign(document.createElement("div"), {
      className: "plug-card",
      textContent: "下载源由插件补充说明",
    }));
  },
},
```

- **注意**：下载页的分区会切换，标签区域重建后同样会重新挂载。

### 3.6 `settings.afterGeneral`

- **位置**：设置 →「通用」分区最后一张卡片之后——`src/views.ts:1152`
- **容器宽度**：设置卡片列的整宽，建议用 `set-card` 风格
- **示例**

```js
mount: {
  "settings.afterGeneral": (el) => {
    el.replaceChildren();
    const card = document.createElement("section");
    card.className = "set-card";
    card.innerHTML = '<header class="set-card-h"><b>demo 设置</b></header><div style="padding:14px 16px">示例内容</div>';
    el.appendChild(card);
  },
},
```

- **注意**：更正式的「独立设置分区」请用 `host.addSettingsSection`（PLUGIN_SPEC.md 5.4），锚点适合放进已有分区。

### 3.7 `settings.afterGame`

- **位置**：设置 →「游戏」分区末尾——`src/views.ts:1133`
- **示例**：同上，把 `data-mount` 换成 `settings.afterGame`；适合放「启动参数预览」「版本隔离提示」这类与游戏目录相关的内容
- **注意**：只在用户停在「游戏」分区时存在，切到别的分区会被回收。

### 3.8 `settings.afterLook`

- **位置**：设置 →「外观」分区末尾——`src/views.ts:1140`
- **示例**：同上；适合放主题相关的额外选项（自定义强调色预设之类）
- **注意**：改主题后页面会重绘，锚点重建 → 你的挂载函数会被再次调用，状态从 `localStorage` 读即可。

### 3.9 `settings.afterAccount`

- **位置**：设置 →「账号」分区末尾——`src/views.ts:1146`
- **示例**：同上
- **注意**：**不要**在这里读取或展示任何账号凭据；插件 API 也不提供令牌（PLUGIN_SPEC.md 9.2）。

## 4 一致性自检

| 检查项 | 结果 |
| --- | --- |
| 钩子数量与字符串 | `HOOKS` 6 项，本页 6 项，逐字一致 |
| 锚点数量与字符串 | `MOUNTS` 9 项，本页 9 项，逐字一致 |
| 页面里真实存在的锚点容器 | 8 / 9（缺 `home.afterHero`，见 3.2） |
| 会被真实派发的钩子 | 5 / 6（`kernel.gameExit` 未派发，见 2.6） |
| 可替换服务 | 0（未实现，见 1.3） |

`plugins/host.d.ts` 里对若干载荷的描述与实现不同（例如它声明 `app.startup` 带 `version` / `plugins`、`kernel.afterLaunch` 带 `pid`），差异清单在 PLUGIN_SPEC.md 6.8，以本页与源码为准。
