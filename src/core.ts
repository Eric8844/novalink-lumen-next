import type { Account, DeviceStart,
  ApiVersion,
  Appearance,
  Track,
  MediaPick,
  Crash,
  LogFinding,
  LogReport,
  ContentKind,
  Contents,
  ContentItem,
  DirHint,
  Env,
  GameState,
  GameVersion,
  JavaInfo,
  LoaderOption,
  MirrorPick,
  ProjectDetail,
  RemoteVersion,
  ResKind,
  ResVersion,
  SearchItem,
  SearchPage,
  Task,
  VersionInfo,
  GameDirInfo,
  GameDirProgress,
  PluginInfo,
  PluginHealResult,
  PluginLogEntry,
  PluginView,
  Scene,
  PluginMarketItem,
  PluginDoc,
  PluginState,
  UpdateInfo,
  UpdatePrefs,
  GameVersionOption,
  KernelPlugin,
  HistoryEvent,
  HistoryPage,
  LaunchPatch,
  Profile,
} from "./data";
import { CONTENT_LABEL } from "./data";

interface MsCodeEvent {
  code: string | null;
  error: string | null;
}

interface TauriBridge {
  core: { invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> };
  event: { listen<T>(name: string, cb: (e: { payload: T }) => void): Promise<() => void> };
}

declare global {
  interface Window {
    __TAURI__?: TauriBridge;
  }
}

export const IS_TAURI = typeof window !== "undefined" && !!window.__TAURI__?.core?.invoke;

export const PROGRESS_EVENT = "progress://update";

function bridge(): TauriBridge["core"] | null {
  return window.__TAURI__?.core ?? null;
}

export interface InstallOptions {
  loader?: string | null;
  loaderVersion?: string | null;
  fabricApi?: string | null;
  /** 装好之后叫这个名字（留空就用默认版本名） */
  name?: string | null;
}

export interface LumenCore {
  updateCheck(force?: boolean): Promise<UpdateInfo>;
  updatePrefs(patch: Partial<UpdatePrefs>): Promise<UpdatePrefs>;
  updateDownload(info: UpdateInfo): Promise<string>;
  updateInstall(path: string): Promise<void>;
  welcomeDone(version: string): Promise<void>;
  env(): Promise<Env>;
  scanJava(): Promise<JavaInfo[]>;
  /** 缺 Java 时下一份对应的运行时，返回装好的 java.exe 路径；force 为真时不管本机有没有都重下一份 */
  javaEnsure(needed: number, force?: boolean): Promise<string>;
  setJavaMode(mode: "auto" | "path", path?: string): Promise<Env>;
  pickJava(): Promise<Env | null>;
  versions(): Promise<GameVersion[]>;
  /** 游戏目录真正占了多少磁盘（依赖与资源只算一次） */
  disk(): Promise<number>;
  remote(): Promise<RemoteVersion[]>;
  versionInfo(id: string): Promise<VersionInfo>;
  loaders(id: string, refresh?: boolean): Promise<LoaderOption[]>;
  fabricApi(id: string, loader: string): Promise<ApiVersion[]>;
  install(id: string, options?: InstallOptions): Promise<unknown>;
  renameVersion(id: string, name: string): Promise<string>;
  cloneVersion(id: string): Promise<string>;
  setLastVersion(id: string): Promise<void>;
  loginOffline(name: string): Promise<Env>;
  loginLittleSkin(server: string, email: string, password: string): Promise<Env>;
  msStart(): Promise<DeviceStart>;
  /** 在启动器里弹出登录窗口（微软账号） */
  msWindow(): Promise<void>;
  msWindowClose(): Promise<void>;
  /** 用登录窗口带回来的授权码完成登录 */
  msCode(code: string): Promise<Env>;
  /** 打开系统浏览器去看登录确认页 */
  openWeb(url: string): Promise<void>;
  msPoll(deviceCode: string): Promise<Env | null>;
  logout(): Promise<Env>;
  setMsClient(id: string): Promise<void>;
  repair(id: string): Promise<void>;
  launch(id: string, patch?: LaunchPatch | null): Promise<unknown>;
  gameState(): Promise<GameState>;
  killGame(): Promise<void>;
  gameLog(id: string): Promise<string>;
  /** 把最近一次日志/崩溃报告读一遍，认出常见问题 */
  logReport(id?: string | null): Promise<LogReport>;
  remove(id: string, trash?: boolean): Promise<void>;
  reveal(id?: string): Promise<void>;
  /** 某个版本的内容目录（隔离的版本在 versions/<id> 下，共用版本在根目录） */
  contents(id?: string | null): Promise<Contents>;
  addContents(kind: ContentKind, id?: string | null): Promise<number>;
  removeContents(kind: ContentKind, names: string[], id?: string | null): Promise<number>;
  revealContents(kind: ContentKind, id?: string | null): Promise<void>;

  /** 已知的 .minecraft 文件夹 */
  gameDirs(): Promise<GameDirInfo[]>;
  pickGameDir(): Promise<string | null>;
  importGameDir(path: string): Promise<Env>;
  switchGameDir(path: string): Promise<Env>;
  removeGameDir(path: string): Promise<Env>;
  /** id 为空表示改「新版本默认隔离」 */
  setIsolation(id: string | null, isolated: boolean): Promise<Env>;
  setUsername(name: string): Promise<Env>;
  /** 全部账号（多账号管理） */
  accounts(): Promise<Account[]>;
  accountAdd(name: string): Promise<Env>;
  accountSwitch(id: string): Promise<Env>;
  /** 这个账号下的全部角色（LittleSkin / 正版多角色号才有） */
  accountProfiles(id: string): Promise<Profile[]>;
  /** 在这个账号下换一个角色，名字和皮肤一起换 */
  accountPick(id: string, uuid: string): Promise<Env>;
  accountRename(id: string, name: string): Promise<Env>;
  accountRemove(id: string): Promise<Env>;
  /** 给这个账号换一张本地 PNG 皮肤 */
  accountSkin(id: string): Promise<Env>;
  /** 去服务器取一次这个人现在的皮肤（换账号、传完皮肤、开着应用时都走这一趟） */
  accountRefreshSkin(id?: string | null): Promise<Env>;
  /** 把当前账号的皮肤传到微软（只有正版账号有这一步） */
  accountUploadSkin(id: string): Promise<void>;
  /** 改主题 / 强调色 / 背景（只传要改的那几项） */
  appearance(patch: Partial<Appearance>): Promise<Appearance>;
  /** 覆盖背景音乐播放列表 */
  music(list: Track[]): Promise<Track[]>;
  /** 从本机挑媒体文件：图片 / 视频 / 音乐 / 皮肤 */
  pickMedia(kind: "image" | "video" | "audio" | "music" | "skin"): Promise<MediaPick | MediaPick[] | null>;
  tasks(): Promise<Task[]>;
  cancel(taskId: string): Promise<void>;
  /** 历史记录的一页：最新的在前，offset 从 0 开始 */
  history(offset: number, limit: number): Promise<HistoryPage>;
  /** 把历史记录全部清掉 */
  historyClear(): Promise<void>;
  /** 资源站里搜模组 / 材质包 / 光影；gameVersion / loader / category 为空表示不筛 */
  resSearch(
    kind: ResKind,
    query: string,
    gameVersion: string | null,
    loader: string | null,
    offset: number,
    category?: string | null,
  ): Promise<SearchPage>;
  /** 只查 Modrinth 那一路：先让列表出结果，CurseForge 慢的那份随后再合 */
  resSearchMr(
    kind: ResKind,
    query: string,
    gameVersion: string | null,
    loader: string | null,
    offset: number,
    category?: string | null,
  ): Promise<SearchPage>;
  /** 启动时测一次镜像速度，顺手把连接热好（结果只用于显示当前线路） */
  resPing(): Promise<MirrorPick[]>;
  /** 把几段英文翻成中文（简介与卡片标题用），带本地缓存 */
  translate(texts: string[]): Promise<string[]>;
  /** 一个资源的详情：简介、介绍图、下载量这些 */
  resProject(id: string): Promise<ProjectDetail>;
  /** 某个资源可以下的文件（可以按游戏版本与加载器筛） */
  resVersions(id: string, gameVersion: string | null, loader: string | null): Promise<ResVersion[]>;
  /** 把一个文件下到用户选好的位置，进度走全局那条 */
  resDownload(url: string, dir: string, filename: string, label: string, size?: number | null): Promise<void>;
  /** 弹系统选择框挑一个下载位置（默认落在游戏目录的对应子目录） */
  pickDir(kind: ResKind, id?: string | null): Promise<string | null>;
  /** 不用问：直接给出这个资源该放的位置（游戏目录里的 mods / resourcepacks …） */
  downloadDir(kind: ResKind, id?: string | null): Promise<string>;
  /** 下载前要不要先问一句放哪儿 */
  downloadPrefs(ask?: boolean): Promise<Env>;
  /** 内存上限与同时下载的线程数；0 线程 = 自动 */
  perfPrefs(patch: { memoryAuto?: boolean; memoryMb?: number; threads?: number }): Promise<Env>;
  /** 启动时自动播放背景音乐 */
  musicAutoplay(on: boolean): Promise<Env>;
  /** 资源站能筛的游戏版本全量清单（启动时取一次，缓存 6 小时） */
  gameVersions(): Promise<GameVersionOption[]>;
  /** 问一下这个位置在不在游戏目录里、是不是该放的子目录 */
  checkDir(dir: string, kind: ResKind): Promise<DirHint>;

  /* ---- 内核插件（Rust 动态库） ---- */
  kernelPlugins(): Promise<KernelPlugin[]>;
  kernelSetEnabled(id: string, enabled: boolean): Promise<void>;
  kernelLog(lines?: number): Promise<string[]>;

  /* ---- 整合包 ---- */
  /** 把一个在线整合包装成版本（下载、解包、拉依赖都由核心做，进度走全局那条） */
  packInstall(projectId: string, versionId: string): Promise<GameVersion>;
  /** 导入本地整合包文件（.mrpack / .zip），装成版本 */
  packImport(path: string): Promise<GameVersion>;
  /** 弹选择框挑一个本地整合包 */
  pickPack(): Promise<string | null>;

  /* ---- 插件 ---- */
  /** 扫一遍插件目录：拿到每个插件的清单、启用状态、出没出过事 */
  scan(): Promise<Scene>;
  pluginSetEnabled(id: string, enabled: boolean): Promise<void>;
  pluginRemove(id: string): Promise<void>;
  /** 在插件目录里生成一套最小骨架，返回生成到的文件夹 */
  pluginScaffold(id: string, name?: string): Promise<string>;
  /** 生成一份示例插件；不传目录就弹窗让用户选 */
  examplePlugin(dir?: string): Promise<string>;
  /** 直接把示例插件装进本机插件目录，返回插件 id */
  exampleInstall(): Promise<string>;
  /** 把插件开发文档整份导出 */
  exportDocs(dir?: string): Promise<string>;
  pluginSource(id: string): Promise<string>;
  pluginStyle(id: string): Promise<string | null>;
  pluginHeal(id: string, kind: string, message: string, stack: string): Promise<PluginHealResult>;
  pluginLog(limit?: number): Promise<PluginLogEntry[]>;
  pluginClearLog(): Promise<void>;
  pluginOpenFolder(id: string): Promise<void>;
  appRestart(): Promise<void>;
  pluginMarket(refresh?: boolean, query?: string): Promise<PluginMarketItem[]>;
  pluginDoc(repo: string): Promise<PluginDoc>;  pluginInstall(repo: string): Promise<PluginView>;
  pluginImport(): Promise<PluginView | null>;
}

export function watchMsCode(cb: (ev: MsCodeEvent) => void): () => void {
  const t = window.__TAURI__;
  if (!t?.event?.listen) return () => {};
  let unlisten: (() => void) | null = null;
  let stopped = false;
  void t.event.listen<MsCodeEvent>("ms-login://code", (e) => cb(e.payload)).then((off) => {
    if (stopped) off();
    else unlisten = off;
  });
  return () => {
    stopped = true;
    unlisten?.();
  };
}
/** 装完一个带加载器的版本后，中间那份原版会被收掉，界面得跟着重读一次。 */
export function watchVersionsChanged(cb: () => void): () => void {
  const t = window.__TAURI__;
  if (!t?.event?.listen) return () => {};
  let unlisten: (() => void) | null = null;
  let stopped = false;
  void t.event.listen("versions://changed", () => cb()).then((off) => {
    if (stopped) off();
    else unlisten = off;
  });
  return () => {
    stopped = true;
    unlisten?.();
  };
}
/** 预览模式下导入文件夹的假进度走这个事件名 */
export const GAME_DIR_EVENT = "lumen:game-dir-progress";

/** 导入一个 .minecraft 文件夹时的阶段提示（读文件夹 → 数版本 → 清点资源 → 判断隔离）。 */
export function watchGameDirProgress(cb: (ev: GameDirProgress) => void): () => void {
  const t = window.__TAURI__;
  if (t?.event?.listen) {
    let unlisten: (() => void) | null = null;
    let stopped = false;
    void t.event.listen<GameDirProgress>("game-dir://progress", (e) => cb(e.payload)).then((off) => {
      if (stopped) off();
      else unlisten = off;
    });
    return () => {
      stopped = true;
      unlisten?.();
    };
  }
  const onLocal = (e: Event) => cb((e as CustomEvent<GameDirProgress>).detail);
  window.addEventListener(GAME_DIR_EVENT, onLocal);
  return () => window.removeEventListener(GAME_DIR_EVENT, onLocal);
}

/** 登录窗口被关掉（用户自己关的，或者跳转成功后自动关的）时通知界面。 */
export function watchMsClosed(cb: () => void): () => void {
  const t = window.__TAURI__;
  if (!t?.event?.listen) return () => {};
  let unlisten: (() => void) | null = null;
  let stopped = false;
  void t.event.listen("ms-login://closed", () => cb()).then((off) => {
    if (stopped) off();
    else unlisten = off;
  });
  return () => {
    stopped = true;
    unlisten?.();
  };
}
export function onProgress(cb: (tasks: Task[]) => void): () => void {
  const t = window.__TAURI__;
  if (t?.event?.listen) {
    let unlisten: (() => void) | null = null;
    let stopped = false;
    void t.event.listen<Task[]>(PROGRESS_EVENT, (e) => cb(e.payload)).then((off) => {
      if (stopped) off();
      else unlisten = off;
    });
    return () => {
      stopped = true;
      unlisten?.();
    };
  }
  return () => {};
}

/* ------------------------------------------------------------------ *
 * 浏览器预览：把整套流程演一遍，界面可以完整点通
 * ------------------------------------------------------------------ */

const now = Date.now();

const DEMO_VERSIONS: GameVersion[] = [
  {
    id: "1.21.1",
    type: "release",
    mc: "1.21.1",
    loader: "Fabric 0.16.5",
    javaMajor: 21,
    sizeMb: 612,
    ready: true,
    missing: [],
    lastPlayed: now - 1000 * 60 * 26,
    installedAt: now - 1000 * 60 * 60 * 24 * 12,
  },
  {
    id: "1.20.1",
    type: "release",
    mc: "1.20.1",
    loader: "NeoForge 21.1.72",
    javaMajor: 17,
    sizeMb: 1480,
    ready: true,
    missing: [],
    lastPlayed: now - 1000 * 60 * 60 * 30,
    installedAt: now - 1000 * 60 * 60 * 24 * 40,
  },
  {
    id: "1.19.2",
    type: "release",
    mc: "1.19.2",
    loader: "Quilt 0.26.4",
    javaMajor: 17,
    sizeMb: 486,
    ready: true,
    missing: [],
    lastPlayed: null,
    installedAt: now - 1000 * 60 * 60 * 24 * 88,
  },
  {
    id: "1.18.2-forge",
    type: "release",
    mc: "1.18.2",
    loader: "Forge 40.2.14",
    javaMajor: 17,
    sizeMb: 903,
    ready: false,
    missing: ["客户端文件", "运行库 3 个"],
    lastPlayed: null,
    installedAt: now - 1000 * 60 * 60 * 24 * 120,
  },
];

const DEMO_REMOTE: RemoteVersion[] = [
  { id: "1.21.4", kind: "release", released: "2026-10-22", url: "" },
  { id: "1.21.3", kind: "release", released: "2026-09-30", url: "" },
  { id: "1.21.1", kind: "release", released: "2026-08-08", url: "" },
  { id: "1.20.6", kind: "release", released: "2026-06-13", url: "" },
  { id: "1.20.1", kind: "release", released: "2026-02-15", url: "" },
  { id: "26.1.2", kind: "snapshot", released: "2026-11-18", url: "" },
  { id: "26.2-pre3", kind: "snapshot", released: "2026-11-04", url: "" },
  { id: "1.19.2", kind: "release", released: "2025-08-06", url: "" },
  { id: "1.16.5", kind: "release", released: "2024-01-15", url: "" },
  { id: "b1.7.3", kind: "old_beta", released: "2011-07-08", url: "" },
  { id: "a1.2.6", kind: "old_alpha", released: "2010-12-03", url: "" },
];

const DEMO_JAVAS: JavaInfo[] = [
  {
    path: "C:\\Program Files\\Zulu\\zulu-21\\bin\\java.exe",
    version: "21.0.5",
    major: 21,
    source: "本机安装",
    managed: false,
  },
  {
    path: "C:\\Program Files\\Zulu\\zulu-17\\bin\\java.exe",
    version: "17.0.13",
    major: 17,
    source: "本机安装",
    managed: false,
  },
  {
    path: "C:\\Users\\Eric\\AppData\\Roaming\\com.novalink.lumennext\\jre\\java-runtime-delta\\bin\\java.exe",
    version: "21.0.3",
    major: 21,
    source: "启动器自带",
    managed: true,
  },
];

const DEMO_ENV: Env = {
  gameDir: "C:\\Users\\Eric\\AppData\\Roaming\\.minecraft",
  javaMode: "auto",
  javaPath: "C:\\Program Files\\Zulu\\zulu-21\\bin\\java.exe",
  javaVersion: "21.0.5",
  username: "NovaLink",
  javas: DEMO_JAVAS,
  lastVersion: null,
  msClientId: "",
  account: { id: "offline:demo", kind: "offline", name: "NovaLink", uuid: "demo", skin: null, slim: false },
  appearance: { theme: "light", accent: "", bgKind: "none", bgPath: "", bgDim: 38 },
  music: [],
  gameDirs: [
    {
      path: "C:\\Users\\Eric\\AppData\\Roaming\\.minecraft",
      name: ".minecraft",
      versionCount: 4,
      isolated: true,
      current: true,
    },
  ],
  isolatedDefault: true,
  isolatedVersions: [],
  sharedVersions: [],
  version: "0.1.0",
  updateChannel: "stable",
  autoCheckUpdate: true,
  lastSeenVersion: "0.1.0",
  askDownloadDir: false,
  musicAutoplay: true,
  memoryAuto: true,
  memoryMb: 4096,
  downloadThreads: 0,
};

/** 预览用的历史：六十条，正好够翻一页「加载更多」 */
function demoHistory(): HistoryEvent[] {
  const now = Date.now();
  const samples: Array<{ kind: string; title: string; detail: string; ok: boolean | null; ms: number | null }> = [
    {
      kind: "launch",
      title: "启动 1.21.4 · Fabric",
      detail: "用时 6 秒，进到标题界面",
      ok: true,
      ms: 6140,
    },
    {
      kind: "download",
      title: "下载 钠 · 0.6.9",
      detail: "sodium-fabric-0.6.9.jar · 1.2 MB",
      ok: true,
      ms: 2400,
    },
    {
      kind: "install",
      title: "安装 1.21.1 · NeoForge",
      detail: "顺带装好 Java 21，共 412 MB",
      ok: true,
      ms: 186000,
    },
    {
      kind: "download",
      title: "下载 光影包 Complementry",
      detail: "线路超时了，换一条再试就好",
      ok: false,
      ms: 30000,
    },
    {
      kind: "launch",
      title: "启动 1.20.1 · Forge",
      detail: "内存给到 8 GB，加载了 24 个模组",
      ok: true,
      ms: 11800,
    },
    {
      kind: "other",
      title: "换了游戏目录",
      detail: "换到 D:\\Minecraft\\.minecraft，旧版本还在",
      ok: null,
      ms: null,
    },
  ];
  const out: HistoryEvent[] = [];
  for (let i = 0; i < 60; i += 1) {
    const s = samples[i % samples.length];
    // 越往下翻间隔越久，翻到后面才有「几天前」的感觉
    const at = now - i * 11 * 60 * 1000 - Math.floor(i / 10) * 26 * 60 * 60 * 1000;
    out.push({ id: `demo-h-${i}`, at, kind: s.kind, title: s.title, detail: s.detail, ok: s.ok, ms: s.ms });
  }
  return out;
}

function demoGameDirs(current: string): GameDirInfo[] {
  return [
    {
      path: current,
      name: ".minecraft",
      versionCount: 0,
      isolated: true,
      current: true,
    },
    {
      path: "D:\\Minecraft\\Modpack\\.minecraft",
      name: "Modpack · .minecraft",
      versionCount: 3,
      isolated: true,
      current: false,
    },
    {
      path: "C:\\Old\\Launcher\\.minecraft",
      name: "Launcher · .minecraft",
      versionCount: 2,
      isolated: false,
      current: false,
    },
  ];
}


/* ---------------- 预览用演示数据（浏览器里没有后端，这些假数据让界面能跑） ---------------- */

type DemoRes = SearchItem & { kind: ResKind };

function demoIcon(title: string, hue = 210): string {
  const head = title.slice(0, 1).toUpperCase();
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">' +
    '<rect width="64" height="64" rx="14" fill="hsl(' +
    hue +
    ' 42% 46%)"/>' +
    '<text x="32" y="42" font-family="Segoe UI,sans-serif" font-size="30" fill="#fff" text-anchor="middle">' +
    head +
    "</text></svg>";
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function demoShot(title: string, n: number): string {
  const hue = (n * 47 + title.length * 13) % 360;
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">' +
    '<rect width="640" height="360" fill="hsl(' +
    hue +
    ' 38% 82%)"/>' +
    '<rect x="0" y="240" width="640" height="120" fill="hsl(' +
    hue +
    ' 34% 62%)"/>' +
    '<text x="32" y="70" font-family="Segoe UI,sans-serif" font-size="26" fill="#2b2f36">' +
    title +
    " · " +
    n +
    "</text></svg>";
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

/** 演示条目的裸 id（去掉 mr:/cf: 前缀） */
function bareId(id: string): string {
  return id.replace(/^(mr|cf):/, "");
}

const DEMO_RES_RAW: DemoRes[] = [
  {
    kind: "mod",
    id: "sodium",
    slug: "sodium",
    title: "Sodium",
    recommended: true,
    description: "把渲染重写一遍，帧数几乎翻倍。",
    iconUrl: demoIcon("Sodium", 200),
    downloads: 12800000,
    categories: ["optimization"],
    gameVersions: ["1.20.1", "1.21.1", "1.21.4", "1.21.8"],
    loaders: ["fabric"],
    author: "CaffeineMC",
  },
  {
    kind: "mod",
    id: "iris",
    slug: "iris",
    title: "Iris Shaders",
    recommended: true,
    description: "让光影包在 Sodium 上也能跑。",
    iconUrl: demoIcon("Iris", 275),
    downloads: 9400000,
    categories: ["decoration"],
    gameVersions: ["1.20.1", "1.21.1", "1.21.4"],
    loaders: ["fabric"],
    author: "IrisShaders",
  },
  {
    kind: "mod",
    id: "jei",
    slug: "jei",
    title: "Just Enough Items",
    description: "查合成表、查用途，老牌物品浏览器。",
    iconUrl: demoIcon("JEI", 30),
    downloads: 21000000,
    categories: ["utility"],
    gameVersions: ["1.20.1", "1.21.1"],
    loaders: ["fabric", "forge"],
    author: "mezz",
  },
  {
    kind: "mod",
    id: "create",
    slug: "create",
    title: "Create",
    description: "用齿轮和传送带搭机械。",
    iconUrl: demoIcon("Create", 45),
    downloads: 7600000,
    categories: ["technology"],
    gameVersions: ["1.20.1", "1.21.1"],
    loaders: ["fabric", "forge"],
    author: "simibubi",
  },
  {
    kind: "mod",
    id: "fabric-api",
    slug: "fabric-api",
    title: "Fabric API",
    description: "大部分 Fabric 模组都要的底座。",
    iconUrl: demoIcon("Fabric", 205),
    downloads: 33000000,
    categories: ["library"],
    gameVersions: ["1.20.1", "1.21.1", "1.21.4", "1.21.8"],
    loaders: ["fabric"],
    author: "FabricMC",
  },
  {
    kind: "resourcepack",
    id: "faithful",
    slug: "faithful-64x",
    title: "Faithful 64x",
    description: "原版材质的高清重制。",
    iconUrl: demoIcon("Faithful", 160),
    downloads: 5400000,
    categories: ["decoration"],
    gameVersions: ["1.20.1", "1.21.1", "1.21.4"],
    loaders: [],
    author: "Faithful Team",
  },
  {
    kind: "resourcepack",
    id: "fresh-animations",
    slug: "fresh-animations",
    title: "Fresh Animations",
    description: "给实体加上更像样的动作。",
    iconUrl: demoIcon("Fresh", 95),
    downloads: 3100000,
    categories: ["decoration"],
    gameVersions: ["1.20.1", "1.21.1"],
    loaders: [],
    author: "FreshLX",
  },
  {
    kind: "shader",
    id: "complementary",
    slug: "complementary-reimagined",
    title: "Complementary Reimagined",
    description: "开箱好看、对显卡也友好。",
    iconUrl: demoIcon("Complementary", 265),
    downloads: 4200000,
    categories: ["realistic"],
    gameVersions: ["1.20.1", "1.21.1", "1.21.4"],
    loaders: ["iris"],
    author: "EminGT",
  },
  {
    kind: "shader",
    id: "bsl",
    slug: "bsl-shaders",
    title: "BSL Shaders",
    description: "光影里的老资格，氛围偏柔和。",
    iconUrl: demoIcon("BSL", 220),
    downloads: 3800000,
    categories: ["fantasy"],
    gameVersions: ["1.20.1", "1.21.1"],
    loaders: ["iris"],
    author: "capttatsu",
  },
  {
    kind: "modpack",
    id: "better-adventure",
    slug: "better-adventure",
    title: "更好的冒险",
    description: "一个能直接玩的冒险整合包，模组和配置都备好了。",
    iconUrl: demoIcon("更好", 12),
    downloads: 1300000,
    categories: ["adventure"],
    gameVersions: ["1.21.1", "1.20.1"],
    loaders: ["fabric"],
    author: "NovaLink",
  },
  {
    kind: "modpack",
    id: "create-above",
    slug: "create-above-and-beyond",
    title: "Create: Above and Beyond",
    description: "以机械动力为核心的科技整合包。",
    iconUrl: demoIcon("Above", 40),
    downloads: 980000,
    categories: ["technology"],
    gameVersions: ["1.20.1"],
    loaders: ["forge"],
    author: "NovaLink",
  },
  {
    kind: "modpack",
    id: "cozy-cottage",
    slug: "cozy-cottage",
    title: "温馨小屋",
    description: "轻量、慢节奏，适合随便挖挖种种。",
    iconUrl: demoIcon("温馨", 330),
    downloads: 420000,
    categories: ["optimization"],
    gameVersions: ["1.21.1"],
    loaders: ["fabric"],
    author: "NovaLink",
  },
];

/** 两个站都有的那几个（用来看「按来源分段」） */
const DEMO_ALSO_CF = new Set(["sodium", "jei", "create"]);

const DEMO_ZH: Record<string, string> = {
  sodium: "钠 · 渲染优化",
  iris: "虹彩 · 光影支持",
  jei: "物品管理器",
  create: "机械动力",
  "fabric-api": "Fabric 基础库",
};

/** 预览里的「已装内容」：够界面显示，不用真读盘 */
function demoContents(): Contents {
  const row = (name: string, size: number): ContentItem => ({
    name,
    size,
    modified: Date.now() - size,
    dir: false,
    icon: null,
  });
  return {
    root: "C:\\Users\\Eric\\AppData\\Roaming\\.minecraft",
    mods: [row("sodium-fabric-0.5.13.jar", 812000), row("iris-1.7.5.jar", 2440000)],
    resourcepacks: [row("Faithful 64x.zip", 18400000)],
    shaderpacks: [row("ComplementaryReimagined_r5.zip", 6200000)],
    datapacks: [],
    saves: [{ name: "新世界", size: 0, modified: Date.now() - 7200000, dir: true, icon: null }],
  };
}

const DEMO_RES = DEMO_RES_RAW;

class MockCore implements LumenCore {
  /** 预览里刚装上的插件，刷新前一直记得 */
  private seenPlugins = new Set<string>();

  async updateCheck(): Promise<UpdateInfo> {
    return {
      current: "0.1.2",
      channel: "stable",
      available: false,
      latest: "0.1.2",
      notes: "",
      downloadUrl: "",
      size: 0,
      assetName: "",
      publishedAt: "",
      repo: "Eric8844/novalink-lumen-next",
      checkedAt: Date.now(),
      error: null,
    };
  }

  async updatePrefs(patch: Partial<UpdatePrefs>): Promise<UpdatePrefs> {
    return { version: "0.1.2", channel: "stable", auto: true, lastSeen: "0.1.2", ...patch };
  }

  async updateDownload(): Promise<string> {
    return "";
  }

  async updateInstall(): Promise<void> {}

  async welcomeDone(): Promise<void> {}
  private apps: GameVersion[];
  private active = new Map<string, Task>();

  /** 演示任务：起一条进度，自己往前走，走完留一会儿再消失 */
  private spawn(label: string, phase: string, total: number): string {
    const id = `demo:${label}:${this.active.size}:${Date.now()}`;
    const task: Task = { id, label, phase, done: 0, total, speed: 0, state: "running" };
    this.active.set(id, task);
    this.publish();
    const step = Math.max(1, Math.round(total / 26));
    const timer = window.setInterval(() => {
      const live = this.active.get(id);
      if (!live) {
        window.clearInterval(timer);
        return;
      }
      if (live.state !== "running") {
        window.clearInterval(timer);
        if (live.state === "cancelled") window.setTimeout(() => { this.active.delete(id); this.publish(); }, 600);
        return;
      }
      live.done = Math.min(live.total, live.done + step);
      live.speed = Math.round(step * 5);
      if (live.done >= live.total) {
        live.state = "done";
        live.phase = "完成";
        window.clearInterval(timer);
        window.setTimeout(() => { this.active.delete(id); this.publish(); }, 1500);
      }
      this.publish();
    }, 220);
    return id;
  }

  private publish(): void {
    for (const listener of mockTaskListeners) listener(this.snapshot());
  }
  private timer: number | null = null;
  private envState: Env = { ...DEMO_ENV, javas: [...DEMO_JAVAS] };
  private seq = 0;
  private running: GameState | null = null;
  private demoContentsMap = new Map<string, Contents>();
  private demoAccounts: Account[] = [];
  private lastCrash: Crash | null = null;
  private demoHistory: HistoryEvent[] = demoHistory();

  constructor() {
    this.apps = DEMO_VERSIONS.map((v) => ({ ...v }));
  }

  async env(): Promise<Env> {
    // 文件夹列表跟着当前目录与版本数走，别让界面看到一份过期的列表
    const gameDirs = demoGameDirs(this.envState.gameDir).map((d) => ({
      ...d,
      current: d.path.toLowerCase() === this.envState.gameDir.toLowerCase(),
      versionCount: d.path.toLowerCase() === this.envState.gameDir.toLowerCase() ? this.apps.length : d.versionCount,
    }));
    return { ...this.envState, javas: [...this.envState.javas], gameDirs };
  }

  async scanJava(): Promise<JavaInfo[]> {
    return [...this.envState.javas];
  }

  async javaEnsure(needed: number, _force?: boolean): Promise<string> {
    // 预览里不真下载，只把「会发生什么」说出来
    return `C:\\Program Files\\Java\\jdk-${needed}\\bin\\java.exe`;
  }

  async setJavaMode(mode: "auto" | "path", path?: string): Promise<Env> {
    this.envState = { ...this.envState, javaMode: mode, javaPath: path ?? (mode === "auto" ? "" : this.envState.javaPath) };
    return this.env();
  }

  async pickJava(): Promise<Env | null> {
    const extra: JavaInfo = {
      path: "C:\\Program Files\\Java\\jdk-25\\bin\\java.exe",
      version: "25.0.1",
      major: 25,
      source: "手动指定",
      managed: false,
    };
    if (!this.envState.javas.some((j) => j.path === extra.path)) {
      this.envState = { ...this.envState, javas: [...this.envState.javas, extra] };
    }
    this.envState = { ...this.envState, javaMode: "path", javaPath: extra.path, javaVersion: extra.version };
    return this.env();
  }

  async versions(): Promise<GameVersion[]> {
    return this.apps.map((v) => ({ ...v }));
  }

  async disk(): Promise<number> {
    return this.apps.reduce((n, v) => n + (v.sizeMb || 0), 0);
  }

  async remote(): Promise<RemoteVersion[]> {
    // 和核心保持一致：正式版在前，同类里新的在前
    const rank = (k: RemoteVersion["kind"]): number => (k === "release" ? 0 : k === "snapshot" ? 1 : k === "old_beta" ? 2 : 3);
    const list = DEMO_REMOTE.map((v) => ({ ...v })).sort((a, b) => rank(a.kind) - rank(b.kind) || b.released.localeCompare(a.released));
    // 浏览器预览里想试分窗和入场动画时加 ?stress=600：真机上九百多个版本就是这么长
    const stress = Number(new URLSearchParams(location.search).get("stress") ?? 0);
    if (!Number.isFinite(stress) || stress <= list.length) return list;
    for (let i = list.length; i < stress; i += 1) {
      const minor = 900 - i;
      list.push({ id: `1.${minor}.0`, kind: "release", released: `2019-01-01`, url: "" });
    }
    return list;
  }

  async versionInfo(id: string): Promise<VersionInfo> {
    const remote = DEMO_REMOTE.find((v) => v.id === id);
    const kind = remote?.kind ?? "release";
    const totalBytes = kind === "release" ? 512 * 1048576 : 468 * 1048576;
    return {
      detail: {
        id,
        kind,
        javaMajor: 21,
        totalBytes,
        clientBytes: 96 * 1048576,
        assetBytes: 380 * 1048576,
        libraryCount: 42,
      },
      description: `${id} 是 Minecraft 的${kind === "release" ? "正式版" : kind === "snapshot" ? "预览版（快照）" : "远古版本"}，装好大约占用 ${(totalBytes / 1048576).toFixed(0)} MB。这个版本需要 Java 21 或更高。`,
    };
  }

  async loaders(id: string, _refresh?: boolean): Promise<LoaderOption[]> {
    const old = /^(a|b|1\.(?:[0-9]|1[0-2])(?:\.|$))/.test(id);
    const modern = !old;
    return [
      {
        key: "fabric",
        name: "Fabric",
        supported: modern,
        versions: modern ? ["0.17.2", "0.16.9", "0.16.5"] : [],
        recommended: modern ? "0.17.2" : null,
        note: "轻量，模组加载快。",
      answered: true,
      },
      {
        key: "quilt",
        name: "Quilt",
        supported: modern,
        versions: modern ? ["0.27.0", "0.26.4"] : [],
        recommended: modern ? "0.27.0" : null,
        note: "从 Fabric 发展出来，兼容大部分 Fabric 模组。",
      answered: true,
      },
      {
        key: "forge",
        name: "Forge",
        supported: true,
        versions: old ? ["11.15.1.2318"] : ["54.0.2", "53.0.0"],
        recommended: old ? "11.15.1.2318" : "54.0.2",
        note: "老牌加载器，整合包最多。",
      answered: true,
      },
      {
        key: "neoforge",
        name: "NeoForge",
        supported: modern,
        versions: modern ? ["21.4.112", "21.4.100-beta"] : [],
        recommended: modern ? "21.4.112" : null,
        note: "Forge 之后的新分支。",
      answered: true,
      },
    ];
  }

  async fabricApi(id: string, loader: string): Promise<ApiVersion[]> {
    if (loader !== "fabric" && loader !== "quilt") return [];
    return [
      { version: "0.119.4+1.21.4", url: "", gameVersions: [id] },
      { version: "0.118.0+1.21.4", url: "", gameVersions: [id] },
      { version: "0.115.6+1.21.4", url: "", gameVersions: [id] },
    ];
  }

  async install(id: string, options?: InstallOptions): Promise<unknown> {
    const loaderName =
      options?.loader && options.loader !== "vanilla"
        ? options.loader.charAt(0).toUpperCase() + options.loader.slice(1)
        : "";
    const label = loaderName ? `安装 ${id} · ${loaderName}` : `安装 ${id}`;
    const finalId = (options?.name ?? "").trim() || id;
    const task = this.spawn(label, "获取版本信息", 260);
    window.setTimeout(() => {
      if (this.apps.some((v) => v.id === finalId)) return;
      this.apps.unshift({
        mc: id,
        id: finalId,
        type: DEMO_REMOTE.find((v) => v.id === id)?.kind ?? "release",
        loader: options?.loaderVersion ? `${loaderName} ${options.loaderVersion}` : null,
        javaMajor: 21,
        sizeMb: 512,
        ready: true,
        missing: [],
        lastPlayed: null,
        installedAt: Date.now(),
      });
    }, 6000);
    return task;
  }

  async renameVersion(id: string, name: string): Promise<string> {
    const next = name.trim();
    if (!next) throw new Error("名字不能是空的。");
    if (this.apps.some((v) => v.id === next)) throw new Error("已经有同名的版本了，换一个名字。");
    const target = this.apps.find((v) => v.id === id);
    if (!target) throw new Error("这个版本已经不在了。");
    target.id = next;
    return next;
  }

  async cloneVersion(id: string): Promise<string> {
    const target = this.apps.find((v) => v.id === id);
    if (!target) throw new Error("这个版本已经不在了。");
    let name = `${id} 副本`;
    let n = 2;
    while (this.apps.some((v) => v.id === name)) name = `${id} 副本 (${n++})`;
    this.apps.unshift({ ...target, id: name, lastPlayed: null, installedAt: Date.now() });
    return name;
  }

  async setLastVersion(id: string): Promise<void> {
    this.envState = { ...this.envState, lastVersion: id };
  }

  async loginOffline(name: string): Promise<Env> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error("先起一个名字再登录。");
    this.envState = {
      ...this.envState,
      username: trimmed,
      account: { id: `offline:${trimmed}`, kind: "offline", name: trimmed, uuid: "demo", skin: null, slim: false },
    };
    return this.env();
  }

  async loginLittleSkin(_server: string, email: string): Promise<Env> {
    const name = email.split("@")[0] || "LittleSkin";
    this.envState = {
      ...this.envState,
      username: name,
      account: { id: `littleskin:${name}`, kind: "littleskin", name, uuid: "demo", skin: null, slim: false },
    };
    return this.env();
  }

  async openWeb(_url: string): Promise<void> {
    // 浏览器预览里没有系统浏览器可开，确认页链接会直接显示在浮层里
  }
  async msStart(): Promise<DeviceStart> {
    return {
      deviceCode: "demo-device-code",
      userCode: "DEMO-CODE",
      url: "https://microsoft.com/link",
      expiresIn: 900,
      interval: 5,
    };
  }

  async msWindow(): Promise<void> {
    // 预览里没有真窗口，等一秒直接当作登录成功
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent("lumen:ms-code", { detail: { code: "demo-code", error: null } }));
    }, 900);
  }
  async msWindowClose(): Promise<void> {}
  async msCode(): Promise<Env> {
    this.envState = {
      ...this.envState,
      username: "Steve",
      account: { id: "microsoft:demo-ms", kind: "microsoft", name: "Steve", uuid: "demo-ms", skin: null, slim: false },
    };
    return this.envState;
  }
  async msPoll(): Promise<Env | null> {
    this.envState = {
      ...this.envState,
      username: "Eric",
      account: { id: "microsoft:demo", kind: "microsoft", name: "Eric", uuid: "demo", skin: null, slim: false },
    };
    return this.env();
  }

  async logout(): Promise<Env> {
    this.envState = { ...this.envState, account: null };
    return this.env();
  }

  async setMsClient(id: string): Promise<void> {
    this.envState = { ...this.envState, msClientId: id };
  }

  async repair(): Promise<void> {
    // 预览里补文件也是走进度条，具体内容不落地
  }

  async launch(id: string, _patch?: LaunchPatch | null): Promise<unknown> {
    const target = this.apps.find((v) => v.id === id);
    if (!target) throw new Error("这个版本不在了");
    if (!target.ready) throw new Error("这个版本还缺文件，先补全再启动");
    target.lastPlayed = Date.now();
    this.running = {
      running: true,
      pid: 4242,
      version: id,
      started: Date.now(),
      exited: false,
      exitCode: null,
      crash: null,
    };
    return this.spawn(`启动 ${id}`, "准备运行环境", 120);
  }

  async gameState(): Promise<GameState> {
    return (
      this.running ?? {
        running: false,
        pid: 0,
        version: "",
        started: 0,
        exited: false,
        exitCode: null,
        crash: null,
      }
    );
  }

  async killGame(): Promise<void> {
    if (!this.running) throw new Error("游戏没有在运行");
    this.running = {
      running: false,
      pid: 0,
      version: this.running.version,
      started: this.running.started,
      exited: true,
      exitCode: 0,
      crash: null,
    };
  }

  async logReport(id?: string | null): Promise<LogReport> {
    const findings: LogFinding[] = [];
    if (this.lastCrash) {
      findings.push({
        kind: "heap",
        title: "内存不够，游戏被系统掐掉了",
        evidence: "java.lang.OutOfMemoryError: Java heap space",
        advice: "把分配的内存调小一点，或者关掉几个模组再开一次。",
        line: 0,
      });
    }
    return {
      source: findings.length ? "crash" : "none",
      path: findings.length ? `${id ?? "demo"}/crash-report.txt` : "",
      bytes: 3143,
      lines: 56,
      findings,
      tail: ["[12:00:01] [Render thread/INFO]: Backend library: LWJGL", "[12:00:02] [Render thread/INFO]: OpenAL initialized"],
      modCount: 6,
    };
  }

  async gameLog(id: string): Promise<string> {
    return [
      `[12:01:02] [main/INFO] 正在启动 ${id}`,
      "[12:01:04] [main/INFO] 加载了 42 个运行库",
      "[12:01:07] [Render thread/INFO] 图集已生成",
      "[12:01:09] [Render thread/INFO] 进入主界面",
    ].join("\n");
  }

  async remove(id: string, _trash?: boolean): Promise<void> {
    this.apps = this.apps.filter((v) => v.id !== id);
  }

  async reveal(): Promise<void> {
    // 浏览器里没有文件管理器，由界面给出提示
  }

  async contents(id?: string | null): Promise<Contents> {
    const key = id ?? "";
    let c = this.demoContentsMap.get(key);
    if (!c) {
      c = demoContents();
      if (id) {
        // 隔离的版本：内容在自己的版本目录里，通常比共用的少
        c.root = `${this.envState.gameDir}\\versions\\${id}`;
        c.mods = c.mods.slice(0, 1);
        c.resourcepacks = [];
        c.saves = c.saves.slice(0, 1);
      }
      this.demoContentsMap.set(key, c);
    }
    return c;
  }

  async addContents(kind: ContentKind, id?: string | null): Promise<number> {
    const c = await this.contents(id);
    c[kind] = [
      { name: `新加入的${CONTENT_LABEL[kind]}-${c[kind].length + 1}.jar`, size: 1_240_000, modified: Date.now(), dir: false },
      ...c[kind],
    ];
    return 1;
  }

  async removeContents(kind: ContentKind, names: string[], id?: string | null): Promise<number> {
    const c = await this.contents(id);
    const drop = new Set(names);
    const before = c[kind].length;
    c[kind] = c[kind].filter((it) => !drop.has(it.name));
    return before - c[kind].length;
  }

  async revealContents(_kind?: ContentKind, _id?: string | null): Promise<void> {
    // 预览里没有文件管理器
  }

  async gameDirs(): Promise<GameDirInfo[]> {
    return demoGameDirs(this.envState.gameDir).map((d) => ({
      ...d,
      current: d.path === this.envState.gameDir,
      versionCount: d.current ? this.apps.length : d.versionCount,
    }));
  }

  async pickGameDir(): Promise<string | null> {
    return "D:\\Minecraft\\New\\.minecraft";
  }

  async importGameDir(path: string): Promise<Env> {
    const steps: GameDirProgress[] = [
      { phase: "reading", label: "正在看看这个文件夹里有什么", done: 1, total: 5 },
      { phase: "versions", label: "正在数有多少个版本", done: 2, total: 5 },
      { phase: "assets", label: "正在清点材质与资源", done: 3, total: 5 },
      { phase: "isolation", label: "正在判断这个文件夹怎么分隔离", done: 4, total: 5 },
      { phase: "done", label: "好了，已经切过去了", done: 5, total: 5 },
    ];
    for (const step of steps) {
      window.dispatchEvent(new CustomEvent(GAME_DIR_EVENT, { detail: step }));
      await new Promise((r) => window.setTimeout(r, 190));
    }
    this.apps = this.apps.slice(0, Math.max(2, this.apps.length - 1));
    this.envState = { ...this.envState, gameDir: path };
    return this.env();
  }

  async switchGameDir(path: string): Promise<Env> {
    this.envState = { ...this.envState, gameDir: path };
    return this.env();
  }

  async removeGameDir(path: string): Promise<Env> {
    if (path === this.envState.gameDir) throw new Error("当前正在用的文件夹不能移除。");
    return this.env();
  }

  async setIsolation(id: string | null, isolated: boolean): Promise<Env> {
    if (!id) {
      this.envState = {
        ...this.envState,
        isolatedDefault: isolated,
        isolatedVersions: [],
        sharedVersions: [],
      };
      return this.env();
    }
    const isolatedVersions = this.envState.isolatedVersions.filter((v) => v !== id);
    const sharedVersions = this.envState.sharedVersions.filter((v) => v !== id);
    if (isolated) isolatedVersions.push(id);
    else sharedVersions.push(id);
    this.envState = { ...this.envState, isolatedVersions, sharedVersions };
    return this.env();
  }

  async resSearch(
    kind: ResKind,
    query: string,
    gameVersion: string | null,
    loader: string | null,
    offset = 0,
    category: string | null = null,
  ): Promise<SearchPage> {
    // 预览里想看骨架：加 ?slow=800 让每次搜索慢一点（真机上网络本来就要等）
    const slow = Number(new URLSearchParams(location.search).get("slow") ?? 0);
    if (Number.isFinite(slow) && slow > 0) await new Promise((r) => window.setTimeout(r, slow));
    const q = query.trim().toLowerCase();
    const base = DEMO_RES.filter((r) => r.kind === kind)
      .filter((r) => (!q ? true : `${r.title} ${r.description}`.toLowerCase().includes(q)))
      .filter((r) => (!loader || kind !== "mod" ? true : r.loaders.includes(loader)));
    // 演示数据只覆盖几个常见版本；筛选落空时退回全集，免得预览里永远是空的
    const tuned = gameVersion ? base.filter((r) => r.gameVersions.includes(gameVersion)) : base;
    // 分类筛选跟桌面端一样：服务端筛（这里在本地筛），筛完不够就不退回，宁可少点
    const tagged = category && category !== "all" ? base.filter((r) => r.categories.includes(category)) : [];
    const all = (tagged.length ? tagged : tuned.length >= 3 ? tuned : base).map(({ kind: _kind, ...item }) => ({
      ...item,
      id: `mr:${item.id}`,
      sources: DEMO_ALSO_CF.has(item.slug) ? ["modrinth", "curseforge"] : ["modrinth"],
    }));
    // 演示里也按页给，这样「加载更多」和翻页去重能一起验证
    const start = Math.max(0, offset);
    const items = all.slice(start, start + 4);
    return { items, total: all.length, offset: start };
  }

  /** 预览里没有第二条数据源，直接复用上面的结果 */
  resSearchMr(
    kind: ResKind,
    query: string,
    gameVersion: string | null,
    loader: string | null,
    offset = 0,
    category: string | null = null,
  ): Promise<SearchPage> {
    return this.resSearch(kind, query, gameVersion, loader, offset, category);
  }

  async translate(texts: string[]): Promise<string[]> {
    return texts.map((t) => DEMO_ZH[t.trim().toLowerCase()] ?? "");
  }

  async resPing(): Promise<MirrorPick[]> {
    return [
      { route: "modrinth", url: "https://mod.mcimirror.top/modrinth/v2", rttMs: 186 },
      { route: "curseforge", url: "https://mod.mcimirror.top/curseforge/v1", rttMs: 121 },
    ];
  }

  async resProject(id: string): Promise<ProjectDetail> {
    const found = DEMO_RES.find((r) => r.id === bareId(id));
    if (!found) throw new Error("这个资源找不到了，刷新一下再试。");
    const { kind: _kind, ...rest } = found;
    return {
      ...rest,
      id,
      sources: DEMO_ALSO_CF.has(rest.slug) ? ["modrinth", "curseforge"] : ["modrinth"],
      body:
        `## ${rest.title}\n\n${rest.description}\n\n- 支持 ${rest.gameVersions.join(" / ")}\n- 加载器：${rest.loaders.join(" / ") || "不限"}\n\n> 预览里的资料是本地示例，接上桌面版以后就是资源站的真实内容。` +
        `\n\n<!-- 演示：资源站正文里这种 HTML 不能当文字露出来 -->\n<center><img src=\"${demoShot(rest.title, 2)}\" alt=\"${rest.title} 预览图\"></center>\n\n<br>\n\n<center>把渲染重写一遍<br>帧数几乎翻倍</center>`,
      gallery: [1, 2, 3].map((i) => ({
        url: demoShot(rest.title, i),
        title: `${rest.title} 截图 ${i}`,
        description: "",
      })),
      sourceUrl: null,
      issuesUrl: null,
    };
  }

  async resVersions(id: string, gameVersion?: string | null, loader?: string | null): Promise<ResVersion[]> {
    // 卡片 id 带 mr:/cf: 前缀，演示数据里存的是裸 id
    const found = DEMO_RES.find((r) => r.id === bareId(id));
    if (!found) return [];
    // 跟桌面端一致：给了游戏版本就只留这个版本的条目
    const only = gameVersion ? found.gameVersions.filter((g) => g === gameVersion) : [];
    // 演示数据不覆盖所有版本：这个版本没有条目时退回全集，跟列表那边的处理一致
    const pool = only.length ? only : found.gameVersions.slice(0, 6);
    const rows: ResVersion[] = pool.map((gv: string, i: number) => ({
      id: `${id}-v${i}`,
      name: `${found.title} ${gv}`,
      versionNumber: gv,
      gameVersions: [gv],
      loaders: loader ? [loader] : found.loaders,
      datePublished: new Date(Date.now() - i * 86400000 * 9).toISOString(),
      downloads: 1200 + i * 340,
      source: "modrinth",
      // 演示：这份文件需要一个前置（Fabric 版就挂 Fabric 基础库）
      deps:
        i < 3 && found.loaders.includes("fabric")
          ? [{ id: "mr:fabric-api", title: "Fabric API", iconUrl: "", kind: "required" }]
          : [],
      file: { url: "https://example.invalid/demo.jar", filename: `${found.slug}-${gv}.jar`, size: 2400000 + i * 90000 },
    }));
    // 演示双源：这两个站都有的模组会多出 CurseForge 的那几条，用来看「按来源分段」
    if (DEMO_ALSO_CF.has(found.slug)) {
      rows.push(
        ...[0, 1].map((i) => {
          const gv = pool[0] ?? found.gameVersions[0] ?? "1.20.1";
          return {
            id: `cf:${found.slug}-${i}`,
            name: `${found.title} ${gv} (CurseForge)`,
            versionNumber: `${gv}-cf${i + 1}`,
            gameVersions: [gv],
            loaders: found.loaders,
            datePublished: new Date(Date.now() - (i + 1) * 86400000 * 5).toISOString(),
            downloads: 900 + i * 120,
            source: "curseforge",
            deps: [],
            file: { url: "https://example.invalid/demo-cf.jar", filename: `${found.slug}-${gv}-cf.jar`, size: 2300000 + i * 80000 },
          } satisfies ResVersion;
        }),
      );
    }
    return rows;
  }

  async resDownload(_url: string, _dir: string, filename: string, label: string, _size?: number | null): Promise<void> {
    this.spawn(`下载 ${label}`, "下载中", 18 * 1048576);
    window.setTimeout(() => {
      // 预览里没有真的落盘，只是让进度条走一遍
      void filename;
    }, 100);
  }

  async pickDir(kind: ResKind, id?: string | null): Promise<string | null> {
    const base = id ? `${this.envState.gameDir}\\versions\\${id}` : this.envState.gameDir;
    return `${base}\\${kind === "mod" ? "mods" : kind === "resourcepack" ? "resourcepacks" : "shaderpacks"}`;
  }

  async downloadDir(kind: ResKind, id?: string | null): Promise<string> {
    return (await this.pickDir(kind, id)) ?? this.envState.gameDir;
  }

  async perfPrefs(patch: { memoryAuto?: boolean; memoryMb?: number; threads?: number }): Promise<Env> {
    const env = this.envState;
    if (patch.memoryAuto !== undefined) env.memoryAuto = patch.memoryAuto;
    if (patch.memoryMb !== undefined) env.memoryMb = patch.memoryMb;
    if (patch.threads !== undefined) env.downloadThreads = patch.threads;
    return { ...env };
  }

  async musicAutoplay(on: boolean): Promise<Env> {
    this.envState.musicAutoplay = on;
    return { ...this.envState };
  }

  async downloadPrefs(ask?: boolean): Promise<Env> {
    if (ask !== undefined) this.envState = { ...this.envState, askDownloadDir: ask };
    return this.envState;
  }

  async gameVersions(): Promise<GameVersionOption[]> {
    // 预览里给一份像样的清单，形状跟 Mojang 那份一致（正式版 + 几个预览版）
    const releases = ["26.3", "26.2", "26.1", "1.21.9", "1.21.8", "1.21.4", "1.21.1", "1.20.6", "1.20.1", "1.19.2", "1.18.2", "1.16.5", "1.12.2", "1.8.9", "1.7.10", "1.6.4"];
    const snaps = ["26.3-snapshot-3", "26.3-snapshot-2", "1.21.9-pre1"];
    return [
      ...releases.map((id) => ({ id, type: "release" })),
      ...snaps.map((id) => ({ id, type: "snapshot" })),
    ];
  }

  async kernelPlugins(): Promise<KernelPlugin[]> {
    return [
      {
        id: "demo.jvm-flags",
        name: "示例：内存与 JVM 参数",
        version: "0.1.0",
        abi: 1,
        permissions: ["launch.args"],
        dir: `${this.envState.gameDir}\\plugins-kernel\\demo.jvm-flags`,
        dll: "demo.jvm_flags.dll",
        enabled: true,
        state: "正常",
      },
    ];
  }

  async kernelSetEnabled(_id: string, _enabled: boolean): Promise<void> {
    // 预览里没有真的动态库可加载
  }

  async kernelLog(): Promise<string[]> {
    return ["NovaLink Lumen Next 内核插件日志（预览模式不会真的加载 dll）"];
  }

  async checkDir(dir: string, kind: ResKind): Promise<DirHint> {
    const root = this.envState.gameDir;
    const expected = kind === "mod" ? "mods" : kind === "resourcepack" ? "resourcepacks" : "shaderpacks";
    const lower = dir.toLowerCase();
    return {
      dir,
      insideGame: lower.startsWith(root.toLowerCase()),
      correctFolder: lower.startsWith(`${root}\\${expected}`.toLowerCase()),
      gameDir: root,
      expectedFolder: expected,
      exists: true,
    };
  }

  async setUsername(name: string): Promise<Env> {
    this.envState = { ...this.envState, username: name };
    return this.env();
  }

  async appearance(patch: Partial<Appearance>): Promise<Appearance> {
    const next: Appearance = { ...this.envState.appearance, ...patch };
    if (next.theme !== "dark") next.theme = "light";
    this.envState = { ...this.envState, appearance: next };
    return next;
  }

  async music(list: Track[]): Promise<Track[]> {
    this.envState = { ...this.envState, music: list.slice() };
    return this.envState.music;
  }

  async pickMedia(kind: "image" | "video" | "audio" | "music" | "skin"): Promise<MediaPick | MediaPick[] | null> {
    // 预览里没有真的文件对话框：给一条示例，保证这套界面点得动
    if (kind === "music") {
      return ["梁祝 - 示例音乐.mp3", "River Flows in You - 示例音乐.mp3"].map((name, i) => ({
        path: `demo://media/${i}.mp3`,
        name,
        bytes: 3_200_000 + i * 100_000,
        durationMs: 230_000,
      }));
    }
    if (kind === "skin") {
      return { path: "demo://skin.png", name: "自定义皮肤.png", bytes: 4096, dataUrl: null, durationMs: null };
    }
    const name = kind === "video" ? "示例背景.mp4" : "示例背景.jpg";
    return { path: `demo://media/${name}`, name, bytes: 2_400_000, durationMs: null };
  }

  private ensureAccounts(): Account[] {
    if (!this.demoAccounts.length) {
      const base: Account =
        this.envState.account ?? {
          id: "offline:NovaLink",
          kind: "offline",
          name: "NovaLink",
          uuid: "demo",
          skin: null,
          slim: false,
        };
      this.demoAccounts = [{ ...base }];
    }
    return this.demoAccounts;
  }

  async accounts(): Promise<Account[]> {
    return this.ensureAccounts().map((a) => ({ ...a }));
  }

  async accountAdd(name: string): Promise<Env> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error("先给这个账号起个名字。");
    const id = `offline:${trimmed}`;
    const list = this.ensureAccounts();
    if (!list.some((a) => a.id === id)) {
      list.push({ id, kind: "offline", name: trimmed, uuid: "demo", skin: null, slim: false });
    }
    const fresh = list.find((a) => a.id === id)!;
    this.envState = { ...this.envState, username: fresh.name, account: { ...fresh } };
    return this.env();
  }

  async accountProfiles(id: string): Promise<Profile[]> {
    const one = this.envState.account;
    if (!one || one.id !== id) return [];
    return one.profiles ?? [];
  }

  async accountPick(id: string, uuid: string): Promise<Env> {
    const one = this.envState.account;
    if (!one || one.id !== id) return { ...this.envState };
    const target = (one.profiles ?? []).find((p) => p.uuid === uuid);
    if (target) {
      one.name = target.name;
      one.uuid = target.uuid;
      one.skin = target.skin;
      one.slim = target.slim;
      one.pickedProfile = target.uuid;
    }
    return { ...this.envState };
  }

  async accountSwitch(id: string): Promise<Env> {
    const a = this.ensureAccounts().find((x) => x.id === id);
    if (!a) throw new Error("这个账号已经不在了。");
    this.envState = { ...this.envState, username: a.name, account: { ...a } };
    return this.env();
  }

  async accountRename(id: string, name: string): Promise<Env> {
    const a = this.ensureAccounts().find((x) => x.id === id);
    if (!a) throw new Error("这个账号已经不在了。");
    const trimmed = name.trim();
    if (!trimmed) throw new Error("名字不能空着。");
    a.name = trimmed;
    if (this.envState.account?.id === id) {
      this.envState = { ...this.envState, username: trimmed, account: { ...a } };
    }
    return this.env();
  }

  async accountRemove(id: string): Promise<Env> {
    const list = this.ensureAccounts();
    const at = list.findIndex((x) => x.id === id);
    if (at >= 0) list.splice(at, 1);
    if (this.envState.account?.id === id) {
      const next = list[0] ?? null;
      this.envState = {
        ...this.envState,
        account: next ? { ...next } : null,
        username: next ? next.name : this.envState.username,
      };
    }
    return this.env();
  }

  async accountSkin(id: string): Promise<Env> {
    const a = this.ensureAccounts().find((x) => x.id === id);
    if (!a) throw new Error("这个账号已经不在了。");
    const pick = await this.pickMedia("skin");
    const one = Array.isArray(pick) ? pick[0] : pick;
    if (!one) throw new Error("没挑到皮肤图。");
    a.skin = one.dataUrl ?? null;
    if (this.envState.account?.id === id) {
      this.envState = { ...this.envState, account: { ...a } };
    }
    return this.env();
  }

  /** 预览里没有服务器可问，就当成「已经是最新」直接回现状 */
  async accountRefreshSkin(id?: string | null): Promise<Env> {
    if (id) {
      const a = this.ensureAccounts().find((x) => x.id === id);
      if (a && this.envState.account?.id === id) {
        this.envState = { ...this.envState, account: { ...a } };
      }
    }
    return this.env();
  }

  async accountUploadSkin(_id: string): Promise<void> {
    await new Promise<void>((resolve) => window.setTimeout(resolve, 700));
  }

  async tasks(): Promise<Task[]> {
    return this.snapshot();
  }

  async cancel(taskId: string): Promise<void> {
    const t = this.active.get(taskId);
    if (t && t.state === "running") t.state = "cancelled";
    this.publish();
  }

  async history(offset: number, limit: number): Promise<HistoryPage> {
    // 真机上这一页要读文件，慢一点才像；骨架条也正是为这段等待准备的
    await new Promise<void>((resolve) => window.setTimeout(resolve, 320));
    const items = this.demoHistory.slice(offset, offset + limit).map((e) => ({ ...e }));
    return { items, total: this.demoHistory.length };
  }

  async historyClear(): Promise<void> {
    await new Promise<void>((resolve) => window.setTimeout(resolve, 260));
    this.demoHistory = [];
  }

  private snapshot(): Task[] {
    return [...this.active.values()].map((t) => ({ ...t }));
  }

  /* ---- 整合包：预览里只走一遍进度，不真的落盘 ---- */
  async pickPack(): Promise<string | null> {
    return "C:\\Users\\demo\\Downloads\\更好的冒险.zip";
  }

  async packInstall(projectId: string, versionId: string): Promise<GameVersion> {
    const name = DEMO_RES.find((r) => r.id === projectId || r.slug === projectId)?.title ?? projectId;
    return this.fakePackInstall(name, versionId);
  }

  async packImport(path: string): Promise<GameVersion> {
    const name = path.split(/[\\/]/).pop()?.replace(/\.(mrpack|zip)$/i, "") ?? "导入的整合包";
    return this.fakePackInstall(name, "local");
  }

  private fakePackInstall(name: string, _versionId: string): GameVersion {
    this.spawn(`安装 ${name}`, "正在下载整合包", 260 * 1048576);
    const version: GameVersion = {
      id: name,
      type: "release",
      loader: "Fabric",
      mc: "1.21.1",
      javaMajor: 21,
      sizeMb: 268,
      ready: true,
      missing: [],
      lastPlayed: null,
      installedAt: Date.now(),
    };
    this.apps = [version, ...this.apps.filter((v) => v.id !== name)];
    return version;
  }

  /* ---- 插件：预览里给一份假市场，够把两个子页都走通 ---- */
  private pluginViews: PluginView[] = [
    {
      id: "demo.normal",
      name: "示例插件",
      version: "1.0.0",
      author: "NovaLink",
      description: "预览里的示例：一条钩子、一个主页挂载点。",
      hooks: ["app.startup", "kernel.launchArgs"],
      ui: ["home.afterCards"],
      services: [],
      entryUrl: "",
      cssUrl: null,
      enabled: true,
      disabledReason: null,
      healCount: 0,
      broken: null,
      dir: "",
    },
  ];

  private pluginLogEntries: PluginLogEntry[] = [];
  private pluginHealAt = new Map<string, number>();
  private pluginHealCount = new Map<string, number>();

  async pluginOpenFolder(_id: string): Promise<void> {
    /* 预览里没有真的文件夹 */
  }

  async scan(): Promise<Scene> {
    if (!this.pluginViews.some((p) => p.id === "demo.broken")) {
      this.pluginViews.push({
        id: "demo.broken",
        name: "出错示例",
        version: "0.1.0",
        author: "NovaLink",
        description: "预览里的坏插件：加载时就出错，会被自动停用。",
        hooks: [],
        ui: [],
        services: [],
        entryUrl: "",
        cssUrl: null,
        enabled: false,
        disabledReason: "init 失败：故意抛错（自愈演示）",
        healCount: 1,
        broken: null,
        dir: "",
      });
    }
    return {
      plugins: this.pluginViews.map((p) => ({ ...p })),
      hooks: ["app.startup", "app.routeChanged", "ui.themeChanged", "kernel.launchArgs", "kernel.afterLaunch", "kernel.gameExit"],
      mounts: ["home.afterCards", "nav.footer"],
      logPath: "",
      restartRecommended: false,
      report: [],
    };
  }

  async pluginSetEnabled(id: string, enabled: boolean): Promise<void> {
    const target = this.pluginViews.find((p) => p.id === id);
    if (target) {
      target.enabled = enabled;
      if (enabled) target.disabledReason = "";
    }
  }

  async examplePlugin(dir = ""): Promise<string> {
    return dir ? `${dir}\\hello.example` : "（预览里不真的写文件）hello.example";
  }
  async exampleInstall(): Promise<string> {
    return "hello.example";
  }
  async exportDocs(dir = ""): Promise<string> {
    return dir ? `${dir}\\novalink-plugin-docs` : "（预览里不真的写文件）novalink-plugin-docs";
  }
  async pluginScaffold(id: string): Promise<string> {
    // 预览里只是把卡片加进演示场景，让人看到「生成之后会多一个插件」
    this.pluginViews = [
      ...this.pluginViews,
      {
        id,
        name: id,
        version: "0.1.0",
        author: "You",
        description: "刚生成的骨架。",
        hooks: ["app.startup"],
        ui: ["home.afterCards"],
        services: [],
        entryUrl: "",
        cssUrl: null,
        enabled: true,
        disabledReason: null,
        healCount: 0,
        broken: null,
        dir: "",
      },
    ];
    return `plugins/${id}`;
  }

  async pluginRemove(id: string): Promise<void> {
    this.pluginViews = this.pluginViews.filter((p) => p.id !== id);
  }

  async pluginSource(id: string): Promise<string> {
    return DEMO_PLUGIN_SOURCE[id] ?? "";
  }

  async pluginStyle(): Promise<string | null> {
    return null;
  }

  async pluginHeal(id: string, kind: string, message: string, stack: string): Promise<PluginHealResult> {
    const target = this.pluginViews.find((p) => p.id === id);
    if (target) {
      target.enabled = false;
      target.disabledReason = message;
    }
    // 预览里也守一下熔断：两分钟内同一个插件再出错，就只记日志
    const last = Number(sessionStorage.getItem(`lumen.heal.${id}`) ?? 0);
    const fused = Date.now() - last < 120000;
    sessionStorage.setItem(`lumen.heal.${id}`, String(Date.now()));
    const count = (this.pluginHealCount.get(id) ?? 0) + 1;
    this.pluginHealCount.set(id, count);
    this.pluginLogEntries.unshift({ at: Date.now(), plugin: id, kind, message, stack, fused });
    return {
      action: fused ? "fused" : "restart",
      fused,
      markerOk: true,
      count,
      message: fused ? `${id} 又出错了，这次只记日志` : `${id} 出错了，已停用`,
    };
  }

  async pluginLog(limit = 40): Promise<PluginLogEntry[]> {
    return this.pluginLogEntries.slice(0, limit);
  }

  async pluginClearLog(): Promise<void> {
    this.pluginLogEntries = [];
  }

  async pluginMarket(_refresh?: boolean, query?: string): Promise<PluginMarketItem[]> {
    // 预览里没有真的 GitHub，但商店这张脸得能看：给三条演示数据，搜索也照常过滤
    const word = (query ?? "").trim().toLowerCase();
    return DEMO_MARKET.filter((m) =>
      word ? [m.name, m.description, m.repo, m.id].some((v) => v.toLowerCase().includes(word)) : true,
    ).map((m) => ({ ...m, installed: this.seenPlugins.has(m.id) }));
  }

  async pluginDoc(repo: string): Promise<PluginDoc> {
    const item = DEMO_MARKET.find((m) => m.repo === repo);
    await new Promise((resolve) => window.setTimeout(resolve, 180));
    return {
      repo,
      base: "https://example.invalid/",
      readme: [
        `# ${item?.name ?? repo}`,
        "",
        item?.description ?? "这个插件没写说明。",
        "",
        "## 它能做什么",
        "",
        "- 一条**钩子**：启动时把最近一次的世界备份时间写进日志",
        "- 一块**界面**：主页卡片列表末尾多一张「最近备份」卡",
        "",
        "## 怎么用",
        "",
        "1. 装好之后在「插件管理」里确认它是「在用」",
        "2. 回到主页，卡片列表末尾就是它挂上去的那张卡",
        "",
        "## 说明",
        "",
        "预览里的说明页是演示数据；真机上这里渲染的是仓库根目录的 README.md，正文里的截图可以直接点开看大图。",
      ].join("\n"),
    };
  }

  async pluginInstall(repo: string): Promise<PluginView> {
    const item = DEMO_MARKET.find((m) => m.repo === repo);
    if (!item) throw new Error("商店里没有这个仓库");
    await new Promise((resolve) => window.setTimeout(resolve, 700));
    const view: PluginView = {
      id: item.id,
      name: item.name,
      version: item.version,
      author: item.repo.split("/")[0],
      description: item.description,
      hooks: ["app.startup"],
      ui: ["home.afterCards"],
      services: [],
      entryUrl: "",
      cssUrl: null,
      enabled: true,
      disabledReason: null,
      healCount: 0,
      broken: null,
      dir: "",
    };
    this.seenPlugins.add(item.id);
    if (!this.pluginViews.some((p) => p.id === view.id)) this.pluginViews.push(view);
    return view;
  }

  async pluginImport(): Promise<PluginView | null> {
    return null;
  }

  async appRestart(): Promise<void> {
    // 预览环境没有真正的主进程可重启：刷新页面会把插件演示状态一起冲掉，
    // 这里只留一个标记，让自愈链路在浏览器里也能走完而不至于白屏。
    sessionStorage.setItem("lumen.mockRestart", String(Date.now()));
  }
}

class TauriCore implements LumenCore {
  logReport(id?: string | null): Promise<LogReport> {
    return this.invoke("lumen_log_report", { id: id ?? null });
  }

  setUsername(name: string): Promise<Env> {
    return this.invoke("lumen_set_username", { name });
  }

  accounts(): Promise<Account[]> {
    return this.invoke("lumen_accounts");
  }

  accountAdd(name: string): Promise<Env> {
    return this.invoke("lumen_account_add", { name });
  }

  accountSwitch(id: string): Promise<Env> {
    return this.invoke("lumen_account_switch", { id });
  }

  accountProfiles(id: string): Promise<Profile[]> {
    return this.invoke("lumen_account_profiles", { id });
  }

  accountPick(id: string, uuid: string): Promise<Env> {
    return this.invoke("lumen_account_pick", { id, uuid });
  }

  accountRename(id: string, name: string): Promise<Env> {
    return this.invoke("lumen_account_rename", { id, name });
  }

  accountRemove(id: string): Promise<Env> {
    return this.invoke("lumen_account_remove", { id });
  }

  accountSkin(id: string): Promise<Env> {
    return this.invoke("lumen_account_skin", { id });
  }

  accountRefreshSkin(id?: string | null): Promise<Env> {
    return this.invoke("lumen_account_refresh_skin", { id: id ?? null });
  }

  accountUploadSkin(id: string): Promise<void> {
    return this.invoke("lumen_account_upload_skin", { id });
  }

  appearance(patch: Partial<Appearance>): Promise<Appearance> {
    return this.invoke("lumen_appearance", {
      theme: patch.theme ?? null,
      accent: patch.accent ?? null,
      bgKind: patch.bgKind ?? null,
      bgPath: patch.bgPath ?? null,
      bgDim: patch.bgDim ?? null,
    });
  }

  music(list: Track[]): Promise<Track[]> {
    return this.invoke("lumen_music", { list });
  }

  pickMedia(kind: "image" | "video" | "audio" | "music" | "skin"): Promise<MediaPick | MediaPick[] | null> {
    return this.invoke("lumen_pick_media", { kind });
  }

  tasks(): Promise<Task[]> {
    return this.invoke("task_list");
  }

  cancel(taskId: string): Promise<void> {
    return this.invoke("task_cancel", { id: taskId });
  }

  history(offset: number, limit: number): Promise<HistoryPage> {
    return this.invoke("lumen_history", { offset, limit });
  }

  historyClear(): Promise<void> {
    return this.invoke("lumen_history_clear");
  }

  updateCheck(force = false): Promise<UpdateInfo> {
    return this.invoke("lumen_update_check", { force });
  }

  updatePrefs(patch: Partial<UpdatePrefs>): Promise<UpdatePrefs> {
    return this.invoke("lumen_update_prefs", {
      channel: patch.channel ?? null,
      auto: patch.auto ?? null,
    });
  }

  updateDownload(info: UpdateInfo): Promise<string> {
    return this.invoke("lumen_update_download", {
      url: info.downloadUrl,
      name: info.assetName,
      version: info.latest,
      size: info.size,
    });
  }

  updateInstall(path: string): Promise<void> {
    return this.invoke("lumen_update_install", { path });
  }

  welcomeDone(version: string): Promise<void> {
    return this.invoke("lumen_welcome_done", { version });
  }
  private invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    const b = bridge();
    if (!b) return Promise.reject(new Error("桌面核心没有连接"));
    return b.invoke<T>(cmd, args);
  }

  env(): Promise<Env> {
    return this.invoke("lumen_env");
  }
  scanJava(): Promise<JavaInfo[]> {
    return this.invoke("lumen_java_scan");
  }
  javaEnsure(needed: number, force?: boolean): Promise<string> {
    return this.invoke("lumen_java_ensure", { needed, force: force ?? false });
  }
  setJavaMode(mode: "auto" | "path", path?: string): Promise<Env> {
    return this.invoke("lumen_java_mode", { mode, path: path ?? null });
  }
  pickJava(): Promise<Env | null> {
    return this.invoke("lumen_pick_java");
  }
  versions(): Promise<GameVersion[]> {
    return this.invoke("lumen_versions");
  }
  disk(): Promise<number> {
    return this.invoke("lumen_disk");
  }
  remote(): Promise<RemoteVersion[]> {
    return this.invoke("lumen_remote");
  }
  versionInfo(id: string): Promise<VersionInfo> {
    return this.invoke("lumen_version_detail", { id });
  }
  loaders(id: string, refresh?: boolean): Promise<LoaderOption[]> {
    return this.invoke("lumen_loaders", { id, refresh: !!refresh });
  }
  fabricApi(id: string, loader: string): Promise<ApiVersion[]> {
    return this.invoke("lumen_fabric_api", { id, loader });
  }
  install(id: string, options?: InstallOptions): Promise<unknown> {
    return this.invoke("lumen_install", {
      id,
      loader: options?.loader ?? null,
      loaderVersion: options?.loaderVersion ?? null,
      fabricApi: options?.fabricApi ?? null,
      wantedName: options?.name?.trim() ? options.name.trim() : null,
    });
  }
  renameVersion(id: string, name: string): Promise<string> {
    return this.invoke("lumen_rename_version", { id, name });
  }
  cloneVersion(id: string): Promise<string> {
    return this.invoke("lumen_clone_version", { id });
  }
  setLastVersion(id: string): Promise<void> {
    return this.invoke("lumen_set_last_version", { id });
  }
  loginOffline(name: string): Promise<Env> {
    return this.invoke("lumen_login_offline", { name });
  }
  loginLittleSkin(server: string, email: string, password: string): Promise<Env> {
    return this.invoke("lumen_login_littleskin", { server, email, password });
  }
  msStart(): Promise<DeviceStart> {
    return this.invoke("lumen_login_ms_start");
  }
  msPoll(deviceCode: string): Promise<Env | null> {
    return this.invoke("lumen_login_ms_poll", { deviceCode });
  }
  msWindow(): Promise<void> {
    return this.invoke("lumen_login_window");
  }
  msWindowClose(): Promise<void> {
    return this.invoke("lumen_login_window_close");
  }
  msCode(code: string): Promise<Env> {
    return this.invoke("lumen_login_code", { code });
  }
  openWeb(url: string): Promise<void> {
    return this.invoke("lumen_open_web", { url });
  }
  logout(): Promise<Env> {
    return this.invoke("lumen_logout");
  }
  setMsClient(id: string): Promise<void> {
    return this.invoke("lumen_ms_client", { id });
  }
  repair(id: string): Promise<void> {
    return this.invoke("lumen_repair", { id });
  }
  launch(id: string, patch?: LaunchPatch | null): Promise<unknown> {
    return this.invoke("lumen_launch", { id, patch: patch ?? null });
  }
  gameState(): Promise<GameState> {
    return this.invoke("lumen_game_state");
  }
  killGame(): Promise<void> {
    return this.invoke("lumen_game_kill");
  }
  gameLog(id: string): Promise<string> {
    return this.invoke("lumen_game_log", { id });
  }
  remove(id: string, trash?: boolean): Promise<void> {
    return this.invoke("lumen_remove", { id, trash: trash ?? true });
  }
  reveal(id?: string): Promise<void> {
    return this.invoke("lumen_reveal", { id: id ?? null });
  }
  contents(id?: string | null): Promise<Contents> {
    return this.invoke("lumen_contents", { id: id ?? null });
  }
  addContents(kind: ContentKind, id?: string | null): Promise<number> {
    return this.invoke("lumen_add_contents", { kind, id: id ?? null });
  }
  removeContents(kind: ContentKind, names: string[], id?: string | null): Promise<number> {
    return this.invoke("lumen_remove_contents", { kind, names, id: id ?? null });
  }
  revealContents(kind: ContentKind, id?: string | null): Promise<void> {
    return this.invoke("lumen_reveal_contents", { kind, id: id ?? null });
  }
  gameDirs(): Promise<GameDirInfo[]> {
    return this.invoke("lumen_game_dirs");
  }
  pickGameDir(): Promise<string | null> {
    return this.invoke("lumen_pick_game_dir");
  }
  importGameDir(path: string): Promise<Env> {
    return this.invoke("lumen_import_game_dir", { path });
  }
  switchGameDir(path: string): Promise<Env> {
    return this.invoke("lumen_switch_game_dir", { path });
  }
  removeGameDir(path: string): Promise<Env> {
    return this.invoke("lumen_remove_game_dir", { path });
  }
  setIsolation(id: string | null, isolated: boolean): Promise<Env> {
    return this.invoke("lumen_version_isolation", { id, isolated });
  }
  resSearch(
    kind: ResKind,
    query: string,
    gameVersion: string | null,
    loader: string | null,
    offset: number,
    category: string | null = null,
  ): Promise<SearchPage> {
    return this.invoke("lumen_res_search", { kind, query, gameVersion, loader, offset, category });
  }
  resSearchMr(
    kind: ResKind,
    query: string,
    gameVersion: string | null,
    loader: string | null,
    offset: number,
    category: string | null = null,
  ): Promise<SearchPage> {
    return this.invoke("lumen_res_search_mr", { kind, query, gameVersion, loader, offset, category });
  }
  translate(texts: string[]): Promise<string[]> {
    return this.invoke("lumen_translate", { texts });
  }
  resPing(): Promise<MirrorPick[]> {
    return this.invoke("lumen_res_ping");
  }
  resProject(id: string): Promise<ProjectDetail> {
    return this.invoke("lumen_res_project", { id });
  }
  resVersions(id: string, gameVersion: string | null, loader: string | null): Promise<ResVersion[]> {
    return this.invoke("lumen_res_versions", { id, gameVersion, loader });
  }
  resDownload(url: string, dir: string, filename: string, label: string, size?: number | null): Promise<void> {
    return this.invoke("lumen_res_download", { url, dir, filename, label, size: size ?? null });
  }
  pickDir(kind: ResKind, id?: string | null): Promise<string | null> {
    return this.invoke("lumen_pick_dir", { kind, id: id ?? null });
  }
  downloadDir(kind: ResKind, id?: string | null): Promise<string> {
    return this.invoke("lumen_download_dir", { kind, id: id ?? null });
  }
  downloadPrefs(ask?: boolean): Promise<Env> {
    return this.invoke("lumen_download_prefs", { ask: ask ?? null });
  }

  perfPrefs(patch: { memoryAuto?: boolean; memoryMb?: number; threads?: number }): Promise<Env> {
    return this.invoke("lumen_perf_prefs", {
      memoryAuto: patch.memoryAuto ?? null,
      memoryMb: patch.memoryMb ?? null,
      downloadThreads: patch.threads ?? null,
    });
  }

  musicAutoplay(on: boolean): Promise<Env> {
    return this.invoke("lumen_music_autoplay", { on });
  }
  gameVersions(): Promise<GameVersionOption[]> {
    return this.invoke("lumen_game_versions");
  }
  kernelPlugins(): Promise<KernelPlugin[]> {
    return this.invoke("lumen_kernel_plugins");
  }
  kernelSetEnabled(id: string, enabled: boolean): Promise<void> {
    return this.invoke("lumen_kernel_plugin_set_enabled", { id, enabled });
  }
  async kernelLog(lines?: number): Promise<string[]> {
    return this.invoke("lumen_kernel_plugin_log", { lines: lines ?? 200 });
  }
  checkDir(dir: string, kind: ResKind): Promise<DirHint> {
    return this.invoke("lumen_check_dir", { dir, kind });
  }

  /* ---- 整合包 ---- */
  packInstall(projectId: string, versionId: string): Promise<GameVersion> {
    return this.invoke("lumen_pack_install", { projectId, versionId });
  }
  packImport(path: string): Promise<GameVersion> {
    return this.invoke("lumen_pack_import", { path });
  }
  pickPack(): Promise<string | null> {
    return this.invoke("lumen_pick_pack");
  }
  /* ---- 插件（新规范：plugin.toml + index.js） ---- */
  scan(): Promise<Scene> {
    return this.invoke("lumen_plugins_scan");
  }
  pluginSetEnabled(id: string, enabled: boolean): Promise<void> {
    return this.invoke("lumen_plugin_set_enabled", { id, enabled });
  }
  pluginRemove(id: string): Promise<void> {
    return this.invoke("lumen_plugin_remove", { id });
  }

  examplePlugin(dir?: string): Promise<string> {
    return this.invoke("lumen_example_plugin", { dir: dir ?? null });
  }
  exampleInstall(): Promise<string> {
    return this.invoke("lumen_example_install");
  }
  exportDocs(dir?: string): Promise<string> {
    return this.invoke("lumen_export_docs", { dir: dir ?? null });
  }
  pluginScaffold(id: string, name?: string): Promise<string> {
    return this.invoke("lumen_plugin_scaffold", { id, name: name ?? null });
  }
  pluginSource(id: string): Promise<string> {
    return this.invoke("lumen_plugin_source", { id });
  }
  pluginStyle(id: string): Promise<string | null> {
    return this.invoke("lumen_plugin_style", { id });
  }
  pluginHeal(id: string, kind: string, message: string, stack: string): Promise<PluginHealResult> {
    return this.invoke("lumen_plugin_heal", { id, kind, message, stack });
  }
  pluginLog(limit = 40): Promise<PluginLogEntry[]> {
    return this.invoke("lumen_plugin_log", { limit });
  }
  pluginClearLog(): Promise<void> {
    return this.invoke("lumen_plugin_clear_log");
  }
  pluginOpenFolder(id: string): Promise<void> {
    return this.invoke("lumen_plugin_open_folder", { id });
  }
  appRestart(): Promise<void> {
    return this.invoke("lumen_app_restart");
  }
  pluginMarket(refresh = false, query = ""): Promise<PluginMarketItem[]> {
    return this.invoke("lumen_plugin_market", { refresh, query });
  }
  pluginDoc(repo: string): Promise<PluginDoc> {
    return this.invoke("lumen_plugin_doc", { repo });
  }
  pluginInstall(repo: string): Promise<PluginView> {
    return this.invoke("lumen_plugin_install", { repo });
  }
  pluginImport(): Promise<PluginView | null> {
    return this.invoke("lumen_plugin_import");
  }
}

/** 预览用的插件源码：真的会被 import 执行，钩子与挂载都能看见效果 */
/** 预览里的商店条目：真机走 GitHub，这里给三条能点能装的演示数据 */
const DEMO_MARKET: PluginMarketItem[] = [
  {
    id: "acme.backup",
    name: "存档快照",
    description: "一键把当前世界的存档打一份，出事了能退回上一个节点。",
    repo: "acme/plugin-backup",
    stars: 128,
    version: "1.2.0",
    icon: null,
    minLauncher: "0.1.3",
    maxLauncher: null,
    installed: false,
    compatible: true,
    source: "GitHub",
  },
  {
    id: "acme.ping",
    name: "服务器延迟牌",
    description: "在主页挂一块小牌子，显示常玩的几个服务器现在多少毫秒。",
    repo: "acme/plugin-ping",
    stars: 86,
    version: "0.9.3",
    icon: null,
    minLauncher: "0.1.3",
    maxLauncher: null,
    installed: false,
    compatible: true,
    source: "GitHub",
  },
  {
    id: "acme.shelf",
    name: "整合包书架",
    description: "把装过的整合包排成一排，点一下就换成那个包。",
    repo: "acme/plugin-shelf",
    stars: 41,
    version: "2.1.0",
    icon: null,
    minLauncher: "0.1.3",
    maxLauncher: null,
    installed: false,
    compatible: true,
    source: "GitHub",
  },
];

const DEMO_PLUGIN_SOURCE: Record<string, string> = {
  "demo.normal": [
    "export async function init(host) {",
    "  host.log('示例插件起来了');",
    "  return {",
    "    hooks: {",
    "      'app.startup': async (payload, next) => { host.log('启动完成，版本数 ' + (payload.versions || 0)); return next(); },",
    "    },",
    "    ui: {",
    "      mount: () => {",
    "        const root = host.getMountPoint('home.afterCards');",
    "        if (!root) return;",
    "        root.innerHTML = '<div style=\"padding:14px 16px;border:1px solid var(--line);border-radius:12px;background:var(--surface-2);font-size:13px\">示例插件接管了这块地方：钩子在跑，界面也是它画的。</div>';",
    "        return () => { root.innerHTML = ''; };",
    "      },",
    "    },",
    "  };",
    "}",
  ].join("\n"),
};

/** 预览里谁在听任务变化（目前只有底栏）；真机上由 Tauri 事件推 */
const mockTaskListeners: ((tasks: Task[]) => void)[] = [];

/* ---------------- 组合入口与零散助手 ---------------- */

export function createCore(): LumenCore {
  return IS_TAURI ? new TauriCore() : new MockCore();
}

/** 后端抛出来的多是英文/技术文案，这里统一变成一句人话 */
export function friendly(e: unknown, fallback?: string): string {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  const text = raw.replace(/^Error:\s*/i, "").trim();
  if (!text) return fallback ?? "刚才那一步没成功，再试一次看看。";
  if (/fetch|network|Failed to fetch|timed? ?out/i.test(text)) {
    return "网络这会儿不太稳，等一会儿再试一次。";
  }
  return text.length > 160 ? text.slice(0, 157) + "…" : text;
}

/** 前端别处按这个名字订阅任务进度，内部就是 onProgress */
export function watchTasks(cb: (tasks: Task[]) => void): () => void {
  // 预览里没有主进程事件，得挂到 MockCore 自己那一串监听上，否则底部进度条永远不出现
  if (!IS_TAURI) {
    mockTaskListeners.push(cb);
    return () => {
      const at = mockTaskListeners.indexOf(cb);
      if (at >= 0) mockTaskListeners.splice(at, 1);
    };
  }
  return onProgress(cb);
}

export async function windowAction(action: string): Promise<void> {
  const core = bridge();
  if (!core) return;
  await core.invoke("window_action", { action });
}
