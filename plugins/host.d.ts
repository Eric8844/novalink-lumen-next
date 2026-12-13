/**
 * NovaLink Lumen Next 插件 API 类型声明。
 *
 * 这是一个全局声明文件：在插件入口顶部写
 *
 *   /// <reference path="../../../plugins/host.d.ts" />
 *
 * 之后，JSDoc 里就能直接写 `@param {PluginHost} host`，编辑器会给出补全和类型检查。
 * 运行时不存在这个文件，也不需要 import 它。
 *
 * 这里只描述插件作者能看到的面；宿主内部结构、私有字段与实现细节不在声明范围内。
 */

/** 日志级别，默认 `"info"`。 */
type LogLevel = "info" | "warn" | "error";

/** 宿主支持的钩子名。名字区分大小写，全部 camelCase。 */
type HookName =
  | "app.startup"
  | "app.routeChanged"
  | "ui.themeChanged"
  | "kernel.launchArgs"
  | "kernel.afterLaunch"
  | "kernel.gameExit";

/** 宿主提供的界面锚点。锚点由启动器决定，插件不能自己创建。 */
type MountPoint =
  | "home.afterHero"
  | "home.afterCards"
  | "versions.afterList"
  | "downloads.afterTabs"
  | "settings.afterGeneral"
  | "settings.afterGame"
  | "settings.afterLook"
  | "settings.afterAccount"
  | "nav.footer";

/** 启动参数钩子的载荷：宿主已经组装好、但尚未交给进程的那一份。 */
interface LaunchArgsPayload {
  /** 版本 id。 */
  id: string;
  /** Minecraft 版本号，例如 `"1.21.4"`。 */
  mc: string;
  /** 加载器标识，例如 `"vanilla"`、`"fabric"`、`"forge"`。 */
  loader: string;
  /** 选中的 Java 主版本号，例如 `17`、`21`。 */
  javaMajor: number;
  /** 已组装的 JVM 参数。 */
  jvm: string[];
  /** 已组装的游戏参数。 */
  game: string[];
  /** 追加给游戏进程的环境变量。 */
  env: Record<string, string>;
}

/**
 * `kernel.launchArgs` 的返回值：只写要改的字段。
 * `jvm` / `game` 是整组替换，不是增量追加。
 */
interface LaunchArgsPatch {
  jvm?: string[];
  game?: string[];
  env?: Record<string, string>;
}

/** 每个钩子收到的载荷。字段含义见 EXTENSIONS.md。 */
interface HookPayloads {
  "app.startup": {
    /** 启动器版本，例如 `"0.1.2"`。 */
    version: string;
    /** 本次成功加载的插件 id 列表。 */
    plugins: string[];
  };
  "app.routeChanged": {
    /** 新页面的标识，例如 `home`、`versions`、`install`、`settings`。 */
    view: string;
    /** 上一个页面；启动后的第一次切换为 `null`。 */
    previous: string | null;
  };
  "ui.themeChanged": {
    /** 是否处于深色主题。 */
    dark: boolean;
    /** 当前强调色，CSS 颜色字符串。 */
    accent: string;
  };
  "kernel.launchArgs": LaunchArgsPayload;
  "kernel.afterLaunch": {
    /** 版本 id。 */
    id: string;
    /** 游戏进程 pid。 */
    pid: number;
  };
  "kernel.gameExit": {
    /** 版本 id。 */
    id: string;
    /** 退出码；进程被强制结束或拿不到退出码时为 `null`。 */
    code: number | null;
  };
}

/** 每个钩子的返回值；只有 `kernel.launchArgs` 允许返回补丁。 */
type HookResult<Name extends HookName> = Name extends "kernel.launchArgs"
  ? void | LaunchArgsPatch
  : void;

/**
 * 责任链的下一环。
 * 必须调用 `next()` 才会把控制权交给下一个插件；它返回的是下游结果。
 */
type HookNext<Name extends HookName> = () => Promise<HookResult<Name>>;

/** 钩子处理函数。可以同步返回，也可以返回 Promise。 */
type HookHandler<Name extends HookName> = (
  payload: HookPayloads[Name],
  next: HookNext<Name>,
) => HookResult<Name> | Promise<HookResult<Name>>;

/** 插件可以回填的钩子集合；只写自己用到的。 */
type PluginHooks = {
  [Name in HookName]?: HookHandler<Name>;
};

/** 界面挂载函数。锚点可能不在当前页面，`getMountPoint` 会返回 `null`。 */
interface PluginUi {
  /**
   * 宿主在锚点可用时调用。页面切换后可能被再次调用，
   * 因此实现必须幂等：先查自己的节点是否已存在，再决定创建还是复用。
   */
  mount(): void | Promise<void>;
}

/** 服务处理函数。参数与返回值由服务约定决定。 */
type ServiceHandler<Payload = any, Result = any> = (
  payload: Payload,
) => Result | Promise<Result>;

/** 插件声明的服务集合；键名会被宿主统一成小写。 */
type PluginServices = Record<string, ServiceHandler>;

/** `init` 的返回值，四个字段都可以省略。 */
interface PluginApi {
  /** 钩子实现；等价于逐个调用 `host.registerHook`。 */
  hooks?: PluginHooks;
  /** 界面挂载；只有清单 `[extensions] ui` 里声明的锚点会被接入。 */
  ui?: PluginUi;
  /** 服务实现；只有清单 `[extensions] services` 里声明的名字会被注册。 */
  services?: PluginServices;
  /** 停用、重载或正常退出时的清理回调。 */
  dispose?(): void | Promise<void>;
}

/** 插件入口模块必须导出的形状。 */
interface PluginModule {
  /**
   * 插件被加载时调用一次。可以同步返回，也可以返回 Promise。
   * 抛出的异常会让插件被停用（见 PLUGIN_SPEC.md 的自愈一节）。
   */
  init(host: PluginHost): PluginApi | Promise<PluginApi>;
}

/** 主题快照。 */
interface ThemeState {
  dark: boolean;
  accent: string;
}

/** `state.get` 的返回值。 */
interface AppState {
  /** 当前页面标识。 */
  view: string;
  /** 版本摘要列表；字段随启动器版本演进，按需读取。 */
  versions: unknown[];
  /** 当前主题。 */
  theme: ThemeState;
}

/** `plugins.list` 的条目。 */
interface PluginSummary {
  id: string;
  name: string;
  version: string;
  enabled: boolean;
  description?: string;
  [key: string]: unknown;
}

/** `toast` 的样式；未知值按默认样式处理。 */
type ToastKind = "info" | "success" | "warn" | "error" | (string & {});

/** `toast` 的参数。 */
interface ToastOptions {
  text: string;
  /** 默认 `"info"`。 */
  kind?: ToastKind;
}

/** 宿主内置服务名。插件声明同名服务时会替换它（先加载的优先）。 */
type BuiltinService =
  | "state.get"
  | "nav.open"
  | "toast"
  | "theme.set"
  | "launch"
  | "plugins.list";

/** 内置服务的参数表。 */
interface BuiltinServicePayloads {
  "state.get": Record<string, never>;
  "nav.open": { view: string };
  "toast": ToastOptions;
  "theme.set": { dark?: boolean; accent?: string };
  "launch": { id: string };
  "plugins.list": Record<string, never>;
}

/** 内置服务的返回表。 */
interface BuiltinServiceResults {
  "state.get": AppState;
  "nav.open": void;
  "toast": void;
  "theme.set": void;
  "launch": void;
  "plugins.list": PluginSummary[];
}

/**
 * 宿主传给 `init` 的对象。
 *
 * 所有方法都由宿主实现；插件只读使用，不要改写这些字段。
 */
interface PluginHost {
  /** 插件 id，与目录名、`plugin.toml` 里的 id 一致。 */
  readonly id: string;
  /** 清单里的显示名。 */
  readonly name: string;
  /** 清单里的版本号。 */
  readonly version: string;

  /**
   * 写一条插件日志，落到启动器的 `plugin.log`。
   * 这是排查问题时最可靠的出口；不要依赖 `console` 一定可见。
   */
  log(message: string, level?: LogLevel): void;

  /**
   * 注册一个钩子。与在 `init` 返回值里写 `hooks` 等价，
   * 同一个钩子选一种方式即可。
   */
  registerHook<Name extends HookName>(name: Name, fn: HookHandler<Name>): void;

  /**
   * 取界面锚点。锚点不在当前页面、或页面还没渲染时返回 `null`。
   * 不要缓存返回的元素：页面重绘后旧节点会失效。
   */
  getMountPoint(name: MountPoint): HTMLElement | null;

  /**
   * 在设置页里占一整栏（设置页顶部的标签会多出你这一栏）。
   *
   * - `id` 只在本插件内唯一，用小写字母/数字/点/连字符，不要带命名空间；
   * - `label` 是标签上的字；
   * - `mount` 拿到的容器空着，你把内容画进去；切走再切回、或页面重画后，
   *   宿主会重新调用它——所以里面要能重复执行（先 `replaceChildren()`）。
   *
   * 一栏最多只占一次：同一个 id 重复注册会被忽略；别的插件占了同一个 id 会报错。
   * 插件被停用/删除时，这一栏跟着消失。
   */
  addSettingsSection(spec: PluginSettingsSectionSpec): void;

  /** 读取启动器状态快照。 */
  invoke(name: "state.get", payload?: Record<string, never>): Promise<AppState>;
  /** 列出已加载的插件摘要。 */
  invoke(name: "plugins.list", payload?: Record<string, never>): Promise<PluginSummary[]>;
  /** 切换主视图。 */
  invoke(name: "nav.open", payload: { view: string }): Promise<void>;
  /** 弹一条提示。 */
  invoke(name: "toast", payload: ToastOptions): Promise<void>;
  /** 改主题；只写要改的字段。 */
  invoke(name: "theme.set", payload: { dark?: boolean; accent?: string }): Promise<void>;
  /** 启动一个版本。返回成功只代表请求已被受理。 */
  invoke(name: "launch", payload: { id: string }): Promise<void>;

  /**
   * 调用服务：先找插件声明的服务（先加载的优先），再走宿主内置服务。
   * 找不到时 Promise 会 reject，调用方应自行 catch。
   */
  invoke<Result = unknown>(name: string, payload?: unknown): Promise<Result>;
}

/** `host.addSettingsSection` 的参数。 */
interface PluginSettingsSectionSpec {
  /** 分区 id：本插件内唯一，`/^[a-z0-9][a-z0-9._-]*$/i`。 */
  id: string;
  /** 设置页标签上的文字。 */
  label: string;
  /** 把内容画进宿主给的容器；容器可能是新的，所以每次都从空开始画。 */
  mount: (el: HTMLElement) => void | Promise<void>;
}

// 使用示例：在插件入口顶部引用本文件，然后给 init 的参数标注类型。
//
//   /// <reference path="../../../plugins/host.d.ts" />
//   /** @param {PluginHost} host */
//   export async function init(host) {
//     const state = await host.invoke("state.get", {});
//     host.log(`当前页面：${state.view}`);
//     return {};
//   }
