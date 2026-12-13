export interface GameVersion {
  id: string;
  type: string;
  loader: string | null;
  /** 真正的 Minecraft 版本号（目录名可以被用户改掉） */
  mc: string;
  javaMajor: number | null;
  sizeMb: number;
  ready: boolean;
  missing: string[];
  lastPlayed: number | null;
  installedAt: number;
}

export type RemoteKind = "release" | "snapshot" | "old_beta" | "old_alpha";

export interface RemoteVersion {
  id: string;
  kind: RemoteKind;
  released: string;
  url: string;
}

export interface Task {
  id: string;
  label: string;
  phase: string;
  done: number;
  total: number;
  /** 每秒多少字节，界面直接显示成 MB/s */
  speed: number;
  state: "running" | "done" | "error" | "cancelled";
  /** 没成功时的原因（哪一步、为什么），成功时是空串 */
  error?: string;
}

/** 进度中心里的一条记录：一次下载、一次启动，或者别的什么事 */
export interface HistoryEvent {
  id: string;
  /** 毫秒时间戳，界面按它算「几分钟前」 */
  at: number;
  /** download / launch / install / other */
  kind: string;
  title: string;
  detail: string;
  /** 成没成；旧记录可能没留，就是 null */
  ok: boolean | null;
  /** 花了多少毫秒，没计时就是 null */
  ms: number | null;
}

/** 一页历史：界面靠 total 判断还有没有更早的 */
export interface HistoryPage {
  items: HistoryEvent[];
  total: number;
}

export interface JavaInfo {
  path: string;
  version: string;
  major: number;
  source: string;
  managed: boolean;
}

export type AccountKind = "offline" | "littleskin" | "microsoft";

export interface Account {
  id: string;
  kind: AccountKind;
  name: string;
  uuid: string;
  /** 皮肤贴图：data:image/png;base64，离线账号没有就是 null */
  skin: string | null;
  slim: boolean;
  /**
   * 微软 / LittleSkin 账号下的全部角色。离线账号只有一个（就是它自己）。
   * 切换角色会一起换名字和皮肤，游戏里用的也是切换后的那个。
   */
  profiles?: Profile[];
  /** 当前选中的角色 uuid（等于 uuid 字段时就是主角色） */
  pickedProfile?: string | null;
}

export interface Profile {
  id: string;
  name: string;
  uuid: string;
  skin: string | null;
  slim: boolean;
  /** true 是正版 / LittleSkin 服务器认过的角色，false 是离线角色 */
  owned: boolean;
}

/** 界面外观：主题、强调色、背景 */
export interface Appearance {
  theme: "light" | "dark";
  /** `#RRGGBB`；空串表示默认绿 */
  accent: string;
  bgKind: "none" | "image" | "video";
  bgPath: string;
  /** 背景压暗 0–100 */
  bgDim: number;
}

export interface Track {
  path: string;
  name: string;
  durationMs?: number | null;
}

/** 从本机挑一个媒体文件（背景图 / 背景视频 / 音乐 / 皮肤） */
/** 日志里认出来的一条「问题」：标题给人看，evidence 留英文原文给翻译用 */
export interface LogFinding {
  kind: string;
  title: string;
  evidence: string;
  advice: string;
  line: number;
}

export interface LogReport {
  /** lumen | latest | crash | none */
  source: string;
  path: string;
  bytes: number;
  lines: number;
  findings: LogFinding[];
  tail: string[];
  modCount: number;
}
export interface MediaPick {
  path: string;
  name: string;
  bytes: number;
  /** 皮肤会带上，前端可以直接预览 */
  dataUrl?: string | null;
  durationMs?: number | null;
}

export interface DeviceStart {
  deviceCode: string;
  userCode: string;
  /** 不带码的基础网址，给「复制链接」用 */
  url: string;
  /** 带好验证码的完整链接，点了就直接落在确认页 */
  verificationUrlComplete?: string | null;
  expiresIn: number;
  interval: number;
}

/** 插件通过 kernel.launchArgs 交回来的改法：jvm 插到最前、game 追加到最后、env 并进进程环境 */
export interface LaunchPatch {
  jvm?: string[];
  game?: string[];
  env?: Record<string, string>;
}

export interface Env {
  gameDir: string;
  javaMode: "auto" | "path";
  javaPath: string | null;
  javaVersion: string | null;
  username: string;
  javas: JavaInfo[];
  lastVersion: string | null;
  msClientId: string;
  account: Account | null;
  appearance: Appearance;
  music: Track[];
  gameDirs: GameDirInfo[];
  isolatedDefault: boolean;
  isolatedVersions: string[];
  sharedVersions: string[];
  /** 本机版本号（后端的 Cargo version，前端不自己另写一份） */
  version: string;
  updateChannel: "stable" | "preview";
  autoCheckUpdate: boolean;
  /** 上一次打开时看到的版本；不等于当前版本说明刚更新过 */
  lastSeenVersion: string;
  /** 下载前先问一句放哪儿；关掉就直接落进对应的资源文件夹 */
  askDownloadDir: boolean;
  /** 启动时自动播放背景音乐 */
  musicAutoplay: boolean;
  /** 内存交给启动器按版本决定，还是用户指定 */
  memoryAuto: boolean;
  /** 指定内存（MB） */
  memoryMb: number;
  /** 同时下载的连接数；0 = 自动 */
  downloadThreads: number;
}

/** 启动器自己的更新信息（后端按发布通道挑出来的那一条） */
export interface UpdateInfo {
  current: string;
  channel: string;
  available: boolean;
  latest: string;
  notes: string;
  downloadUrl: string;
  size: number;
  assetName: string;
  publishedAt: string;
  repo: string;
  checkedAt: number;
  error: string | null;
}

export interface UpdatePrefs {
  version: string;
  channel: "stable" | "preview";
  auto: boolean;
  lastSeen: string;
}

export interface LoaderOption {
  key: string;
  name: string;
  supported: boolean;
  versions: string[];
  recommended: string | null;
  note: string;
  answered: boolean;
}

export interface ApiVersion {
  version: string;
  url: string;
  gameVersions: string[];
}

export interface VersionDetail {
  id: string;
  kind: string;
  javaMajor: number;
  totalBytes: number;
  clientBytes: number;
  assetBytes: number;
  libraryCount: number;
}

export interface VersionInfo {
  detail: VersionDetail;
  description: string;
}

export interface Crash {
  kind: string;
  summary: string;
  report: string;
}

export interface GameState {
  running: boolean;
  pid: number;
  version: string;
  started: number;
  exited: boolean;
  exitCode: number | null;
  crash: Crash | null;
}

export type View =
  | "home"
  | "versions"
  | "install"
  | "progress"
  | "settings"
  | "manage"
  | "plugins"
  | "plugdocs" | "changelog";

export type ContentKind = "mods" | "resourcepacks" | "shaderpacks" | "datapacks" | "saves";

export interface ContentItem {
  name: string;
  size: number;
  modified: number;
  dir: boolean;
  /** 包里自带的图标（data URL）；没有就是 null */
  icon?: string | null;
}

export interface Contents {
  mods: ContentItem[];
  resourcepacks: ContentItem[];
  shaderpacks: ContentItem[];
  datapacks: ContentItem[];
  saves: ContentItem[];
  root: string;
}

export const CONTENT_LABEL: Record<ContentKind, string> = {
  mods: "模组",
  resourcepacks: "材质包",
  shaderpacks: "光影",
  datapacks: "数据包",
  saves: "地图",
};

export const CONTENT_GLYPH: Record<ContentKind, string> = {
  mods: "package",
  resourcepacks: "palette",
  shaderpacks: "sun",
  datapacks: "box",
  saves: "map",
};

/* ---------------- 资源下载（模组 / 材质包 / 光影） ---------------- */

export type ResKind = "mod" | "resourcepack" | "shader" | "modpack";

export const RES_LABEL: Record<ResKind, string> = {
  mod: "模组",
  resourcepack: "材质包",
  shader: "光影",
  modpack: "整合包",
};

/** 这三类资源各自落的目录名（下载时默认定位到游戏目录里的它） */
export const RES_FOLDER: Record<ResKind, string> = {
  mod: "mods",
  resourcepack: "resourcepacks",
  shader: "shaderpacks",
  // 整合包不是「丢进某个目录」就算装好，它要解出一整个版本；这里只给提示框一个落脚点
  modpack: "modpacks",
};

export interface SearchItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  iconUrl: string | null;
  downloads: number;
  categories: string[];
  gameVersions: string[];
  loaders: string[];
  author: string;
  /** 这个条目出现在哪些平台上：modrinth / curseforge，两处都有就是两条 */
  sources?: string[];
  /** 以 CurseForge 的身份存在时的数字 id，用来取那一侧的版本 */
  curseforgeId?: number | null;
  /** 界面上显示的社区中文名（按需翻译后填进来） */
  titleZh?: string | null;
  /** 推荐条目：列表里永远排在最前面 */
  recommended?: boolean;
}

export interface SearchPage {
  items: SearchItem[];
  total: number;
  offset: number;
}

/**
 * 推荐条目排在最前面。顺序改动只影响展示，不动分页游标——
 * 下一页还是从原来的 offset 接着取，不会重复或漏项。
 */
export function pinRecommended(items: SearchItem[]): SearchItem[] {
  // 真实数据里没有「推荐」标记，这几个是社区公认的必装件，按名字认出来放前面
  const marked = items.map((item) =>
    item.recommended || KNOWN_PICKS.some((re) => re.test(item.title.trim()))
      ? { ...item, recommended: true }
      : item,
  );
  return marked
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const pin = Number(Boolean(b.item.recommended)) - Number(Boolean(a.item.recommended));
      return pin !== 0 ? pin : a.index - b.index;
    })
    .map((row) => row.item);
}

const KNOWN_PICKS = [
  /^sodium\b/i,
  /^iris shaders/i,
  /^fabric api\b/i,
  /^jei\b/i,
  /^roughly enough items/i,
  /^mod menu\b/i,
  /^lithium\b/i,
  /^create\b/i,
];

/** 当前走的是哪个镜像入口（测速之后选出来的） */
export interface MirrorPick {
  route: string;
  url: string;
  rttMs: number;
}

export interface GalleryImage {
  url: string;
  title: string;
  description: string;
}

export interface ProjectDetail {
  id: string;
  slug: string;
  title: string;
  description: string;
  body: string;
  iconUrl: string | null;
  gallery: GalleryImage[];
  categories: string[];
  downloads: number;
  gameVersions: string[];
  loaders: string[];
  sourceUrl: string | null;
  issuesUrl: string | null;
  author: string;
  sources?: string[];
}

export interface ResFile {
  url: string;
  filename: string;
  size: number;
}

export interface ResVersion {
  id: string;
  name: string;
  versionNumber: string;
  gameVersions: string[];
  loaders: string[];
  datePublished: string;
  downloads: number;
  file: ResFile | null;
  /** 这个文件来自哪个平台：modrinth / curseforge */
  source?: string;
  /** 这个文件需要的前置模组（已解析出名字与图标的才列出来） */
  deps?: Dep[];
}

/** 前置模组：点一下就跳到那个模组的卡片 */
export interface Dep {
  id: string;
  title: string;
  iconUrl: string;
  kind: string;
}

/** 选好的下载位置属于哪里：是否在游戏目录里、是不是该类资源该放的子目录 */
export interface DirHint {
  dir: string;
  insideGame: boolean;
  correctFolder: boolean;
  gameDir: string;
  expectedFolder: string;
  exists: boolean;
}

/** 下载页里「模组 / 材质包 / 光影」这一侧的浏览状态 */
export interface ResBrowser {
  kind: ResKind;
  /** 主页选中的那个版本，用来做筛选默认值与「推荐」 */
  homeVersion: string;
  items: SearchItem[] | null;
  total: number;
  /** 下一批从资源站的第几条开始；不能用 items.length —— 本地按类型筛会把它算少，翻页就会重复 */
  nextOffset: number;
  /** 已经翻到底了 */
  done: boolean;
  /** 正在取下一批：按钮位置换成骨架 */
  loadingMore: boolean;
  error: string | null;
  gameVersion: string;
  loader: string;
  category: string;
  query: string;
  /** 按版本筛出空结果后，自动退回「全部版本」并给一句说明 */
  fallback?: boolean;
  /** 资源站能筛的全部游戏版本（启动时取一次），用来铺版本下拉 */
  gameVersions?: GameVersionOption[];
}

/** 一个资源的详情浮层状态 */
export interface ResDetail {
  kind: ResKind;
  id: string;
  item: SearchItem | null;
  detail: ProjectDetail | null;
  /** 详情正文已经渲染成 HTML（Markdown 由查看器组件负责） */
  detailHtml: string;
  /** 详情原文（Markdown）；默认只渲染开头一句，展开时才给全文 */
  detailMd: string;
  /** 简介是否点了「展开全部」 */
  descOpen: boolean;
  versions: ResVersion[] | null;
  recommendedId: string | null;
  selectedVersion: string | null;
  error: string | null;
  gameVersion: string;
  loader: string;
  /** 已经展开的版本组；不在里面的组是折起来的 */
  openGroups: string[];
  /** 简介的中文版（点「翻译」之后才有） */
  descZh: string | null;
  /** 正在翻译简介 */
  translating: boolean;
  /** 按这个版本没找到文件时，把版本号记下来给一句说明 */
  versionHint?: string | null;
  /** 版本清单没拿到时的说明；有它就说明是网络那头的事，不是「没有文件」 */
  versionError?: string | null;
}

/** 下载前的提醒框（版本不匹配、放置位置不对都走它） */
export interface AskState {
  title: string;
  lines: string[];
  confirm: string;
  /** 取消按钮的字；不写就是「先不下载」 */
  cancel?: string;
}

export const VIEW_TITLE: Record<View, string> = {
  changelog: "更新日志",
  home: "主页",
  versions: "版本",
  install: "下载",
  progress: "进度",
  settings: "设置",
  manage: "管理",
  plugins: "插件",
  plugdocs: "插件文档",
};

export const KIND_LABEL: Record<string, string> = {
  release: "正式版",
  snapshot: "预览版",
  old_beta: "远古 Beta",
  old_alpha: "远古 Alpha",
  vanilla: "原版",
};

const HUES = [158, 206, 264, 22, 340, 96, 182, 40];

export function hueOf(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) % 100000;
  return HUES[h % HUES.length];
}

export function initialOf(id: string): string {
  // 版本号只留后两段（1.21.4 → 21.4），列表里一眼能分开
  const m = /^1\.(\d+)(?:\.(\d+))?/.exec(id);
  if (m) return m[2] ? `${m[1]}.${m[2]}` : m[1];
  const s = /^(\d+)\.(\d+)/.exec(id);
  if (s) return `${s[1]}.${s[2]}`;
  return id.replace(/[^0-9a-zA-Z]/g, "").slice(0, 3).toUpperCase() || "?";
}

export function tileStyle(seed: string): string {
  const h = hueOf(seed);
  return `--tile-h:${h};--tile:${`hsl(${h} 32% 94%)`};--tile-ink:${`hsl(${h} 42% 32%)`}`;
}

export function fmtDay(iso: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(iso);
  return m ? m[1] : iso;
}

export function fmtWhen(ms: number | null): string {
  if (!ms) return "还没启动过";
  const diff = Date.now() - ms;
  const min = Math.round(diff / 60000);
  if (min < 1) return "刚刚启动过";
  if (min < 60) return `${min} 分钟前启动过`;
  const hour = Math.round(min / 60);
  if (hour < 24) return `${hour} 小时前启动过`;
  const day = Math.round(hour / 24);
  if (day < 30) return `${day} 天前启动过`;
  return new Date(ms).toLocaleDateString("zh-CN");
}

/** 文件最后改动的时间：内容管理里用得上，不带"启动"字样 */
export function fmtAgo(ms: number): string {
  if (!ms) return "—";
  const diff = Date.now() - ms;
  const min = Math.round(diff / 60000);
  if (min < 1) return "刚刚";
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.round(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  const day = Math.round(hour / 24);
  if (day < 30) return `${day} 天前`;
  return new Date(ms).toLocaleDateString("zh-CN");
}

export function fmtSize(mb: number): string {
  if (!mb) return "—";
  if (mb < 1) return "<1 MB";
  if (mb < 1024) return `${Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}

export function fmtBytes(bytes: number): string {
  if (!bytes) return "—";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}

export function fmtSpeed(bps: number): string {
  if (!bps || bps < 1024) return "";
  if (bps < 1024 * 1024) return `${Math.round(bps / 1024)} KB/s`;
  return `${(bps / 1048576).toFixed(1)} MB/s`;
}

/**
 * 从任意版本名里认出开头的游戏版本号：`26.2生存` → `26.2`、`1.21.4 光影版` → `1.21.4`、
 * `26.2-fabric-0.20.1` → `26.2`；`26.4-rc-1`、`1.20.5-pre1` 这种是真版本号，原样留下。
 * 认不出来给空串 —— 空串比拿整段名字去匹配资源诚实。
 */
export function baseMc(raw: string | null | undefined): string {
  const hit = (raw ?? "").trim().match(/^\d+\.\d+(?:\.\d+)?(?:-(?:pre|rc|snapshot|experimental)(?:-?\d+)?)?/i);
  if (!hit) return "";
  return hit[0];
}

/** 版本里记的加载器是给人看的（`Fabric 0.16.5`），资源站要的是 `fabric` 这种短名 */
export function loaderKey(raw: string | null | undefined): string {
  const text = (raw ?? "").toLowerCase();
  if (!text) return "";
  if (text.includes("neoforge")) return "neoforge";
  if (text.includes("quilt")) return "quilt";
  if (text.includes("forge")) return "forge";
  if (text.includes("fabric")) return "fabric";
  return "";
}

export function detailLine(v: GameVersion): string {
  const bits: string[] = [];
  bits.push(v.loader ? v.loader : KIND_LABEL[v.type] ?? "原版");
  if (v.javaMajor) bits.push(`Java ${v.javaMajor}`);
  bits.push(fmtSize(v.sizeMb));
  return bits.join(" · ");
}

export function percentOf(task: Task): number {
  if (task.state === "done") return 100;
  if (!task.total) return 0;
  return Math.max(0, Math.min(100, Math.round((task.done / task.total) * 100)));
}
export interface GameDirInfo {
  path: string;
  name: string;
  versionCount: number;
  isolated: boolean;
  current: boolean;
}

export interface GameDirProgress {
  phase: string;
  label: string;
  done: number;
  total: number;
}

/* ---------------- 插件（市场里能装的扩展） ---------------- */

/** 市场里的一个插件：信息来自它自己的仓库，装之前就能看清它要什么版本 */
export interface PluginMarketItem {
  id: string;
  name: string;
  description: string;
  repo: string;
  stars: number;
  version: string;
  icon: string | null;
  /** 清单里可以注明支持范围；没写就是都能装 */
  minLauncher?: string | null;
  maxLauncher?: string | null;
  installed: boolean;
  /** 后端明确判过「装不了」时是 false；没说就是能装 */
  compatible?: boolean;
  /** 这次是从哪条线路取到的：官方 / 备用 1 … */
  source: string;
}

/** 商店卡片的说明页：仓库 README 原文 + 图片前缀 */
export interface PluginDoc {
  repo: string;
  readme: string;
  /** 相对图片要拼在这个前缀后面 */
  base: string;
}

/** 已经装在这台电脑上的插件 */
export interface PluginInfo {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  icon: string | null;
  repo: string | null;
  minLauncher: string;
  maxLauncher: string | null;
  enabled: boolean;
  compatible: boolean;
  installed: boolean;
  source: string | null;
  /** 有自己界面的插件才有 */
  entry: string | null;
  folder: string;
  /** 插件往界面上加的东西：侧边栏页、几个位置上的卡片、一段样式 */
  ui: PluginUi;
  /** 清单里声明的能力，调用宿主方法时逐条核对 */
  permissions: string[];
}

export interface PluginNavItem {
  id: string;
  title: string;
  icon: string;
  entry: string;
}

export interface PluginSlotItem {
  id: string;
  /** home / versions / downloads / settings */
  slot: string;
  title: string;
  entry: string;
  height: number;
}

export interface PluginUi {
  nav: PluginNavItem[];
  slots: PluginSlotItem[];
  style: string | null;
}

export interface PluginState {
  /** 当前启动器版本 */
  launcher: string;
  items: PluginInfo[];
  marketUrl: string;
}

/** 把「支持范围」说成一句人话，别让人自己拼 min / max */
export function supportsText(min: string | null | undefined, max: string | null | undefined): string {
  // 清单里可以完全不写版本范围，字段会缺省成 undefined，这里不能直接 trim。
  const lo = (min ?? "").trim();
  const hi = (max ?? "").trim();
  if (!lo && !hi) return "不限版本";
  if (lo && hi) return `${lo} – ${hi}`;
  if (lo) return `${lo} 以上`;
  return `${hi} 以下`;
}

/** 资源站能筛的游戏版本（启动时取一次全量清单） */
export interface GameVersionOption {
  id: string;
  type: string;
}

/** 内核插件：一个能改启动参数的动态库插件 */
export interface KernelPlugin {
  id: string;
  name: string;
  version: string;
  abi: number;
  permissions: string[];
  dir: string;
  dll: string;
  enabled: boolean;
  state: string;
}

/** 内核插件对某个钩子的回答 */
export interface KernelReply {
  id: string;
  reply: unknown;
}
/** 插件：一套统一的扩展点（钩子 / 界面挂载 / 服务） */
export interface PluginView {
  id: string;
  name: string;
  version: string;
  author: string | null;
  description: string | null;
  hooks: string[];
  /** 声明的界面挂载点 */
  ui: string[];
  services: string[];
  /** 入口脚本的地址；清单坏了是空串 */
  entryUrl: string;
  cssUrl: string | null;
  enabled: boolean;
  disabledReason: string | null;
  healCount: number;
  /** 清单有问题还没被禁用时的原因 */
  broken: string | null;
  dir: string;
}

export interface PluginHealResult {
  action: "restart" | "fused" | "disabled";
  fused: boolean;
  markerOk: boolean;
  count: number;
  message: string;
}

/** 扫描到的插件场景 */
export interface Scene {
  plugins: PluginView[];
  hooks: string[];
  mounts: string[];
  logPath: string;
  restartRecommended: boolean;
  /** 给人看的扫描小结 */
  report: string[];
}

export interface PluginLogEntry {
  at: number;
  plugin: string;
  kind: string;
  message: string;
  stack: string;
  fused: boolean;
}
