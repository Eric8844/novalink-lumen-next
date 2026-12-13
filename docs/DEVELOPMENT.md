# 开发与构建

给想自己编译、改一份或者提 PR 的同学。

## 环境

| 需要 | 版本 |
| --- | --- |
| Node.js | 20 以上 |
| pnpm | 9 以上 |
| Rust | stable（含 `rustup`） |
| Visual Studio Build Tools | 含 C++ 桌面开发 |
| WebView2 | Windows 10 一般已有 |

## 跑起来

```bash
pnpm install
pnpm dev          # 只跑界面，浏览器里看效果（数据是模拟的）
pnpm tauri dev    # 跑真正的桌面窗口
```

## 打包

```bash
pnpm tauri build
```

产物在 `src-tauri/target/release/bundle/`：`nsis/*.exe` 是安装包。打包前先关掉正在运行的启动器，否则会报文件占用。

## 目录

```
src/            界面（TypeScript，无框架）
  views.ts      各页面的 DOM 结构
  main.ts       事件、状态、渲染
  core.ts       与内核的桥（MockCore / TauriCore 两套）
  styles.css    一套设计变量与全部样式
src-tauri/      Rust 内核
  src/lib.rs    Tauri 命令入口
  src/*.rs      下载、安装、启动、账号、插件、进度……
examples/       插件示例
docs/           截图
PLUGIN_SPEC.md  插件规范
EXTENSIONS.md   扩展点清单
```

## 数据放在哪

默认在启动器目录下（便携模式）：

```
userdata/       设置、账号、背景、播放列表
resources/      下载的模组、材质包、光影
gamedir/        游戏本体、存档
```

也可以把游戏目录指到别处，设置里有开关。

## 测试

```bash
pnpm exec tsc --noEmit         # 类型检查
cargo test --release --lib     # 内核测试
node scripts/e2e.mjs           # 界面端到端（需要 pnpm dev 在跑）
```

## 发布

1. 改版本号：`package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/update.ts` 的 `VERSION_NOTES`
2. `pnpm tauri build`
3. `scripts/publish-release.ps1`（GitHub API 建 release 并上传安装包）
