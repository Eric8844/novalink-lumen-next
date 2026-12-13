import specRaw from "../PLUGIN_SPEC.md?raw";
import { ddSelect } from "./dropdown";
import extensionsRaw from "../EXTENSIONS.md?raw";
import type {
  Account,
  ApiVersion,
  AskState,
  ContentItem,
  ContentKind,
  Contents,
  DeviceStart,
  ResBrowser,
  ResDetail,
  ResKind,
  Env,
  GameState,
  GameVersion,
  GameVersionOption,
  LoaderOption,
  LogReport,
  RemoteKind,
  RemoteVersion,
  Task,
  VersionInfo,
  View,
  GameDirInfo,
  GameDirProgress,
  HistoryEvent,
  PluginLogEntry,
  PluginMarketItem,
  PluginDoc,
  PluginView,
  Scene,
} from "./data";
import {
  baseMc,
  CONTENT_GLYPH,
  CONTENT_LABEL,
  detailLine,
  fmtAgo,
  fmtBytes,
  fmtDay,
  fmtSize,
  fmtSpeed,
  fmtWhen,
  initialOf,
  KIND_LABEL,
  percentOf,
  RES_LABEL,
  supportsText,
  tileStyle,
  VIEW_TITLE,
} from "./data";
import { icon, novaMark } from "./icons";
import { pluginSettingsSections } from "./pluginRuntime";
import { dlTabs, resFilters, resGrid } from "./res";
import { avatarHtml } from "./skin";
import { appearanceSection, musicSection, player, type AppearanceState } from "./appearance";
import { updateCard, VERSION_NOTES, type UpdateState, type WelcomeState } from "./update";
import shotHome from "./assets/shots/preview-home.png";
import shotDark from "./assets/shots/preview-dark-download.png";
import shotPlugins from "./assets/shots/preview-plugins.png";
import shotLook from "./assets/shots/preview-appearance.png";
import { renderMarkdown } from "./viewer";

export interface Sheet {
  id: string;
  info: VersionInfo | null;
  loaders: LoaderOption[] | null;
  loader: string;
  loaderVersion: string;
  apiVersions: ApiVersion[] | null;
  api: string;
  error: string | null;
  busy: boolean;
  /** 装好后想叫的名字，留空就用版本号 */
  name: string;
}

export interface ManageState {
  /** 正在管理哪个版本 */
  versionId: string;
  tab: ContentKind;
  contents: Contents | null;
  /** 选中的条目名 */
  selected: Set<string>;
  error: string | null;
  busy: boolean;
}

export interface Store {
  view: View;
  /** 插件文档页停在哪一页：规范 / 扩展点 */
  docsTab: "spec" | "ext";
  versions: GameVersion[];
  /** 游戏目录真实占用（MB），依赖与资源各算一次 */
  diskMb: number;
  remote: RemoteVersion[] | null;
  remoteError: string | null;
  env: Env | null;
  /** 资源站能筛的全部游戏版本；启动时取一次，够整个进程用 */
  gameVersions: GameVersionOption[];
  query: string;
  filter: "all" | "ready" | "broken";
  kind: "all" | RemoteKind;
  busy: string | null;
  tasks: Task[];
  /** 刚跑完的几条，进度页留一会儿给人看 */
  recentTasks: Task[];
  /** 进度中心已经读出来的历史（最新的在最前），一次只取一页 */
  history: HistoryEvent[];
  /** 历史一共多少条：比 history.length 大就说明还有更早的 */
  historyTotal: number;
  /** 正在取第一页：列表位置先摆骨架，别让页面空着 */
  historyBusy: boolean;
  /** 正在往后翻一页：按钮上的字换成「正在取…」 */
  historyLoadingMore: boolean;
  game: GameState | null;
  sheet: Sheet | null;
  showLog: boolean;
  log: string;
  login: LoginState | null;
  /** 正在装的那个版本：版本列表里先放一行骨架，界面立刻有反应 */
  installing: { id: string; label: string } | null;
  /** 版本列表里被勾中的版本 */
  selection: Set<string>;
  manage: ManageState | null;
  /** 下载页的分栏：游戏版本 / 模组 / 材质包 / 光影 */
  dlTab: ResKind | "game";
  res: ResBrowser | null;
  resDetail: ResDetail | null;
  ask: AskState | null;
  /** 设置页里显示当前走的镜像线路（测速后才有） */
  mirrorNote: string;
  /** 日志分析结果（抽屉用） */
  report: LogReport | null;
  reportBusy: boolean;
  /** 每条报错原文的中文意思（AI 翻译），点「翻译」后才有 */
  reportZh: string[] | null;
  /** 全部账号（null = 还没读到） */
  accounts: Account[] | null;
  /** 正在处理的账号操作，用来禁用按钮 */
  accountBusy: string | null;
  /** 正在导入音乐 */
  musicBusy: boolean;
  /** 背景音乐在不在放（底栏那个按钮用） */
  musicPlaying: boolean;
  /** 正在导入一个 .minecraft 文件夹时的阶段提示 */
  importing: GameDirProgress | null;
  /** 正在切换隔离设置的版本（null 表示默认那行） */
  isolationBusy: string | null;
  /** 设置页当前的分区 */
  setTab: SetTab;
  /** 扫描到的插件场景（null = 还没扫到） */
  plugins: Scene | null;
  /** 插件页停在哪一栏：商店 / 管理 */
  docBusy: "example" | "install" | "export" | null;
  pluginsTab: "market" | "manage" | "log" | "docs";
  /** 市场里捞到的插件；null = 还没查过 */
  pluginMarket: PluginMarketItem[] | null;
  pluginMarketError: string | null;
  /** 市场正在刷新 */
  pluginMarketBusy: boolean;
  /** 商店卡片的说明页；null = 停在列表上 */
  pluginDoc: PluginDoc | null;
  /** 正在取说明的仓库名，用来显示骨架 */
  pluginDocBusy: string;
  /** 市场搜索词 */
  pluginQuery: string;
  /** 正在装 / 动的那一个插件 id，用来禁按钮 */
  pluginBusy: string | null;
  /** 插件自愈日志（倒序，最新的在前） */
  pluginLog: PluginLogEntry[];
  /** 更新卡的状态（版本、通道、查到的结果） */
  update: UpdateState;
  /** 盖住整个界面的欢迎 / 更新说明（null = 不显示） */
  welcome: WelcomeState | null;
}

/** 设置页的四个分区：通用 / 游戏 / 外观 / 账号 */
export type SetTab = "general" | "game" | "look" | "account" | `plug:${string}`;

export type LoginMode = "offline" | "littleskin" | "microsoft";

/** 一套账号体系自己的输入与状态。切到别的体系时它原封不动，回来还是刚才敲的样子 */
export interface LoginForm {
  name: string;
  server: string;
  email: string;
  password: string;
  error: string | null;
  busy: boolean;
}

export interface LoginState {
  mode: LoginMode;
  forms: Record<LoginMode, LoginForm>;
  /** 正版登录拿到的设备码，等待在浏览器里确认 */
  device: DeviceStart | null;
  msClient: string;
}

/** 三套账号体系：界面上一次只处理其中一套，互不串味 */
export const LOGIN_SYSTEMS: { id: LoginMode; label: string; glyph: string; tag: string; detail: string }[] = [
  {
    id: "offline",
    label: "离线档案",
    glyph: "user",
    tag: "不用密码",
    detail: "名字和皮肤只存在这台电脑上。单机、自己人和局域网够用；进不了正版服务器，也不该拿它去登正版服。",
  },
  {
    id: "littleskin",
    label: "LittleSkin",
    glyph: "palette",
    tag: "皮肤站账号",
    detail: "账号在皮肤站注册，换了皮肤别人能看到。它和微软账号是两套东西：这里登的账号只对支持皮肤站的服务器有效。",
  },
  {
    id: "microsoft",
    label: "微软账号",
    glyph: "key",
    tag: "正版",
    detail: "就是 Minecraft 正版账号：能进正版服务器，皮肤存在微软那边，想改名字也得去微软改。",
  },
];

function tileCls(id: string): string {
  // 三个字符以上的角标（21.1 这类）用更小的字号，不然会顶到方块边上
  return initialOf(id).length > 2 ? "tile is-sm" : "tile";
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const NAV: { id: View; label: string; glyph: string }[] = [
  { id: "home", label: "主页", glyph: "home" },
  { id: "versions", label: "版本", glyph: "layers" },
  { id: "install", label: "下载", glyph: "download" },
  { id: "progress", label: "进度", glyph: "history" },
  { id: "plugins", label: "插件", glyph: "plug" },
  { id: "changelog", label: "更新日志", glyph: "spark" },
  { id: "settings", label: "设置", glyph: "settings" },
];

export function rail(s: Store): string {
  const running = s.tasks.filter((t) => t.state === "running").length;
  return `
  <div class="rail-brand">
    ${novaMark(20)}
    <span>Lumen <b>Next</b></span>
  </div>
  <nav class="nav-list">
    <span class="nav-ind" aria-hidden="true"></span>
    ${NAV.map((n) => {
      const on = s.view === n.id;
      const badge = n.id === "versions" && s.versions.length ? `<span class="nav-badge">${s.versions.length}</span>` : "";
      return `<button class="nav${on ? " is-on" : ""}" data-act="nav" data-view="${n.id}" aria-current="${on ? "page" : "false"}">
        ${icon(n.glyph, 17)}<span>${n.label}</span>${badge}
      </button>`;
    }).join("")}
  </nav>
  <div class="plug-mount" data-mount="nav.footer"></div>
  <div class="rail-bottom" id="rail-bottom">${railMusic(s)}</div>
  <div class="rail-foot" hidden>
    <p class="rail-note">${
      running
        ? `${running} 个任务正在跑`
        : s.game?.running
          ? `${s.game.version} 正在运行`
          : s.env?.username
            ? `以 ${s.env.username} 启动`
            : "还没有版本"
    }</p>
  </div>`;
}

/** 侧栏最下方那条音乐：没曲子时点它去设置里加 */
export function railMusic(s: Store): string {
  const track = player.current();
  if (!track) {
    return `<button class="rail-music is-idle" data-act="nav" data-view="settings" data-hint="去设置里加一首背景音乐">
      <span class="rm-ico">${icon("music", 15)}</span>
      <span class="rm-name">加音乐</span>
    </button>`;
  }
  return `<button class="rail-music${s.musicPlaying ? " is-playing" : ""}" data-act="music-toggle" data-hint="${s.musicPlaying ? "暂停" : "播放"} ${esc(track.name)}">
    <span class="rm-ico">${icon(s.musicPlaying ? "pause" : "play", 15)}</span>
    <span class="rm-name">${esc(track.name)}</span>
    <span class="rm-wave" aria-hidden="true"><i></i><i></i><i></i></span>
  </button>`;
}

const SHOT_POOL = [shotHome, shotDark, shotPlugins, shotLook];
const KIND_WORD: Record<string, { text: string; cls: string }> = {
  new: { text: "新增", cls: "is-new" },
  fix: { text: "修好", cls: "is-fix" },
  better: { text: "更好用", cls: "is-better" },
};

export function changelogPanel(_s: Store): string {
  const rows = VERSION_NOTES.filter((note) => versionAtMost(note.version, "0.1.3")).map((note, i) => {
    const items = note.items
      .map((item) => {
        const word = KIND_WORD[item.kind] ?? KIND_WORD.better;
        return `<li class="cl-item"><span class="cl-tag ${word.cls}">${word.text}</span><span>${esc(item.text)}</span></li>`;
      })
      .join("");
    return `<section class="cl-row">
      <div class="cl-text">
        <div class="cl-head"><span class="cl-ver">${esc(note.version)}</span><span class="cl-date">${esc(note.date)}</span><span class="cl-date">${esc(note.title.replace(/^[0-9.]+：/, ""))}</span></div>
        <ul class="cl-items">${items}</ul>
      </div>
      <div class="cl-shot"><img src="${SHOT_POOL[i % SHOT_POOL.length]}" alt="这一版的界面" loading="lazy" /></div>
    </section>`;
  }).join("");
  return `<div class="head">
    <div>
      <h1 class="head-title">更新日志</h1>
      <p class="head-sub">每一版改了什么都在这里，按时间从新到旧。</p>
    </div>
  </div>
  <div class="chlog">${rows}</div>`;
}

/** 主页右下角：这一版改了什么（三条）+ 入口卡 */
/** 一串版本号按段比较：0.1.10 > 0.1.3，不能按字符串比 */
function versionAtMost(a: string, b: string): boolean {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x < y;
  }
  return true;
}

function homeMore(s: Store): string {
  const note = VERSION_NOTES[0];
  const lines = note.items.slice(0, 3).map((item) => {
    const word = KIND_WORD[item.kind] ?? KIND_WORD.better;
    return `<span class="latest-line"><span class="cl-tag ${word.cls}">${word.text}</span><span>${esc(item.text)}</span></span>`;
  }).join("");
  // 主页只留「这一版改了什么」一张卡：快捷入口和它想表达的东西都在左侧栏，堆两排反而乱。
  return `<div class="home-more is-single">
    <button class="latest-card" data-act="nav" data-view="changelog">
      <div class="latest-body">
        <span class="latest-ver"><span class="latest-dot"></span>${esc(note.version)} · ${esc(note.updateTitle ?? note.title)}</span>
        ${lines}
      </div>
      <div class="latest-shot"><img src="${SHOT_POOL[0]}" alt="这一版的界面" loading="lazy" /></div>
    </button>
  </div>`;
}

export function panel(s: Store): string {
  const body =
    s.view === "changelog"
      ? changelogPanel(s)
      : s.view === "home"
      ? homePanel(s)
      : s.view === "install"
        ? installPanel(s)
        : s.view === "progress"
          ? progressPanel(s)
          : s.view === "settings"
            ? settingsPanel(s)
            : s.view === "manage"
              ? managePanel(s)
              : s.view === "plugins"
                ? pluginsPanel(s)
                : s.view === "plugdocs"
                  ? pluginDocsPanel(s)
                  : versionsPanel(s) +
                    '<div class="plug-mount" data-mount="versions.afterList"></div>';
  return body;
}

/* ---------------- 主页 ---------------- */

function homePanel(s: Store): string {
  const env = s.env;
  const ready = s.versions.filter((v) => v.ready);
  const picked = ready.find((v) => v.id === env?.lastVersion)?.id ?? ready[0]?.id ?? "";
  const account = env?.account ?? null;

  const versionItems = ready.length
    ? ready.map((v) => ({ kind: "opt" as const, value: v.id, label: `${v.id}${v.loader ? ` · ${v.loader}` : ""}` }))
    : [{ kind: "opt" as const, value: "", label: "还没有装好的版本" }];

  return `
  <div class="home">
    <div data-block="banner">${s.game?.running ? runningBanner(s.game) : ""}${s.game?.crash ? crashBanner(s) : ""}</div>

    <div class="home-stage">
      <div class="home-copy">
        <h1 class="home-greet" data-block="hello">${greetingHello(hiName(account))}</h1>
        <p class="home-poem home-sub" data-block="poem">${greetingPoem()}</p>
      </div>

      <div class="home-avatar" data-block="avatar">${avatarHtml(account)}</div>

      <div class="home-actions">
        <div class="home-version">
          ${ddSelect({
            act: "home-version",
            id: "home-version",
            items: versionItems,
            value: picked,
            disabled: !ready.length,
            cls: "dd-lg",
          })}
        </div>
        <button class="launch-btn" data-act="home-launch" da-live="${s.game?.running ? "1" : "0"}"${picked ? "" : " disabled"}>
          ${icon("play", 19)}<span data-slot="launch-label">${s.game?.running ? "游戏正在运行" : "启动游戏"}</span>
        </button>
      </div>

      <button class="account-chip" data-act="open-login" data-block="account">
        ${icon(account?.kind === "microsoft" ? "key" : account?.kind === "littleskin" ? "globe" : "user", 15)}
        <span>${esc(
          account
            ? `${account.name} · ${account.kind === "microsoft" ? "正版" : account.kind === "littleskin" ? "LittleSkin" : "离线"}`
            : "登录",
        )}</span>
      </button>
    </div>

    <div class="home-foot">
      <button class="home-card" data-act="nav" data-view="versions">
        <span class="home-card-ic">${icon("layers", 18)}</span>
        <b>${s.versions.length} 个版本</b>
        <span>${ready.length} 个可以启动</span>
      </button>
      <button class="home-card" data-act="nav" data-view="install">
        <span class="home-card-ic">${icon("download", 18)}</span>
        <b>装一个新版本</b>
        <span>全部版本都在这儿</span>
      </button>
      <button class="home-card" data-act="nav" data-view="settings">
        <span class="home-card-ic">${icon("cpu", 18)}</span>
        <b>${env ? `${env.javas.length} 份 Java` : "Java"}</b>
        <span>${esc(env?.javaVersion ?? "正在扫描")}</span>
      </button>
    </div>
    ${homeMore(s)}
    <div class="plug-mount" data-mount="home.afterCards"></div>
  </div>`;
}

/** 一天分六段，每段几句短诗；不用生僻字，读起来像人说的话 */
const POEMS: { until: number; hello: string; lines: string[] }[] = [
  {
    until: 5,
    hello: "夜深了",
    lines: ["灯还亮着，世界已经睡了。", "月亮知道你没睡，它也没走。", "把没做完的事留给明天，明天它还在。"],
  },
  {
    until: 11,
    hello: "早上好",
    lines: ["晨光落在窗沿上，慢慢来。", "今天很长，够你把想做的事做一半。", "先喝口水，再看屏幕。"],
  },
  {
    until: 14,
    hello: "中午好",
    lines: ["日头正高，别把自己也烤干。", "吃口热饭，模组不会跑。", "下午还长，不着急。"],
  },
  {
    until: 18,
    hello: "下午好",
    lines: ["光在慢慢变软，事情也在变顺。", "这一局打完，起来走两步。", "把想改的存档先存一下，再动手。"],
  },
  {
    until: 22,
    hello: "晚上好",
    lines: ["夜里适合做点自己的事。", "屏幕的光，刚好够照亮手边。", "今天能到这儿，已经不错了。"],
  },
  {
    until: 24,
    hello: "夜深了",
    lines: ["再玩一会儿就睡，真的。", "窗外很安静，正好想想明天。", "存档记得关，明天再开。"],
  },
];

function poemSlot() {
  const hour = new Date().getHours();
  return POEMS.find((p) => hour < p.until) ?? POEMS[POEMS.length - 1];
}

/** 标题行：早上好，小明 */
function greetingHello(name = "玩家"): string {
  return `<span class="hi-hello">${poemSlot().hello}</span><span class="hi-name">，${esc(name)}</span>`;
}

/**
 * 标题里那个名字：以登录的账号为准。
 * 没登录时不要再拿系统用户名顶上（那会显示成「早上好，Eric」却又写着「还没有登录」），
 * 直接请人登录。
 */
function hiName(account?: { name?: string } | null): string {
  const name = (account?.name ?? "").trim();
  return name || "请登录";
}

/** 标题下面那行诗：同一天同一时段固定一句，跨天换一句 */
function greetingPoem(): string {
  const slot = poemSlot();
  const day = Math.floor(Date.now() / 86_400_000);
  return esc(slot.lines[day % slot.lines.length]);
}

function greeting(name = "玩家"): string {
  return `${greetingHello(name)}<span class="home-poem">${greetingPoem()}</span>`;
}

/* ---------------- 登录 ---------------- */

export function loginHtml(s: Store): string {
  const login = s.login;
  if (!login) return "";
  const b = loginBlocks(s);
  return `
  <div class="login-scrim" data-act="close-login"></div>
  <section class="login" role="dialog" aria-modal="true" aria-label="登录">
    <header class="login-head">
      <div class="login-head-t">
        <h2>登录</h2>
        <p>三套账号各管各的：在这里只处理其中一套，换一套不会动到另一套。</p>
      </div>
      <button class="icon-btn" data-act="close-login" title="关闭">${icon("close", 15)}</button>
    </header>
    <div class="login-stage">
      <nav class="login-sys" data-block="tabs" aria-label="账号体系">${b.tabs}</nav>
      <div class="login-pane" data-block="body">${b.body}</div>
    </div>
    <footer class="login-foot" data-block="foot">${b.foot}</footer>
  </section>`;
}

/** 登录浮层分三块：左栏体系、右栏这一套的表单、底栏动作。切体系只换左栏高亮与右栏 */
export function loginBlocks(s: Store): Record<"tabs" | "body" | "foot", string> {
  const login = s.login!;
  const form = login.forms[login.mode];
  const system = LOGIN_SYSTEMS.find((x) => x.id === login.mode) ?? LOGIN_SYSTEMS[0];

  const tabs = LOGIN_SYSTEMS.map((sys) => {
    const own = login.forms[sys.id];
    const saved = (s.accounts ?? []).filter((a) => a.kind === sys.id).length;
    const current = s.env?.account?.kind === sys.id;
    const mark = own.busy
      ? `<span class="sys-count is-busy" title="正在登录">…</span>`
      : current
        ? `<span class="sys-count is-on" title="现在用的就是这套">在用</span>`
        : saved
          ? `<span class="sys-count" title="这套体系里记住了 ${saved} 个账号">${saved}</span>`
          : "";
    return `<button class="sys${login.mode === sys.id ? " is-on" : ""}" data-act="login-mode" data-mode="${sys.id}" aria-pressed="${login.mode === sys.id}">
      <span class="sys-ic">${icon(sys.glyph, 16)}</span>
      <span class="sys-main"><b>${sys.label}</b><small>${sys.tag}</small></span>
      ${mark}
    </button>`;
  }).join("");

  const body = `
    <div class="pane-h">
      <h3>${system.label}</h3>
      <p>${system.detail}</p>
    </div>
    <div class="pane-form">${loginForm(s, form)}</div>
    ${form.error ? `<div class="sheet-error">${icon("alert", 16)}<span>${esc(form.error)}</span></div>` : ""}
    ${loginSaved(s)}
    ${loginLogout(s)}`;

  return {
    tabs,
    body,
    foot: `<span class="foot-note">账号只存在这台电脑上</span>
      <button class="btn" data-act="close-login">关闭</button>`,
  };
}

/** 退出只属于正版和 LittleSkin：离线档案没有凭证可退，离线那栏就不放这个按钮 */
function loginLogout(s: Store): string {
  const me = s.env?.account ?? null;
  if (!me || me.kind !== s.login?.mode) return "";
  if (me.kind === "offline") return "";
  const isMs = me.kind === "microsoft";
  return `<div class="pane-logout">
    <span class="pane-logout-t">退出会把${isMs ? "微软那边回来的这张凭证" : "皮肤站这张凭证"}从这台电脑上删掉，游戏里就变回没登录的样子。</span>
    <button class="btn btn-sm btn-ghost" data-act="logout" data-kind="${me.kind}">${icon("logout", 14)}退出 ${isMs ? "微软账号" : "LittleSkin"}</button>
  </div>`;
}

/** 左栏那套体系自己的表单：字段、按钮、说明都只属于它 */
function loginForm(s: Store, form: LoginForm): string {
  const login = s.login!;
  const busy = form.busy;
  if (login.mode === "microsoft") {
    return `${msSteps(login)}
      ${
        login.device
          ? `<div class="device-code">
              <span class="device-code-label">在微软的窗口里如果没看到输入框，就把这串码填进去 <b>${esc(login.device.userCode)}</b></span>
              <div class="device-code-row">
                <button class="btn btn-xs" data-act="open-login-page">${icon("external", 13)}打开登录页</button>
                <button class="btn btn-xs" data-act="copy-code">复制这串码</button>
              </div>
              <span class="device-code-hint">${busy ? "正在等你确认…" : "确认之后这里会自动完成登录。"}</span>
            </div>`
          : `<button class="btn btn-primary btn-block" data-act="login-ms-start"${busy ? " disabled" : ""}>${busy ? "等你在登录窗口里点完…" : "打开微软登录窗口"}</button>`
      }
      ${
        login.msClient
          ? ""
          : `<details class="pane-adv"><summary>自定义应用 ID（一般不用填）</summary>
              <input id="login-client" class="inline-input mono" value="" placeholder="留空就用内置的那个" spellcheck="false" /></details>`
      }
      <p class="pane-hint">启动器看不到你的微软密码——登录是在微软自己的窗口里完成的，回来的只有一张凭证，存在这台电脑上。</p>`;
  }
  if (login.mode === "littleskin") {
    return `<div class="field"><label for="login-email">皮肤站邮箱</label>
        <input id="login-email" class="inline-input" value="${esc(form.email)}" placeholder="你在 littleskin.cn 注册的邮箱" spellcheck="false" autocomplete="username" /></div>
      <div class="field"><label for="login-password">密码</label>
        <input id="login-password" class="inline-input" type="password" value="${esc(form.password)}" placeholder="皮肤站密码" autocomplete="current-password" /></div>
      <button class="btn btn-primary btn-block" data-act="login-littleskin"${busy ? " disabled" : ""}>${busy ? "正在登录…" : "登录 LittleSkin"}</button>
      <p class="pane-hint">密码只在这一次登录里用；换回来的是凭证，密码不会被存下来。</p>`;
  }
  return `<div class="field"><label for="login-name">游戏里的名字</label>
      <input id="login-name" class="inline-input" value="${esc(form.name)}" placeholder="比如 Steve" maxlength="32" spellcheck="false" /></div>
    <button class="btn btn-primary btn-block" data-act="login-offline"${busy ? " disabled" : ""}>${busy ? "正在登录…" : "用这个名字开始"}</button>
    <p class="pane-hint">同一个名字可以有好几份档案，皮肤各挑各的；它们都只在这台电脑上有效。</p>`;
}

function msSteps(login: LoginState): string {
  const active = login.device ? 2 : 1;
  const steps = ["打开微软登录窗口", "在窗口里选账号、确认", "回来就登好了"];
  return `<ol class="ms-steps">${steps
    .map((text, index) => {
      const n = index + 1;
      const state = n < active ? " is-done" : n === active ? " is-on" : "";
      return `<li class="ms-step${state}"><span class="ms-step-n">${n < active ? icon("check", 12) : n}</span><span>${text}</span></li>`;
    })
    .join("")}</ol>`;
}

/** 只列这套体系自己记住的账号，别的体系的账号不出现在这里 */
function loginSaved(s: Store): string {
  const login = s.login!;
  const currentId = s.env?.account?.id ?? "";
  const list = (s.accounts ?? []).filter((a) => a.kind === login.mode);
  const rows = list.length
    ? list
        .map((a) => {
          const isCurrent = a.id === currentId;
          const face = a.skin
            ? `<span class="acct-face" style="${skinFaceStyle(a.skin)}"></span>`
            : `<span class="acct-face is-empty" style="${tileStyle(a.name)}">${esc(initialOf(a.name))}</span>`;
          return `<li class="psys-row${isCurrent ? " is-current" : ""}">
            ${face}
            <span class="psys-main"><b>${esc(a.name)}</b><small>${isCurrent ? "现在用的就是它" : "记在这台电脑上"}</small></span>
            ${isCurrent ? `<span class="psys-now">当前</span>` : `<button class="btn btn-xs" data-act="account-switch" data-id="${esc(a.id)}">用这个</button>`}
          </li>`;
        })
        .join("")
    : `<li class="psys-empty">这套体系里还没有账号。${login.mode === "microsoft" ? "上面登录一次就会留在这里。" : ""}</li>`;
  return `<div class="psys">
    <h4>这套体系里记住的账号</h4>
    <ul class="psys-list">${rows}</ul>
  </div>`;
}


/* ---------------- 版本 ---------------- */

function versionsPanel(s: Store): string {
  const b = versionsBlocks(s);
  return `
  <div class="head">
    <div class="head-title">
      <h1>${VIEW_TITLE.versions}</h1>
      <p class="head-sub">${esc(versionsSub(s))}</p>
    </div>
    <div class="head-tools">
      <label class="search">
        <span class="search-ic">${icon("search", 15)}</span>
        <input id="q" type="text" placeholder="搜索版本" value="${esc(s.query)}" spellcheck="false" autocomplete="off" />
      </label>
      <button class="btn" data-act="import-pack" title="选一个整合包文件，装成一份新版本">${icon("package", 15)}添加本地整合包</button>
      <button class="btn btn-primary" data-act="nav" data-view="install">${icon("plus", 15)}安装版本</button>
    </div>
  </div>
  <div data-block="banner">${b.banner}</div>
  <div data-block="chips">${b.chips}</div>
  <div data-block="bulk">${b.bulk}</div>
  <div data-block="list">${b.list}</div>`;
}

function versionsSub(s: Store): string {
  if (!s.versions.length) return "还没有版本，先装一个原版，或者把现有的游戏目录指过来";
  const ready = s.versions.filter((v) => v.ready).length;
  return `${s.versions.length} 个版本 · ${ready} 个可以启动`;
}

/** 登录/退出后只换这三块：问候语、皮肤模型、账号胶囊 */
export function homeAccountBlocks(s: Store): Record<"hello" | "avatar" | "account", string> {
  const env = s.env;
  const account = env?.account ?? null;
  return {
    hello: greetingHello(hiName(account)),
    avatar: avatarHtml(account),
    account: `${icon(account?.kind === "microsoft" ? "key" : account?.kind === "littleskin" ? "globe" : "user", 15)}
        <span>${esc(
          account
            ? `${account.name} · ${account.kind === "microsoft" ? "正版" : account.kind === "littleskin" ? "LittleSkin" : "离线"}`
            : "登录",
        )}</span>`,
  };
}
/** 主页只跟两件事一起变：运行/崩溃横幅、启动按钮的文字 */
export function homeBanner(s: Store): string {
  return `${s.game?.running ? runningBanner(s.game) : ""}${s.game?.crash ? crashBanner(s) : ""}`;
}

export function homeLaunchLabel(s: Store): string {
  return s.game?.running ? "游戏正在运行" : "启动游戏";
}
/** 版本页按块切分：切筛选只换 chips、勾选只换 bulk、拿到新数据才换 list */
export function versionsBlocks(s: Store): Record<"banner" | "chips" | "bulk" | "list", string> {
  const ready = s.versions.filter((v) => v.ready).length;
  return {
    banner: `${crashBanner(s)}${s.game?.running ? runningBanner(s.game) : ""}`,
    chips: s.versions.length
      ? `<div class="chips">
        ${chip(s, "all", "全部", s.versions.length)}
        ${chip(s, "ready", "可以启动", ready)}
        ${chip(s, "broken", "缺文件", s.versions.filter((v) => !v.ready).length)}
      </div>`
      : "",
    bulk: versionsBulk(s),
    list: s.versions.length === 0 && !s.installing ? emptyVersions() : listRegion(s),
  };
}

export function versionsBulk(s: Store): string {
  const n = s.selection.size;
  if (!n) return "";
  const all = filtered(s).length;
  return `<div class="bulkbar">
    <span class="bulkbar-n">已选 ${n} 个版本</span>
    <div class="bulkbar-acts">
      <button class="btn btn-xs" data-act="select-all">${n >= all ? "取消全选" : "全选"}</button>
      <button class="btn btn-xs" data-act="clear-selection">取消选择</button>
      <button class="btn btn-xs danger" data-act="bulk-remove">移出列表</button>
    </div>
  </div>`;
}

function crashBanner(s: Store): string {
  const crash = s.game?.crash;
  if (!crash) return "";
  return `
  <div class="crash">
    <span class="crash-ic">${icon("alert", 18)}</span>
    <div class="crash-main">
      <div class="crash-title">${esc(crash.kind)}</div>
      <div class="crash-sub ellip-2">${esc(crash.summary)}</div>
      ${s.showLog && s.log ? `<pre class="crash-log">${esc(s.log)}</pre>` : ""}
    </div>
    <div class="crash-acts">
      <button class="btn btn-xs" data-act="toggle-log">${s.showLog ? "收起日志" : "看日志"}</button>
      <button class="btn btn-xs" data-act="open-log">日志分析</button>
      ${crash.report ? `<button class="btn btn-xs" data-act="open-report">崩溃报告</button>` : ""}
      <button class="icon-btn" data-act="dismiss-crash" title="知道了">${icon("close", 14)}</button>
    </div>
  </div>`;
}

function runningBanner(game: GameState): string {
  const min = Math.max(0, Math.round((Date.now() - game.started) / 60000));
  return `
  <div class="running-bar">
    <span class="dock-pulse" aria-hidden="true"></span>
    <span class="running-text">${esc(game.version)} 正在运行 · 已开 ${min < 1 ? "不到一分钟" : `${min} 分钟`}</span>
    <button class="btn btn-xs danger" data-act="kill">强制关闭</button>
  </div>`;
}

function chip(s: Store, id: Store["filter"], label: string, n: number): string {
  const on = s.filter === id;
  return `<button class="chip${on ? " is-on" : ""}" data-act="filter" data-filter="${id}">${label}<span class="chip-n">${n}</span></button>`;
}

export function visibleVersions(s: Store): GameVersion[] {
  return filtered(s);
}

function filtered(s: Store): GameVersion[] {
  const q = s.query.trim().toLowerCase();
  return s.versions.filter((v) => {
    if (s.filter === "ready" && !v.ready) return false;
    if (s.filter === "broken" && v.ready) return false;
    if (!q) return true;
    return v.id.toLowerCase().includes(q) || (v.loader ?? "").toLowerCase().includes(q);
  });
}

/** 只重画这一段，搜索框与 chips 保持原样，光标不会掉 */
export function listRegion(s: Store): string {
  const list = filtered(s);
  const all = s.versions.length;
  const skeleton = s.installing ? skeletonRow(s.installing) : "";
  if (!list.length && !s.installing) {
    return `<div id="list-region"><div class="empty empty-sm">${icon("search", 22)}<h2>没有匹配的版本</h2><p>换个关键词，或者切回「全部」。</p></div></div>`;
  }
  const sig = `${s.filter}|${s.query.trim().toLowerCase()}`;
  return `<div id="list-region">
    ${skeleton ? `<div class="list">${skeleton}</div>` : ""}
    <div class="list vlist" data-vlist="versions" data-sig="${esc(sig)}" data-total="${list.length}"><div class="vface" data-vtop></div><div class="vbody" data-vbody></div><div class="vface" data-vbot></div></div>
    <div class="list-foot">
      <span>${list.length === all ? `共 ${all} 个版本` : `${list.length} / ${all} 个版本`}</span>
      <span class="list-foot-sum">磁盘 ${fmtSize(s.diskMb)}</span>
    </div>
  </div>`;
}

/** 点下安装的那一刻先放一行骨架，装好以后真行会顶上来 */
function skeletonRow(installing: { id: string; label: string }): string {
  return `<div class="row row-ver row-skel row-installing">
    <div class="tile"></div>
    <div class="row-main">
      <div class="row-name">${esc(installing.label)}<span class="tag tag-live">正在安装</span></div>
      <div class="row-meta"><span class="skel-line"></span></div>
    </div>
  </div>`;
}

/** 版本行：分窗渲染时 main 会逐段要它 */
export function versionRowHtml(v: GameVersion, s: Store): string {
  const bad = !v.ready;
  const live = !!s.game?.running && s.game.version === v.id;
  const picked = s.selection.has(v.id);
  const mc = baseMc(v.mc);
  return `
  <div class="row row-ver${bad ? " is-broken" : ""}${live ? " is-live" : ""}${picked ? " is-picked" : ""}" data-act="${bad || live ? "" : "launch"}" data-id="${esc(v.id)}">
    <button class="check${picked ? " is-on" : ""}" data-act="select-version" data-id="${esc(v.id)}" title="选中这个版本">${picked ? icon("check", 12) : ""}</button>
    <div class="${tileCls(v.id)}" style="${tileStyle(v.id)}"><span>${esc(initialOf(v.id))}</span></div>
    <div class="row-main">
      <div class="row-name">${esc(v.id)}${mc && mc !== v.id ? `<span class="row-mc" title="对应 Minecraft ${esc(mc)}">${esc(mc)}</span>` : ""}${bad ? `<span class="tag tag-warn">缺文件</span>` : ""}${live ? `<span class="tag tag-live">运行中</span>` : ""}</div>
      <div class="row-meta">${esc(detailLine(v))}${v.ready && v.lastPlayed ? `<span class="dot-sep">·</span>` : ""}<span class="row-when">${esc(v.ready ? fmtWhen(v.lastPlayed) : (v.missing.join(" · ") || "文件不完整"))}</span></div>
    </div>
    <div class="row-acts">
      <span class="row-open-hint" aria-hidden="true">启动</span>
      ${
        bad
          ? `<button class="btn btn-xs" data-act="repair" data-id="${esc(v.id)}">补全</button>`
          : live
            ? `<button class="btn btn-xs danger" data-act="kill">结束</button>`
            : `<button class="icon-btn" data-act="launch" data-id="${esc(v.id)}" title="启动">${icon("play", 16)}</button>`
      }
      <button class="icon-btn" data-act="open-manage" data-id="${esc(v.id)}" title="管理内容">${icon("layers", 16)}</button>
      <button class="icon-btn" data-act="rename-version" data-id="${esc(v.id)}" title="改个名字">${icon("edit", 16)}</button>
      <button class="icon-btn" data-act="clone-version" data-id="${esc(v.id)}" title="复制一份">${icon("copy", 16)}</button>
      <button class="icon-btn" data-act="reveal" data-id="${esc(v.id)}" title="打开所在目录">${icon("folder", 16)}</button>
      <button class="icon-btn danger" data-act="remove" data-id="${esc(v.id)}" title="移出列表">${icon("trash", 16)}</button>
    </div>
  </div>`;
}

function emptyVersions(): string {
  return `
  <div class="empty">
    <div class="empty-art">${novaMark(46)}</div>
    <h2>这里还很安静</h2>
    <p>Lumen Next 只做两件事：把版本管好，把游戏启动起来。<br />先从一份官方原版开始。</p>
    <div class="empty-acts">
      <button class="btn btn-primary" data-act="nav" data-view="install">${icon("download", 15)}安装一个版本</button>
      <button class="btn" data-act="reveal">${icon("folder", 15)}打开游戏目录</button>
    </div>
  </div>`;
}

/* ---------------- 安装 ---------------- */

/** 主页选中的版本；没选过就退回列表第一个（筛选默认值要用） */
function homeVersionOf(s: Store): string {
  // 主页选中的可能是改过名的版本，筛选资源要用真正的游戏版本号
  const looksMc = (v: string | undefined) => !!v && /^\d+\.\d+/.test(v);
  const picked = s.env?.lastVersion;
  const hit = picked ? s.versions.find((v) => v.id === picked) : undefined;
  const first = s.versions.find((v) => looksMc(v.mc));
  return [hit?.mc, picked, first?.mc].find((v) => looksMc(v ?? undefined)) ?? "";
}

/** 资源分栏还没拉到时先给个空壳，把筛选条与骨架的位置占住 */
function emptyRes(kind: ResKind, homeVersion: string, gameVersions: GameVersionOption[] = []): ResBrowser {
  return {
    kind,
    homeVersion,
    items: null,
    total: 0,
    nextOffset: 0,
    done: false,
    loadingMore: false,
    error: null,
    gameVersion: "all",
    loader: "all",
    category: "all",
    query: "",
    gameVersions,
  };
}

function installSearch(s: Store): { id: string; value: string; hint: string; action: string } {
  if (s.dlTab === "game") return { id: "q", value: s.query, hint: "搜索版本，例如 1.21", action: "reload-remote" };
  return {
    id: "rq",
    value: s.res?.query ?? "",
    hint: `搜索${RES_LABEL[s.dlTab]}`,
    action: "res-reload",
  };
}

/** 头部内容（不含外层 wrapper）：patchBlocks 换的是 wrapper 里的 innerHTML */
function installHeadInner(s: Store): string {
  const search = installSearch(s);
  return `
    <div class="head-title">
      <h1>${VIEW_TITLE.install}</h1>
      <p class="head-sub">${s.dlTab === "game" ? "官方全部版本 · 选好版本后可以再加模组加载器" : s.dlTab === "modpack" ? "整合包 · 装好就是一个能直接玩的版本，里面的模组和配置都备好了" : `${RES_LABEL[s.dlTab]} · 选好直接下到游戏目录里`}</p>
    </div>
    <div class="head-tools">
      <label class="search">
        <span class="search-ic">${icon("search", 15)}</span>
        <input id="${search.id}" type="text" placeholder="${esc(search.hint)}" value="${esc(search.value)}" spellcheck="false" autocomplete="off" />
      </label>
      <button class="btn" data-act="${search.action}">${icon("refresh", 15)}刷新</button>
    </div>`;
}

function installHead(s: Store): string {
  return `<div class="head" data-block="head">${installHeadInner(s)}</div>
  <div data-block="dltabs">${dlTabs(s)}</div>
  <div class="plug-mount" data-mount="downloads.afterTabs"></div>`;
}

function installPanel(s: Store): string {
  const head = installHead(s);

  if (s.dlTab !== "game") {
    const browser = s.res ?? emptyRes(s.dlTab, homeVersionOf(s), s.gameVersions);
    return `${head}
  <div data-block="dlregion"><div data-block="resfilters">${resFilters(browser)}</div>
  <div data-block="resgrid">${resGrid(browser)}</div></div>`;
  }

  return `${head}
  <div data-block="dlregion"><div data-block="chips">${kindChips(s)}</div>
  ${remoteBody(s)}</div>`;
}

function remoteBody(s: Store): string {
  if (s.remoteError) {
    return `<div id="list-region" class="empty empty-sm">${icon("alert", 22)}<h2>版本清单没有拿到</h2><p>${esc(s.remoteError)}</p>
      <div class="empty-acts"><button class="btn" data-act="reload-remote">再试一次</button></div></div>`;
  }
  if (!s.remote) {
    return `<div id="list-region" class="list">${Array.from({ length: 6 }, () => `<div class="row row-ver row-skel"></div>`).join("")}</div>`;
  }
  return remoteRegion(s);
}

/** 下载页里会单独变的那几块；game 分栏下资源相关三块给空串，patchBlocks 会跳过 */
export function installBlocks(s: Store): Record<"head" | "dltabs" | "dlregion" | "resfilters" | "resgrid", string> {
  const dltabs = dlTabs(s);
  if (s.dlTab !== "game") {
    const browser = s.res ?? emptyRes(s.dlTab, homeVersionOf(s), s.gameVersions);
    return {
      head: installHeadInner(s),
      dltabs,
      dlregion: `<div data-block="resfilters">${resFilters(browser)}</div>
  <div data-block="resgrid">${resGrid(browser)}</div>`,
      resfilters: resFilters(browser),
      resgrid: resGrid(browser),
    };
  }
  return {
    head: installHeadInner(s),
    dltabs,
    dlregion: `<div data-block="chips">${kindChips(s)}</div>
  ${remoteBody(s)}`,
    resfilters: "",
    resgrid: "",
  };
}

/** 分类按钮那一块的内容（页面切换分类时只换它） */
export function chipsBlock(s: Store): string {
  return s.view === "install" ? kindChips(s) : versionsBlocks(s).chips;
}
function kindChips(s: Store): string {
  const list = s.remote ?? [];
  const count = (k: RemoteKind) => list.filter((r) => r.kind === k).length;
  const one = (id: Store["kind"], label: string, n: number) =>
    `<button class="chip${s.kind === id ? " is-on" : ""}" data-act="kind" data-kind="${id}">${label}<span class="chip-n">${n}</span></button>`;
  return `<div class="chips">
    ${one("all", "全部", list.length)}
    ${one("release", "正式版", count("release"))}
    ${one("snapshot", "预览版", count("snapshot"))}
    ${one("old_beta", "远古 Beta", count("old_beta"))}
    ${one("old_alpha", "远古 Alpha", count("old_alpha"))}
  </div>`;
}

/** 远端清单只重画这一段 */
export function remoteRegion(s: Store): string {
  const list = remoteListItems(s);
  if (!list.length) {
    return `<div id="list-region"><div class="empty empty-sm">${icon("search", 22)}<h2>没有匹配的版本</h2><p>换个关键词，或者切到别的分类。</p></div></div>`;
  }
  // 九百多个版本不整段铺进 DOM：给个空壳，由 vlist 按滚动位置分窗渲染
  return `<div id="list-region"><div class="list vlist" data-vlist="remote" data-sig="${esc(remoteSig(s))}" data-total="${list.length}"><div class="vface" data-vtop></div><div class="vbody" data-vbody></div><div class="vface" data-vbot></div></div>
    <div class="list-foot"><span>共 ${list.length} 个版本</span><span class="list-foot-sum">正式版在前，同类里新的在前</span></div>
  </div>`;
}

/** 当前筛选下的官方版本列表（分窗渲染时 main 也要用同一份顺序） */
export function remoteListItems(s: Store): RemoteVersion[] {
  const q = s.query.trim().toLowerCase();
  return (s.remote ?? []).filter((r) => {
    if (s.kind !== "all" && r.kind !== s.kind) return false;
    if (!q) return true;
    return r.id.toLowerCase().includes(q);
  });
}

function remoteSig(s: Store): string {
  return `${s.kind}|${s.query.trim().toLowerCase()}`;
}

/** 一行官方版本；分窗渲染与整段渲染共用 */
export function remoteRowHtml(r: RemoteVersion, installedId: string | null, busy: boolean): string {
  return `<div class="row" data-id="${esc(r.id)}">
        <div class="${tileCls(r.id)}" style="${tileStyle(r.id)}"><span>${esc(initialOf(r.id))}</span></div>
        <div class="row-main">
          <div class="row-name">${esc(r.id)}<span class="tag tag-kind">${esc(KIND_LABEL[r.kind] ?? r.kind)}</span></div>
          <div class="row-meta">${esc(fmtDay(r.released))}</div>
        </div>
        <div class="row-acts">
          ${
            installedId
              ? `<span class="row-taken">已在库里</span>
                 <button class="btn btn-xs" data-act="clone-version" data-id="${esc(installedId)}" title="再复制一份：两份版本各用各的模组和存档">再装一份</button>`
              : `<button class="btn btn-xs${busy ? " is-busy" : ""}" data-act="open-sheet" data-id="${esc(r.id)}"${busy ? " disabled" : ""}>${busy ? "正在进行" : "安装"}</button>`
          }
        </div>
      </div>`;
}

/* ---------------- 安装详情 ---------------- */

/** 只重画浮层本身，下面的列表保持滚动位置 */
export function sheetRegion(s: Store): string {
  return sheetHtml(s);
}

/** 弹窗外壳只建一次，内容按块换，免得每次改动都重播入场动画 */
function sheetHtml(s: Store): string {
  const sheet = s.sheet;
  if (!sheet) return "";
  return `<div class="sheet-scrim" data-act="close-sheet"></div>
  <aside class="sheet" data-sheet-id="${esc(sheet.id)}" role="dialog" aria-modal="true" aria-label="安装 ${esc(sheet.id)}">${sheetInner(s)}</aside>`;
}

export function sheetInner(s: Store): string {
  const b = sheetBlocks(s);
  if (!b) return "";
  return `<div class="sheet-head" data-block="head">${b.head}</div>
  <div class="sheet-body">
    <div data-block="summary">${b.summary}</div>
    <div data-block="name">${b.name}</div>
    <div data-block="loaders">${b.loaders}</div>
    <div data-block="api">${b.api}</div>
  </div>
  <div class="sheet-foot" data-block="foot">${b.foot}</div>`;
}

export type SheetBlock = "head" | "summary" | "name" | "loaders" | "api" | "foot";

/**
 * 弹窗按块拆开：切加载器只换 loaders 与 api 两块，
 * 名字输入框、简介、底部按钮都不重建，焦点和滚动都不会跳。
 */
export function sheetBlocks(s: Store): Record<SheetBlock, string> | null {
  const sheet = s.sheet;
  if (!sheet) return null;
  const info = sheet.info;
  const detail = info?.detail;
  const loader = sheet.loaders?.find((l) => l.key === sheet.loader);

  const head = `
      <div class="${tileCls(sheet.id)}" style="${tileStyle(sheet.id)}"><span>${esc(initialOf(sheet.id))}</span></div>
      <div class="sheet-title">
        <h2>${esc(sheet.id)}</h2>
        <p>${detail ? `${esc(KIND_LABEL[detail.kind] ?? detail.kind)} · 需要 Java ${detail.javaMajor}` : "正在读取版本资料…"}</p>
      </div>
      <button class="icon-btn" data-act="close-sheet" title="关闭">${icon("close", 15)}</button>`;

  const summary = `${
    sheet.error ? `<div class="sheet-error">${icon("alert", 16)}<span>${esc(sheet.error)}</span></div>` : ""
  }${
    info
      ? `<p class="sheet-desc">${esc(info.description)}</p>
         <div class="facts">
           <div class="fact"><span>下载量</span><b>${fmtBytes(info.detail.totalBytes)}</b></div>
           <div class="fact"><span>核心文件</span><b>${fmtBytes(info.detail.clientBytes)}</b></div>
           <div class="fact"><span>资源文件</span><b>${fmtBytes(info.detail.assetBytes)}</b></div>
           <div class="fact"><span>依赖库</span><b>${info.detail.libraryCount} 个</b></div>
         </div>`
      : `<div class="sheet-skel"><span></span><span></span><span></span></div>`
  }`;

  const name = `
      <div class="field">
        <label for="sheet-name">装好以后叫什么</label>
        <input id="sheet-name" class="inline-input mono" data-act="sheet-name" value="${esc(sheet.name)}" placeholder="${esc(sheet.id)}" spellcheck="false" autocomplete="off" />
        <p class="field-hint">留空就用版本号；填了会存成这个名字，同一个版本可以装好几份。</p>
      </div>`;

  const loaders = `
      <div class="sect">模组加载器</div>
      ${
        sheet.loaders
          ? `<div class="loaders">${sheet.loaders
              .map((l) => {
                // 问不到 ≠ 不适配：没答复的那张卡给「重新查一次」，不给「不适配」
                const off = l.answered ? !l.supported : false;
                const on = l.answered && l.supported && sheet.loader === l.key;
                const label = !l.answered ? "这次没问到" : l.supported ? l.note : "不适配这个版本";
                return `<button class="loader${on ? " is-on" : ""}${off ? " is-off" : ""}" data-act="pick-loader" data-loader="${esc(l.key)}"${off ? " disabled" : ""}>
                  <span class="loader-name">${esc(l.name)}</span>
                  <span class="loader-note">${esc(label)}</span>
                  ${on ? `<span class="loader-tick">${icon("check", 13)}</span>` : ""}
                </button>`;
              })
              .join("")}
            <button class="loader${sheet.loader === "vanilla" ? " is-on" : ""}" data-act="pick-loader" data-loader="vanilla">
              <span class="loader-name">不加加载器</span>
              <span class="loader-note">纯净原版，最省事</span>
              ${sheet.loader === "vanilla" ? `<span class="loader-tick">${icon("check", 13)}</span>` : ""}
            </button>
          </div>`
          : `<div class="sheet-skel sheet-skel-sm"><span></span><span></span></div>`
      }
      ${
        sheet.loaders && sheet.loaders.some((l) => !l.answered)
          ? `<button class="link-retry" data-act="retry-loaders">有几个加载器这次没问到，重新查一次</button>`
          : ""
      }
      ${
        loader && loader.supported && loader.versions.length
          ? `<div class="field">
              <label for="loader-ver">${esc(loader.name)} 版本</label>
              ${ddSelect({
                act: "loader-version",
                id: "loader-ver",
                items: loader.versions.map((v) => ({
                  kind: "opt" as const,
                  value: v,
                  label: v === loader.recommended ? `${v}（推荐）` : v,
                })),
                value: sheet.loaderVersion || loader.recommended || loader.versions[0] || "",
              })}
            </div>`
          : ""
      }`;

  const api =
    sheet.loader === "fabric"
      ? `<div class="field">
          <label for="api-ver">Fabric API</label>
          ${
            sheet.apiVersions
              ? sheet.apiVersions.length
                ? `${ddSelect({
                    act: "api-version",
                    id: "api-ver",
                    items: sheet.apiVersions.map((a) => ({ kind: "opt" as const, value: a.version, label: a.version })),
                    value: sheet.api || sheet.apiVersions![0].version,
                  })}`
                : `<p class="field-hint">这个版本号暂时没有对应的 Fabric API。</p>`
              : `<p class="field-hint">正在查这个版本的 Fabric API…</p>`
          }
        </div>`
      : "";

  const foot = `
      <span class="sheet-note">${detail ? `下载 ${fmtBytes(detail.totalBytes)}` : ""}</span>
      <div class="sheet-acts">
        <button class="btn" data-act="close-sheet">取消</button>
        <button class="btn btn-primary" data-act="confirm-install"${sheet.busy || !sheet.loaders ? " disabled" : ""}>${
          sheet.busy ? "正在开始" : "开始安装"
        }</button>
      </div>`;

  return { head, summary, name, loaders, api, foot };
}

/* ---------------- 设置 ---------------- */

const SET_TABS: { id: SetTab; label: string; glyph: string }[] = [
  { id: "general", label: "通用", glyph: "settings" },
  { id: "game", label: "游戏", glyph: "cube" },
  { id: "look", label: "外观", glyph: "palette" },
  { id: "account", label: "账号", glyph: "user" },
];

function setTabs(s: Store): string {
  const btns = SET_TABS.map(
    (t) => `<button class="set-tab${s.setTab === t.id ? " is-on" : ""}" role="tab"
      aria-selected="${s.setTab === t.id}" data-act="set-tab" data-tab="${t.id}">${icon(t.glyph, 15)}<span>${t.label}</span></button>`,
  ).join("");
  // 插件也能往这里加一栏：标签顺序就是插件加载的顺序，点进去由它自己画内容
  const pluginTabs = pluginSettingsSections()
    .map((spec) => {
      const tab = `plug:${spec.id}`;
      return `<button class="set-tab${s.setTab === tab ? " is-on" : ""}" role="tab"
        aria-selected="${s.setTab === tab}" data-act="set-tab" data-tab="${esc(tab)}" data-plugin-tab="${esc(spec.id)}">${icon("plug", 15)}<span>${esc(spec.label)}</span></button>`;
    })
    .join("");
  return `<div class="set-tabs" role="tablist">${btns}${pluginTabs}</div>`;
}

/** 一张分区卡：标题行 + 若干行内容，行与行之间只有一条发丝线，不再各自带框 */
function setCard(glyph: string, title: string, hint: string, body: string): string {
  return `<section class="set-card">
    <header class="set-card-h">
      <span class="set-card-ic">${icon(glyph, 16)}</span>
      <span class="set-card-t"><b>${esc(title)}</b><span>${esc(hint)}</span></span>
    </header>
    ${body}
  </section>`;
}

function settingsPanel(s: Store): string {
  return `
  <div class="head">
    <div class="head-title">
      <h1>${VIEW_TITLE.settings}</h1>
      <p class="head-sub">数据和 Java 都留在这台电脑上</p>
    </div>
  </div>
  ${setTabs(s)}
  <div class="set-body" data-block="setbody">${settingsBody(s)}</div>`;
}

/** 当前分区的内容；主线程切分区时只换这一块 */
export function settingsBody(s: Store): string {
  if (s.setTab.startsWith("plug:")) {
    const id = s.setTab.slice(5);
    const spec = pluginSettingsSections().find((x) => x.id === id);
    if (!spec) {
      return `<section class="set-card">
        <header class="set-card-h"><span class="set-card-ic">${icon("alert", 16)}</span><span class="set-card-t"><b>这一栏不见了</b><span>提供它的插件被停用或删掉了，回到「插件」页重新启用即可。</span></span></header>
      </section>`;
    }
    return `<section class="set-card" data-plugin-section="${esc(id)}">
      <header class="set-card-h">
        <span class="set-card-ic">${icon("plug", 16)}</span>
        <span class="set-card-t"><b>${esc(spec.label)}</b><span>由插件「${esc(spec.plugin)}」提供，设置随插件一起保存</span></span>
      </header>
      <div class="plug-set-body" data-block="plugset"></div>
    </section>`;
  }
  if (s.setTab === "game") {
    return [
      setCard("folder", "游戏文件夹", "可以记住好几个 .minecraft，随时切过去", `<div data-block="gamedirs">${gameDirsSection(s)}</div>`),
      setCard("layers", "版本隔离", "隔离的版本各用自己的一份模组、材质包和存档", `<div data-block="isolation">${isolationSection(s)}</div>`),
      setCard("cpu", "Java", "每次启动都重新扫一遍本机，缺了会自己下一份", `<div data-block="java">${javaRegion(s)}</div>`),
      setCard("download", "下载", "默认直接落进对应的资源文件夹", `<div data-block="dlprefs">${downloadPrefsSection(s)}</div>`),
      `<div class="plug-mount" data-mount="settings.afterGame"></div>`,
    ].join("");
  }
  if (s.setTab === "look") {
    return [
      setCard("palette", "外观", "主题、强调色和背景", `<div data-block="appearance">${appearanceSection(appearanceState(s))}</div>`),
      setCard("note", "背景音乐", "从本机挑几首，列表循环播放", `<div data-block="music">${musicSection(appearanceState(s))}</div>`),
      `<div class="plug-mount" data-mount="settings.afterLook"></div>`,
    ].join("");
  }
  if (s.setTab === "account") {
    return (
      setCard("user", "账号", "三套账号分开放，各自的档案和皮肤互不干扰", `<div data-block="accounts">${accountsSection(s)}</div>`) +
      `<div class="plug-mount" data-mount="settings.afterAccount"></div>`
    );
  }
  return [
    setCard("settings", "通用", "启动名字、线路和日志", `<div data-block="general">${settingsGeneral(s)}</div>`),
    setCard("refresh", "更新", "什么时候问、要不要装，你说了算", `<div data-block="update">${updateCard(s.update)}</div>`),
    `<div class="plug-mount" data-mount="settings.afterGeneral"></div>`,
  ].join("");
}

/** 下载位置：默认不问，直接落进对应的资源文件夹；想自己挑的人打开这个开关 */
export function downloadPrefsSection(s: Store): string {
  const ask = s.env?.askDownloadDir ?? false;
  return `<div class="iso-row">
    <div class="iso-main">
      <div class="iso-title">下载时先问我放哪儿</div>
      <div class="iso-sub">${ask ? "每次下载都会弹出位置选择框" : "直接放进游戏目录的 mods / resourcepacks / shaderpacks"} · 位置跟着当前游戏目录走</div>
    </div>
    <button class="switch${ask ? " is-on" : ""}" role="switch" aria-checked="${ask}" data-act="download-ask" title="${
      ask ? "关掉：以后直接放到资源文件夹" : "打开：每次下载前先挑位置"
    }"><span class="switch-knob"></span></button>
  </div>`;
}

export function settingsGeneral(s: Store): string {
  const env = s.env;
  const ready = s.versions.filter((v) => v.ready).length;
  return `
    ${settingRow("user", "启动用名字", env ? `<span class="mono">${esc(env.username)}</span>` : "读取中…", `<button class="btn btn-xs" data-act="rename">改名</button>`, "username")}
    ${settingRow("layers", "已收录", `${s.versions.length} 个版本 · ${ready} 个可以启动`, "")}
    ${settingRow("globe", "资源镜像", s.mirrorNote || "正在挑最快的线路…", "")}
    ${settingRow("alert", "报错日志分析", "读最近一次日志，认出崩溃、模组冲突这类问题", `<button class="btn btn-xs" data-act="open-log">看看</button>`)}
    ${settingRow(
      "cpu",
      "内存",
      "自动按版本决定；也可以自己指定一个上限，改完下一局生效",
      `<span class="set-mini"><button class="switch${env?.memoryAuto !== false ? " is-on" : ""}" role="switch" aria-checked="${env?.memoryAuto !== false}" aria-label="自动决定内存" data-act="memory-auto"></button><span class="set-unit">自动</span></span>
       <label class="set-mini"><input class="set-num" type="number" min="512" max="65536" step="512" value="${env?.memoryMb ?? 4096}" data-act="memory-mb" ${env?.memoryAuto !== false ? "disabled" : ""} /><span class="set-unit">MB</span></label>`,
    )}
    ${settingRow(
      "download",
      "同时下载的连接数",
      "0 = 自动按文件大小切片；家里网不稳时调小一点",
      `<label class="set-mini"><input class="set-num" type="number" min="0" max="64" step="1" value="${env?.downloadThreads ?? 0}" data-act="download-threads" /><span class="set-unit">路</span></label>`,
    )}
    ${settingRow("info", "版本", `Lumen Next ${esc(env?.version ?? "0.0.0")} · 本地核心引擎`, "")}`;
}

/* ---------------- 账号 ---------------- */

/** 设置页里的外观 / 音乐两块共用这份状态 */
export function appearanceState(s: Store): AppearanceState {
  return {
    appearance: s.env?.appearance ?? null,
    music: s.env?.music ?? [],
    playing: player.playing,
    playingIndex: player.currentIndex,
    volume: player.level,
    musicBusy: s.musicBusy,
    musicAutoplay: s.env?.musicAutoplay !== false,
  };
}

const KIND_TEXT: Record<string, string> = {
  offline: "离线",
  littleskin: "LittleSkin",
  microsoft: "正版",
};

/** 头像用的脸：从 64×64 皮肤里裁出正面那张 8×8（放大 5 倍 = 40px） */
function skinFaceStyle(skin: string | null): string {
  if (!skin) return "";
  return `background-image:url(${skin});background-size:320px 320px;background-position:-40px -40px;image-rendering:pixelated`;
}

export function accountsSection(s: Store): string {
  const list = s.accounts ?? [];
  const current = s.env?.account ?? null;
  const currentId = current?.id ?? "";
  const rowOf = (a: Account): string => {
    const isCurrent = a.id === currentId;
    const busy = s.accountBusy === a.id;
    const face = a.skin
      ? `<span class="acct-face" style="${skinFaceStyle(a.skin)}"></span>`
      : `<span class="acct-face is-empty" style="${tileStyle(a.name)}">${esc(initialOf(a.name))}</span>`;
    const note = a.kind === "microsoft"
      ? "皮肤存在微软那边，换的时候会一起传上去"
      : a.skin
        ? "本地自定义皮肤"
        : "还没设皮肤，先用默认的";
    return `<li class="acct${isCurrent ? " is-current" : ""}${busy ? " is-busy" : ""}" data-id="${esc(a.id)}">
      ${face}
      <span class="acct-main">
        <b>${esc(a.name)}${isCurrent ? `<span class="acct-now">当前</span>` : ""}</b>
        <small>${note}</small>
      </span>
${(a.profiles ?? []).length > 1
        ? `<div class="acct-roles">${(a.profiles ?? [])
            .map((p) =>
              `<button class="role${p.uuid === a.uuid ? " is-on" : ""}" data-act="account-profile" data-id="${esc(a.id)}" data-uuid="${esc(p.uuid)}" title="${esc(p.name)}">${p.skin ? `<span class="role-face" style="${skinFaceStyle(p.skin)}"></span>` : ""}${esc(p.name)}</button>`,
            )
            .join("")}</div>`
        : ""}
      <span class="acct-acts">
        ${isCurrent ? "" : `<button class="btn btn-xs" data-act="account-switch" data-id="${esc(a.id)}">用这个</button>`}
        <button class="btn btn-xs ghost" data-act="account-skin" data-id="${esc(a.id)}">${a.kind === "microsoft" ? "换皮肤并上传" : "换皮肤"}</button>
        ${a.kind === "microsoft"
          ? `<button class="btn btn-xs ghost" data-act="account-upload-skin" data-id="${esc(a.id)}" title="把本地这张再传一次">重传到微软</button>`
          : ""}
        ${a.kind === "microsoft"
          ? `<span class="acct-fixed" title="正版名字归微软管，这里改不了">名字由微软定</span>`
          : `<button class="btn btn-xs ghost" data-act="account-rename" data-id="${esc(a.id)}">改名</button>`}
        <button class="btn btn-xs ghost" data-act="account-remove" data-id="${esc(a.id)}">删掉</button>
      </span>
    </li>`;
  };

  // 每个体系单独一块：谁家的账号、皮肤归谁管，都在这一块里说完
  const groups = LOGIN_SYSTEMS.map((sys) => {
    const own = list.filter((a) => a.kind === sys.id);
    const currentKind = current?.kind === sys.id;
    const rows = own.length
      ? own.map(rowOf).join("")
      : `<li class="acct-empty">这套体系里还没有账号${sys.id === "microsoft" ? "，登录一次就会留在这里" : ""}。</li>`;
    return `<div class="acct-group${currentKind ? " is-current" : ""}">
      <div class="acct-group-h">
        <span class="acct-group-ic">${icon(sys.glyph, 15)}</span>
        <span class="acct-group-t"><b>${sys.label}</b><small>${sys.tag}</small></span>
        <button class="btn btn-xs" data-act="account-login" data-mode="${sys.id}">${currentKind ? "换一个" : "登录"}</button>
      </div>
      <ul class="acct-list">${rows}</ul>
      ${
        sys.id === "offline"
          ? `<div class="acct-add">
              <input class="row-input" id="new-account" maxlength="32" placeholder="再多一个名字，比如 Alex" />
              <button class="btn btn-sm" data-act="account-add">加一个</button>
            </div>`
          : ""
      }
    </div>`;
  }).join("");

  return `
    <section class="sect" data-sect="accounts">
      <h2 class="sect-title">账号</h2>
      <p class="sect-note">三套账号各管各的：在哪一套里登录，只影响那一套的档案和皮肤，退出也不会带走别的。</p>
      <div class="acct-groups">${groups}</div>
    </section>`;
}

/* ---------------- 版本内容管理 ---------------- */

const KINDS: ContentKind[] = ["mods", "resourcepacks", "shaderpacks", "datapacks", "saves"];

function managePanel(s: Store): string {
  const m = s.manage;
  if (!m) return `<div class="head"><div class="head-title"><h1>管理</h1></div></div>`;
  const b = manageBlocks(s);
  return `
  <div data-block="mhead">${b.head}</div>
  <div class="mtabs" data-block="mtabs">${b.tabs}</div>
  <div data-block="mbulk">${b.bulk}</div>
  <div data-block="mlist">${b.list}</div>`;
}

export function manageBlocks(s: Store): Record<"head" | "tabs" | "bulk" | "list", string> {
  const m = s.manage;
  if (!m) return { head: "", tabs: "", bulk: "", list: "" };
  const head = `
  <div class="head" data-block="head">
    <div class="head-title">
      <button class="head-back" data-act="close-manage" title="回到版本列表">${icon("chevron", 16)}</button>
      <div>
        <h1>${esc(m.versionId)}</h1>
        <p class="head-sub ellip" title="${esc(m.contents?.root ?? "")}">${esc(m.contents?.root ?? "正在打开这个版本…")}　·　${versionIsolated(s.env, m.versionId) ? "这个版本是隔离的，只吃自己这一份内容" : "这个版本和别的版本共用一个目录"}</p>
      </div>
    </div>
    <div class="head-tools">
      <button class="btn" data-act="pick-content">${icon("plus", 15)}添加文件</button>
      <button class="btn btn-xs" data-act="reveal-content">${icon("folder", 14)}打开文件夹</button>
    </div>
  </div>`;
  const items: ContentItem[] = m.contents ? m.contents[m.tab] : [];
  const counts = (k: ContentKind) => (m.contents ? m.contents[k].length : 0);

  const tabs = KINDS.map((k) => {
    const on = m.tab === k;
    const n = counts(k);
    return `<button class="mtab${on ? " is-on" : ""}" data-act="manage-tab" data-kind="${k}">
      ${icon(CONTENT_GLYPH[k], 15)}<span>${CONTENT_LABEL[k]}</span>${m.contents ? `<span class="mtab-n">${n}</span>` : ""}
    </button>`;
  }).join("");

  const bulk = m.selected.size
    ? `<div class="bulkbar">
        <span class="bulkbar-n">已选 ${m.selected.size} 项</span>
        <div class="bulkbar-acts">
          <button class="btn btn-xs" data-act="select-all-content">${m.selected.size === items.length ? "取消全选" : "全选"}</button>
          <button class="btn btn-xs" data-act="clear-content-selection">取消选择</button>
          <button class="btn btn-xs danger" data-act="remove-content">删掉</button>
        </div>
      </div>`
    : "";

  let list: string;
  if (m.error) {
    list = `<div class="empty empty-sm">${icon("alert", 22)}<h2>没打开</h2><p>${esc(m.error)}</p></div>`;
  } else if (!m.contents) {
    list = `<div class="clist">${Array.from({ length: 4 })
      .map(() => `<div class="crow crow-skel"><span></span></div>`)
      .join("")}</div>`;
  } else if (!items.length) {
    list = `<div class="empty empty-sm">${icon(CONTENT_GLYPH[m.tab], 22)}<h2>这里还没有${CONTENT_LABEL[m.tab]}</h2>
      <p>把文件拖进来，或者点右上角「添加文件」。</p>
      <div class="empty-acts"><button class="btn btn-primary" data-act="pick-content">${icon("plus", 15)}添加文件</button></div></div>`;
  } else {
    const sig = `${m.versionId}|${m.tab}|${items.length}`;
    list = `<div class="clist vlist" data-vlist="contents" data-sig="${esc(sig)}" data-total="${items.length}"><div class="vface" data-vtop></div><div class="vbody" data-vbody></div><div class="vface" data-vbot></div></div>
      <div class="list-foot"><span>共 ${items.length} 项</span><span class="list-foot-sum">共 ${fmtBytes(items.reduce((n, i) => n + i.size, 0))}</span></div>`;
  }

  return { head, tabs, bulk, list };
}

/** 当前分类下的内容条目（分窗渲染时 main 用） */
export function manageItems(s: Store): ContentItem[] {
  const m = s.manage;
  return m?.contents ? m.contents[m.tab] : [];
}

export function contentRow(it: ContentItem, m: ManageState): string {
  const picked = m.selected.has(it.name);
  const art = it.icon
    ? `<img src="${esc(it.icon)}" alt="" loading="lazy" />`
    : icon(it.dir ? "folder" : CONTENT_GLYPH[m.tab], 16);
  return `<div class="crow${picked ? " is-picked" : ""}" data-act="open-content-card" data-name="${esc(it.name)}">
    <button class="check${picked ? " is-on" : ""}" data-act="toggle-content" data-name="${esc(it.name)}" title="选中">${picked ? icon("check", 12) : ""}</button>
    <span class="ctile${it.dir ? " is-dir" : ""}${it.icon ? " has-art" : ""}">${art}</span>
    <span class="crow-name ellip" title="${esc(it.name)}">${esc(it.name)}</span>
    <span class="crow-size">${fmtBytes(it.size)}</span>
    <span class="crow-when">${esc(fmtAgo(it.modified))}</span>
  </div>`;
}

export function javaRegion(s: Store): string {
  const env = s.env;
  if (!env) return `<div class="list"><div class="row row-skel"></div></div>`;
  const autoOn = env.javaMode === "auto";
  const rows = env.javas
    .map((j) => {
      const on = env.javaMode === "path" && env.javaPath === j.path;
      return `<div class="java-row${on ? " is-on" : ""}" data-act="pick-java-item" data-path="${esc(j.path)}">
        <span class="java-dot" aria-hidden="true"></span>
        <div class="java-main">
          <div class="java-title">Java ${j.major} <span class="java-ver">${esc(j.version)}</span></div>
          <div class="java-path ellip" title="${esc(j.path)}">${esc(j.path)}</div>
        </div>
        <span class="java-src">${esc(j.source)}</span>
      </div>`;
    })
    .join("");

  return `
  <div class="java-list">
    <div class="java-row${autoOn ? " is-on" : ""}" data-act="java-auto">
      <span class="java-dot" aria-hidden="true"></span>
      <div class="java-main">
        <div class="java-title">自动选择</div>
        <div class="java-path">启动时按版本需要挑一份刚好够用的 Java，没有就自己下一份。</div>
      </div>
      <span class="java-src">推荐</span>
    </div>
    ${rows || `<div class="java-empty">本机没有找到 Java。启动游戏时会自动下载一份。</div>`}
  </div>
  <div class="java-acts">
    <button class="btn btn-xs" data-act="ensure-java">${icon("download", 13)}补一份 Java</button>
    <button class="btn btn-xs" data-act="rescan-java">${icon("refresh", 13)}重新扫描</button>
    <button class="btn btn-xs" data-act="pick-java">${icon("folder", 13)}指定一份</button>
  </div>`;
}

function settingRow(glyph: string, title: string, value: string, action: string, slot?: string): string {
  return `<div class="setting">
    <span class="setting-ic">${icon(glyph, 17)}</span>
    <div class="setting-text"><div class="setting-title">${esc(title)}</div><div class="setting-value"${slot ? ` data-slot="${slot}"` : ""}>${value}</div></div>
    <div class="setting-acts">${action}</div>
  </div>`;
}

/* ---------------- 全局进度 ---------------- */

export function runningTasks(tasks: Task[]): Task[] {
  // 完成的再留一会儿：让进度条能走到 100% 再消失，核心那边 2 秒后才把它移出列表
  return tasks.filter((t) => t.state === "running" || t.state === "done" || t.state === "error");
}

/** 每行都带 data-task，主线程按 id 就地更新，不整体重建 */
export function dockRowHtml(t: Task): string {
  const pct = percentOf(t);
  // 失败的那几秒里把原因留在行上：只写「中断」等于什么都没说
  const failed = t.state === "error";
  const note = failed && t.error ? t.error : t.phase;
  return `<div class="dock-row${failed ? " is-bad" : ""}" data-task="${esc(t.id)}" data-task-id="${esc(t.id)}" data-act="dock-row">
    <span class="dock-pulse" aria-hidden="true"></span>
    <span class="dock-label ellip" data-slot="label">${esc(t.label)}</span>
    <span class="dock-phase ellip" data-slot="phase" title="${esc(note)}">${esc(note)}</span>
    <span class="dock-speed" data-slot="speed">${esc(fmtSpeed(t.speed))}</span>
    <span class="dock-pct" data-slot="pct">${pct}%</span>
    <button class="icon-btn dock-x" data-act="cancel" data-task="${esc(t.id)}" title="停下">${icon("close", 13)}</button>
    <div class="dock-bar"><span data-slot="bar" style="width:${pct}%"></span></div>
  </div>`;
}

export function dockHtml(tasks: Task[]): string {
  const live = runningTasks(tasks);
  if (!live.length) return "";
  const rest = live.length > 2 ? `<div class="dock-more">还有 ${live.length - 2} 个任务在排队</div>` : "";
  return `<div class="dock" role="status" aria-live="polite">${live.slice(0, 2).map(dockRowHtml).join("")}${rest}</div>`;
}
/* ---------------- 进度中心 ---------------- */

/** 这一页看的是「多久以前」，精确到秒没意义，写成「3 分钟前」更好读 */
function histAgo(at: number): string {
  if (!at) return "时间不详";
  const diff = Math.max(0, Date.now() - at);
  const min = Math.floor(diff / 60000);
  if (min < 1) return "刚刚";
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  const day = Math.floor(hour / 24);
  if (day === 1) return "昨天";
  if (day < 30) return `${day} 天前`;
  return new Date(at).toLocaleDateString("zh-CN");
}

/** 花了多久：一秒之内的写毫秒，不然「0 秒」看着像没跑 */
function histCost(ms: number | null): string {
  if (!ms || ms <= 0) return "";
  if (ms < 1000) return `${ms} 毫秒`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)} 秒`;
  return `${Math.round(ms / 60000)} 分钟`;
}

function histGlyph(kind: string): string {
  if (kind === "launch") return "play";
  if (kind === "download") return "download";
  if (kind === "install") return "package";
  return "note";
}

function histKindLabel(kind: string): string {
  if (kind === "launch") return "一次启动";
  if (kind === "download") return "一次下载";
  if (kind === "install") return "一次安装";
  return "一件事";
}

function histRow(e: HistoryEvent): string {
  const tag =
    e.ok === true
      ? `<span class="hist-tag is-ok">成功</span>`
      : e.ok === false
        ? `<span class="hist-tag is-bad">失败</span>`
        : "";
  const cost = histCost(e.ms);
  const when = `${histAgo(e.at)}${cost ? ` · ${cost}` : ""}`;
  return `<div class="hist-row" data-hist-id="${esc(e.id)}">
    <span class="hist-ic">${icon(histGlyph(e.kind), 16)}</span>
    <div class="hist-main">
      <div class="hist-title ellip" title="${esc(e.title)}">${esc(e.title)}</div>
      <div class="hist-detail ellip" title="${esc(e.detail)}">${esc(e.detail || histKindLabel(e.kind))}</div>
    </div>
    ${tag}
    <span class="hist-when" title="${esc(fmtWhen(e.at))}">${esc(when)}</span>
  </div>`;
}

/** 第一页还没回来时先摆几行骨架：空白屏最让人怀疑是不是没点上 */
function histSkeleton(): string {
  return Array.from({ length: 5 }, (_, i) => `<div class="hist-row is-skel" aria-hidden="true">
    <span class="hist-ic skel"></span>
    <div class="hist-main">
      <span class="skel skel-line ${i % 2 ? "w-65" : "w-40"}"></span>
      <span class="skel skel-line w-65"></span>
    </div>
  </div>`).join("");
}

/** 正在跑的事放在最上面：这一块回答的是「现在在干嘛」 */
/** 刚结束的几件：成功/失败/停下都留着，点了能看它当时卡在哪一步 */
function histRecent(s: Store): string {
  const rows = (s.recentTasks ?? []).filter((t) => t.state !== "running");
  if (!rows.length) return "";
  return `<div class="hist-recent">
    <div class="hist-sec-h">刚结束</div>
    ${rows
      .map(
        (t) => `<div class="hist-recent-row is-${esc(t.state)}">
      <span class="hist-recent-ic">${icon(t.state === "done" ? "check" : t.state === "cancelled" ? "xCircle" : "warn", 14)}</span>
      <div class="hist-recent-main">
        <span class="ellip">${esc(t.label)}</span>
        <span class="hist-recent-phase ellip">${esc(t.error || t.phase) || "—"}</span>
      </div>
      <span class="hist-recent-pct">${t.state === "done" ? "完成" : t.state === "cancelled" ? "停下" : "没成功"}</span>
    </div>`,
      )
      .join("")}
  </div>`;
}

function histLive(s: Store): string {
  const live = s.tasks.filter((t) => t.state === "running");
  if (!live.length) {
    return `<div class="hist-live is-idle">
      <span class="hist-live-ic">${icon("clock", 16)}</span>
      <div class="hist-live-text">
        <b>现在没有进行中的事</b>
        <span>下载或启动一开始，就会出现在这儿</span>
      </div>
    </div>`;
  }
  return `<div class="hist-live">${live
    .map((t) => {
      const pct = percentOf(t);
      const speed = t.speed ? ` · ${fmtSpeed(t.speed)}` : "";
      return `<div class="hist-live-row" data-hist-id="${esc(t.id)}">
      <span class="hist-live-dot" aria-hidden="true"></span>
      <div class="hist-live-main">
        <div class="hist-live-top">
          <span class="ellip">${esc(t.label)}</span>
          <span class="hist-live-pct">${pct}%</span>
        </div>
        <div class="hist-live-bar"><span style="width:${pct}%"></span></div>
        <div class="hist-live-phase ellip">${esc(t.phase)}${esc(speed)}</div>
      </div>
    </div>`;
    })
    .join("")}</div>`;
}

function histFoot(s: Store): string {
  if (s.history.length < s.historyTotal) {
    const label = s.historyLoadingMore ? "正在取更早的记录…" : "加载更多";
    return `<div class="list-foot">
      <button class="btn" data-act="history-more"${s.historyLoadingMore ? " disabled" : ""}>${label}</button>
      <span class="list-foot-sum">已看到 ${s.history.length} / ${s.historyTotal} 条</span>
    </div>`;
  }
  if (!s.history.length) {
    return `<div class="hist-empty">还没有记录。装一个版本、下一个模组，这里就会留下一条。</div>`;
  }
  return `<div class="list-foot"><span class="list-foot-note">已经到底了</span></div>`;
}

/**
 * 列表这一块会随任务进度和「加载更多」重画，页头不动——
 * 重画整页会让页头闪一下，滚动位置也会跳。
 */
export function progressBody(s: Store): string {
  const rows = s.historyBusy && !s.history.length ? histSkeleton() : s.history.map(histRow).join("");
  const list = s.history.length ? `<div class="hist-list">${rows}</div>` : rows;
  const loading = s.historyBusy && !s.history.length;
  return `${histLive(s)}${histRecent(s)}
  <div class="hist-sec">
    <div class="hist-sec-h">历史</div>
    ${list}
    ${loading ? "" : histFoot(s)}
  </div>`;
}

/** 页头右上角那颗「清空记录」：有记录才给，单独成块，历史加载完能补上 */
export function progressTools(s: Store): string {
  const clearable = s.historyTotal > 0 || s.history.length > 0;
  return clearable
    ? `<button class="btn" data-act="history-clear">${icon("trash", 14)}<span>清空记录</span></button>`
    : "";
}

export function progressPanel(s: Store): string {
  return `
  <div class="head">
    <div class="head-title">
      <h1>${VIEW_TITLE.progress}</h1>
      <p class="head-sub">每一次下载和启动都记在这儿</p>
    </div>
    <div class="head-tools" data-block="histtools">${progressTools(s)}</div>
  </div>
  <div data-block="histlist">${progressBody(s)}</div>`;
}

/* ---------------- 日志分析抽屉 ---------------- */

export function logBody(s: Store): string {
  const r = s.report;
  if (!r) {
    return `<div class="log-empty">${s.reportBusy ? "正在读日志…" : "还没读到日志。"}</div>`;
  }
  const zh = s.reportZh;
  const size = r.bytes < 1024 * 1024 ? `${Math.max(1, Math.round(r.bytes / 1024))} KB` : fmtSize(r.bytes / 1024 / 1024);
  const head = `
  <div class="log-head">
    <div>
      <div class="sheet-title">日志分析</div>
      <div class="log-sum">${sourceText(r.source)} · ${size} · ${r.lines} 行${r.modCount ? ` · ${r.modCount} 个模组` : ""}</div>
    </div>
  </div>`;
  if (!r.findings.length) {
    const tail = r.tail.length ? `<pre class="log-tail">${esc(r.tail.join("\n"))}</pre>` : "";
    return `${head}<div class="log-empty">这份日志里没认出常见问题，看起来不像异常退出。</div>${tail}`;
  }
  const items = r.findings
    .map((f, i) => {
      const t = f.title;
      const advice = f.advice;
      const meaning = zh?.[i] ? `<p class="log-zh">意思：${esc(zh[i])}</p>` : "";
      return `
    <div class="log-item">
      <div class="log-title"><span class="series-tag">${esc(f.kind)}</span>${esc(t)}</div>
      <p class="log-advice">${esc(advice)}</p>
      ${f.evidence ? `<pre class="log-evidence">${esc(f.evidence)}</pre>` : ""}${meaning}
    </div>`;
    })
    .join("");
  const tail = r.tail.length ? `<pre class="log-tail">${esc(r.tail.join("\n"))}</pre>` : "";
  const btn = `<button class="btn btn-sm" data-act="translate-log">${zh ? "收起翻译" : "把报错翻成中文"}</button>`;
  return `${head}<div class="log-list">${items}</div>${tail}<div class="sheet-acts" style="margin-top:12px">${btn}</div>`;
}

function sourceText(source: string): string {
  if (source === "crash") return "崩溃报告";
  if (source === "lumen") return "启动器日志";
  if (source === "latest") return "游戏日志";
  return "没有日志";
}

export function logHtml(s: Store): string {
  return `
  <div class="res-scrim" data-act="close-log"></div>
  <aside class="res-sheet log-sheet">
    <div class="res-head-in" data-block="logbody">${logBody(s)}</div>
  </aside>`;
}

/* ---------------- 游戏文件夹 / 版本隔离 ---------------- */

/** 版本是否隔离：显式列表优先，其次看新版本的默认值。 */
export function versionIsolated(env: Env | null, id: string): boolean {
  if (!env) return true;
  if (env.isolatedVersions.includes(id)) return true;
  if (env.sharedVersions.includes(id)) return false;
  return env.isolatedDefault;
}

function switchHtml(on: boolean, act: string, id: string, busy: boolean, hint: string): string {
  return `<button class="switch${on ? " is-on" : ""}${busy ? " is-busy" : ""}" role="switch"
    aria-checked="${on}" aria-label="${esc(hint)}" title="${esc(hint)}"
    data-act="${act}" data-id="${esc(id)}"${busy ? " disabled" : ""}><span class="switch-knob"></span></button>`;
}

function gameDirRow(d: GameDirInfo): string {
  const meta = `${d.versionCount} 个版本 · ${d.isolated ? "版本隔离" : "共用目录"}`;
  const acts = d.current
    ? `<button class="icon-btn" data-act="reveal" title="打开这个文件夹">${icon("folder", 15)}</button>`
    : `<button class="btn btn-xs" data-act="switch-gamedir" data-path="${esc(d.path)}">切到这个</button>
       <button class="icon-btn" data-act="remove-gamedir" data-path="${esc(d.path)}" title="从列表里移除（不会删文件）">${icon("trash", 15)}</button>`;
  return `
  <div class="gd-row${d.current ? " is-current" : ""}">
    <span class="gd-ic">${icon("folder", 16)}</span>
    <span class="gd-main">
      <span class="gd-title">${esc(d.name)}${d.current ? `<span class="gd-badge">当前</span>` : ""}</span>
      <span class="gd-path ellip" title="${esc(d.path)}">${esc(d.path)}</span>
    </span>
    <span class="gd-meta">${meta}</span>
    <span class="gd-acts">${acts}</span>
  </div>`;
}

export function gameDirsSection(s: Store): string {
  const dirs = s.env?.gameDirs ?? [];
  const rows = dirs.map(gameDirRow).join("");
  return `
  <div class="gd-box">
    ${rows || `<p class="gd-empty">还没读到文件夹，点下面的按钮挑一个。</p>`}
    <button class="btn btn-sm gd-add" data-act="import-gamedir"${s.importing ? " disabled" : ""}>${icon("plus", 15)} 导入另一个 .minecraft</button>
  </div>`;
}

export function isolationSection(s: Store): string {
  const env = s.env;
  const on = env?.isolatedDefault ?? true;
  const head = `
    <div class="iso-row">
      <span class="iso-main">
        <span class="iso-title">新下载的版本默认隔离</span>
        <span class="iso-sub">隔离的版本有自己的 mods、材质包和存档，改坏一个不影响别的版本。</span>
      </span>
      ${switchHtml(on, "set-isolation", "", s.isolationBusy === "", on ? "改为共用" : "改为隔离")}
    </div>`;
  if (!env) return `<div class="iso-box">${head}</div>`;
  const rows = s.versions
    .map((v) => {
      const iso = versionIsolated(env, v.id);
      return `
      <div class="iso-row">
        <span class="iso-main">
          <span class="iso-title ellip" title="${esc(v.id)}">${esc(v.id)}</span>
          <span class="iso-sub">${esc(detailLine(v))}</span>
        </span>
        <span class="iso-tag${iso ? " is-iso" : ""}">${iso ? "隔离" : "共用"}</span>
        ${switchHtml(iso, "set-isolation", v.id, s.isolationBusy === v.id, iso ? "改为共用" : "改为隔离")}
      </div>`;
    })
    .join("");
  return `<div class="iso-box">${head}${rows || `<p class="iso-empty">还没有版本，装上第一个之后在这里改。</p>`}</div>`;
}

/** 导入文件夹时盖在最上层的那张卡（转圈 + 阶段文字 + 进度条）。 */
export function importOverlayHtml(s: Store): string {
  const p = s.importing;
  if (!p) return "";
  const pct = p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : 0;
  return `
  <div class="imp-scrim">
    <div class="imp-card">
      <span class="imp-ring"></span>
      <span class="imp-text">
        <b class="imp-label">${esc(p.label)}</b>
        <span class="imp-sub">导入完，版本和资源会一起换到这个文件夹。</span>
      </span>
      <span class="imp-bar"><span style="width:${pct}%"></span></span>
    </div>
  </div>`;
}

/* ---------------- 插件 ---------------- */

function logTime(at: number): string {
  if (!at) return "";
  const date = new Date(at);
  const clock = date.toLocaleTimeString("zh-CN", { hour12: false });
  return `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")} ${clock}`;
}

export function pluginsPanel(s: Store): string {
  const tab = s.pluginsTab;
  const scene = s.plugins;
  const count = scene ? scene.plugins.length : 0;
  const hint =
    tab === "manage"
      ? "装上的插件、停用与删除都在这里；出问题会自动退场并记一笔日志。"
      : tab === "log"
        ? "插件出错、被自动停用、又或者被你重新启用，都会在这里留一笔；最新的排在最上面。"
        : tab === "docs"
          ? "想自己写一个插件的话，从这里看规范、抄示例、导出整套文档。"
          : "商店里看中的，点一下就能装进来；装完去「插件管理」里开关。";
  const tools =
    tab === "market"
      ? `<button class="btn" data-act="plugin-market-refresh" ${s.pluginMarketBusy ? "disabled" : ""}>${
          s.pluginMarketBusy ? "正在刷新…" : "刷新"
        }</button>
`
      : tab === "manage"
        ? `<button class="btn" data-act="plugin-import">装本地插件</button>
           <button class="btn" data-act="plugin-scan">重新扫描</button>`
        : tab === "log"
          ? `<button class="btn" data-act="plugin-log-refresh">刷新</button>
             <button class="btn" data-act="plugin-log-clear" ${s.pluginLog.length ? "" : "disabled"}>清空</button>`
          : `<button class="btn" data-act="docs-example">生成示例插件</button>
             <button class="btn" data-act="docs-export">导出文档</button>`;
  const body =
    tab === "manage"
      ? pluginBody(s)
      : tab === "log"
        ? pluginLogBody(s)
        : tab === "docs"
          ? pluginDocsBody(s)
          : pluginMarketBody(s);
  return `<div class="head">
    <div>
      <h1 class="head-title">插件</h1>
      <p class="head-sub">${hint}</p>
    </div>
    <div class="head-tools">${tools}</div>
  </div>
  <div class="plug-tabs">
    <button class="set-tab${tab === "market" ? " is-on" : ""}" data-act="plugin-tab" data-tab="market" aria-selected="${tab === "market"}">插件商店</button>
    <button class="set-tab${tab === "manage" ? " is-on" : ""}" data-act="plugin-tab" data-tab="manage" aria-selected="${tab === "manage"}">插件管理${count ? ` · ${count}` : ""}</button>
    <button class="set-tab${tab === "log" ? " is-on" : ""}" data-act="plugin-tab" data-tab="log" aria-selected="${tab === "log"}">日志${s.pluginLog.length ? ` · ${s.pluginLog.length}` : ""}</button>
    <button class="set-tab${tab === "docs" ? " is-on" : ""}" data-act="plugin-tab" data-tab="docs" aria-selected="${tab === "docs"}">开发文档</button>
  </div>
  ${tab === "manage" && scene && scene.report.length ? reportNote(scene) : ""}
  ${tab === "manage" && scene && scene.restartRecommended ? restartNote() : ""}
  <div class="plug-body" data-block="plugbody">${body}</div>`;
}

/** 商店里的一张卡：名字、说明、仓库、装了没有、装一下 */
function marketCard(item: PluginMarketItem, s: Store): string {
  const busy = s.pluginBusy === item.repo;
  const blocked = item.compatible === false;
  const tag = item.installed
    ? `<span class="ptag is-on">已装</span>`
    : blocked
      ? `<span class="ptag is-warn">版本不搭</span>`
      : "";
  const label = item.installed ? "重装" : busy ? "正在装…" : "安装";
  // 装的过程中把下载/解包进度直接印在卡上：进度页会有完整一条，这里给的是「点完立刻有反应」
  const task = busy ? s.tasks.find((t) => t.id === `plugin:${item.repo}`) : undefined;
  const pct = task ? percentOf(task) : 0;
  // 还不知道总大小的时候画一条来回扫的轨道，别让用户对着 0% 猜
  const known = !!task && task.total > 0;
  const prog = busy
    ? `<div class="mcard-prog" data-mprog="${esc(item.repo)}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}">
        <div class="mcard-bar${known ? "" : " is-indet"}"><span style="width:${known ? pct : 100}%"></span></div>
        <span class="mcard-phase">${esc(task ? `${task.phase}${known ? ` · ${pct}%` : ""}` : "正在准备…")}</span>
      </div>`
    : "";
  return `<article class="mcard is-link${item.installed ? " is-in" : ""}${busy ? " is-busy" : ""}"
    data-act="plugin-doc" data-repo="${esc(item.repo)}" title="看看 ${esc(item.name || item.id)} 的说明">
    <div class="mcard-top">
      <b class="mcard-name">${esc(item.name || item.id)}</b>
      <span class="mcard-ver">v${esc(item.version || "?")}</span>
      ${tag}
    </div>
    <p class="mcard-desc">${esc(item.description || "这个插件没写说明，装之前可以去仓库看一眼。")}</p>
    ${prog}
    <div class="mcard-foot">
      <span class="mcard-repo" title="${esc(item.repo)}">${esc(item.repo)}</span>
      <span class="mcard-stars">${item.stars > 0 ? `★ ${item.stars}` : "新上架"}</span>
      <button class="btn sm" data-act="plugin-install" data-repo="${esc(item.repo)}" ${
        busy || blocked || s.pluginMarketBusy ? "disabled" : ""
      }>${label}</button>
    </div>
  </article>`;
}

/** 正文里的相对地址（README 里的截图多半是相对路径）要拼成仓库里的绝对地址 */
function pluginDocAsset(base: string, url: string): string {
  const raw = url.trim();
  if (!raw || /^(?:https?:)?\/\//i.test(raw) || /^data:image\//i.test(raw) || raw.startsWith("#")) return raw;
  return `${base}${raw.replace(/^\.?\//, "")}`;
}

/** 说明页正文：先把相对图片补成绝对地址，再按 Markdown 渲染；图片点开能看大图 */
export function pluginDocHtml(doc: PluginDoc): string {
  let md = doc.readme.replace(/\r\n/g, "\n");
  md = md.replace(
    /(!\[[^\]]*\]\()([^)\s]+)(\))/g,
    (_all: string, head: string, url: string, tail: string) => `${head}${pluginDocAsset(doc.base, url)}${tail}`,
  );
  md = md.replace(
    /(<img\b[^>]*\bsrc\s*=\s*["'])([^"']+)/gi,
    (_all: string, head: string, url: string) => `${head}${pluginDocAsset(doc.base, url)}`,
  );
  return renderMarkdown(md).replace(/<img /g, '<img data-act="open-md-image" ');
}

/** 插件页里的「开发文档」分栏：规范 / 扩展点两页 + 生成示例与导出按钮在页头 */
export function pluginDocsBody(s: Store): string {
  const spec = s.docsTab !== "ext";
  return `<div class="plug-tabs is-sub">
    <button class="set-tab${spec ? " is-on" : ""}" data-act="plugin-docs-tab" data-tab="spec" aria-selected="${spec}">规范</button>
    <button class="set-tab${spec ? "" : " is-on"}" data-act="plugin-docs-tab" data-tab="ext" aria-selected="${!spec}">扩展点</button>
  </div>
  <article class="doc md">${renderMarkdown(spec ? specRaw : extensionsRaw)}</article>`;
}

function versionParts(v: string): number[] {
  return v.replace(/^v/i, "").split(/[.\-+]/).map((n) => Number.parseInt(n, 10) || 0);
}

function isNewer(next: string, now: string): boolean {
  const a = versionParts(next);
  const b = versionParts(now);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

function pluginDocView(s: Store): string {
  const doc = s.pluginDoc;
  if (!doc) return "";
  const item = s.pluginMarket?.find((i) => i.repo === doc.repo) ?? null;
  const mine = s.plugins?.plugins.find((p) => p.id === item?.id) ?? null;
  const busy = s.pluginBusy === doc.repo;
  const action = (() => {
    if (!item) return "";
    if (busy) return `<button class="btn sm" disabled>正在装…</button>`;
    if (!mine) return `<button class="btn sm primary" data-act="plugin-install" data-repo="${esc(doc.repo)}">在启动器里打开</button>`;
    if (isNewer(item.version, mine.version))
      return `<button class="btn sm primary" data-act="plugin-install" data-repo="${esc(doc.repo)}">更新到 v${esc(item.version)}</button>`;
    return `<span class="plug-doc-ok">已经是最新（v${esc(mine.version)}）</span>`;
  })();
  return `<div class="plug-doc">
    <div class="plug-doc-top">
      <button class="btn ghost sm" data-act="plugin-doc-back">${icon("chevron", 14)} 回商店</button>
      <span class="plug-doc-repo">${esc(doc.repo)}</span>
      <button class="btn sm" data-act="plugin-doc-refresh" data-repo="${esc(doc.repo)}">重新取一次</button>
      <span class="plug-doc-space"></span>
      ${action}
    </div>
    <article class="res-desc-body md plug-doc-body">${pluginDocHtml(doc)}</article>
  </div>`;
}

/** 商店这一栏：搜索 + 卡片；搜索只在已经取回来的清单里过滤，不打网络 */
export function pluginMarketBody(s: Store): string {
  if (s.pluginDoc) return pluginDocView(s);
  if (s.pluginDocBusy) {
    // 取说明要一次网络往返，先给骨架，别让页面空一下
    return `<div class="plug-doc">
      <div class="plug-doc-top">
        <button class="btn ghost sm" data-act="plugin-doc-back">${icon("chevron", 14)} 回商店</button>
        <span class="plug-doc-repo">${esc(s.pluginDocBusy)}</span>
      </div>
      <div class="plug-doc-skel"><span></span><span></span><span></span><span></span><span></span></div>
    </div>`;
  }
  if (s.pluginMarketError) {
    return `<div class="plug-empty">${esc(s.pluginMarketError)}<span class="plug-empty-sub">网络通了之后点右上角「刷新」再试一次。</span></div>`;
  }
  if (!s.pluginMarket) {
    return `<div class="mcards">${Array.from({ length: 4 })
      .map(
        () =>
          `<article class="mcard is-skel"><span class="mcard-line w60"></span><span class="mcard-line w90"></span><span class="mcard-line w40"></span></article>`,
      )
      .join("")}</div>`;
  }
  const word = s.pluginQuery.trim().toLowerCase();
  const list = word
    ? s.pluginMarket.filter((m) =>
        [m.name, m.description, m.repo, m.id].some((v) => (v ?? "").toLowerCase().includes(word)),
      )
    : s.pluginMarket;
  return `
  <div class="plug-search-wrap">
    <label class="plug-search">
      ${icon("search", 16)}
      <input id="plug-q" type="search" data-act="plugin-query" value="${esc(s.pluginQuery)}" placeholder="搜商店：名字、说明、仓库" />
    </label>
    ${word ? `<span class="plug-result">「${esc(s.pluginQuery.trim())}」找到 ${list.length} 个</span>` : ""}
  </div>
  ${
    list.length
      ? `<div class="mcards">${list.map((item) => marketCard(item, s)).join("")}</div>`
      : `<div class="plug-empty">商店里没有和「${esc(s.pluginQuery.trim())}」对得上的插件。<span class="plug-empty-sub">换个词，或者去插件管理里装本地的。</span></div>`
  }
  <div class="plug-foot">
    <span>共 ${s.pluginMarket.length} 个</span>
    <span class="plug-foot-hint">来源 <code>GitHub · topic:novalink-plugin</code>　·　装完在「插件管理」里开关</span>
  </div>`;
}

function healNote(scene: Scene): string {
  return `<div class="plug-note">
    <div class="plug-note-main">
      <b>熔断中：两分钟内同一个插件反复出错</b>
      <span>为了不让启动器一直重启，这次只记日志、不再自动重启。把事情修好之后点下面的按钮重新启用。</span>
    </div>
    <button class="btn" data-act="plugin-enable-all">全部重新启用</button>
  </div>`;
}

function reportNote(scene: Scene): string {
  return `<div class="plug-note">
    <div class="plug-note-main">
      <b>这次扫描有几句话要说</b>
      <span>${scene.report.map(esc).join("　·　")}</span>
    </div>
  </div>`;
}

function restartNote(): string {
  return `<div class="plug-note is-warm">
    <div class="plug-note-main">
      <b>有插件没法加载，已经把它停用了</b>
      <span>启动器需要重启一次来完成隔离。重启后这些插件不会自动再加载。</span>
    </div>
    <button class="btn" data-act="plugin-restart">现在重启</button>
  </div>`;
}


export function pluginDocsPanel(s: Store): string {
  const spec = s.docsTab !== "ext";
  return `<div class="head">
    <div>
      <h1 class="head-title">${spec ? "插件开发规范" : "扩展点一览"}</h1>
      <p class="head-sub">${spec ? "一份插件 = plugin.toml + index.js；init(host) 拿到宿主能力，所有改动都走扩展点。" : "钩子、界面锚点、可替换服务：命名统一 camelCase，全部登记在 EXTENSIONS.md。"}</p>
    </div>
    <div class="head-tools">
      <button class="btn" data-act="docs-example">生成示例插件</button>
      <button class="btn" data-act="docs-export">导出文档</button>
      <button class="btn" data-act="nav" data-view="plugins">回到插件</button>
    </div>
  </div>
  <div class="plug-tabs">
    <button class="set-tab${spec ? " is-on" : ""}" data-act="plugin-docs-tab" data-tab="spec" aria-selected="${spec}">规范</button>
    <button class="set-tab${spec ? "" : " is-on"}" data-act="plugin-docs-tab" data-tab="ext" aria-selected="${!spec}">扩展点</button>
  </div>
  <article class="doc md">${renderMarkdown(spec ? specRaw : extensionsRaw)}</article>`;
}

export function pluginBody(s: Store): string {
  const scene = s.plugins;
  if (!scene) return `<div class="plug-empty">正在扫描插件目录…</div>`;
  const off = scene.plugins.filter((p) => !p.enabled).length;
  const cards = scene.plugins.length
    ? (() => {
        // 扫描时同 id 可能被目录和标记各说一遍，这里按 id 去重，一张插件只画一次
        const seen = new Set<string>();
        const unique = scene.plugins.filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)));
        return `<div class="pcards">${unique.map((p) => pluginCard(p, s)).join("")}</div>`;
      })()
    : `<div class="plug-empty">还没有装插件。<span class="plug-empty-sub">去「插件商店」挑一个，或者把插件文件夹放进 plugins 目录再点「重新扫描」。</span></div>`;
  return `${cards}
  <div class="plug-new">
    <input id="new-plugin-id" class="plug-new-input" placeholder="插件 id，例如 acme.hello" />
    <button class="btn sm" data-act="plugin-scaffold">生成骨架</button>
    <span class="plug-new-hint">会写出一份能直接放进 plugins/ 加载的最小插件</span>
  </div>
  <div class="plug-foot">
    <span>共 ${scene.plugins.length} 个${off ? ` · ${off} 个已停用` : ""}</span>
    <span class="plug-foot-hint">插件目录 <code>plugins/</code>　·　出错记录在侧边栏「日志」</span>
  </div>`;
}

function pluginCard(p: PluginView, s: Store): string {
  const busy = s.pluginBusy === p.id;
  const meta = [
    `v${p.version}`,
    p.hooks.length ? `${p.hooks.length} 个钩子` : "",
    p.ui.length ? `${p.ui.length} 处界面` : "",
    p.services.length ? `替换 ${p.services.join(" / ")}` : "",
  ]
    .filter(Boolean);
  return `<article class="pcard${p.enabled ? "" : " is-blocked"}" data-plugin="${esc(p.id)}">
    <div class="pcard-ic">${icon("plug", 20)}</div>
    <div class="pcard-main">
      <div class="pcard-t"><b>${esc(p.name)}</b><span class="pcard-ver">${esc(p.id)}</span></div>
      <div class="pcard-meta">${meta.map((m) => `<span class="ptag">${esc(m)}</span>`).join("")}</div>
      <div class="pcard-src">${p.enabled ? "已启用" : `已停用：${esc(p.disabledReason || "上次加载出错了")}`}</div>
      <div class="pcard-acts">
        <button class="btn sm" data-act="plugin-open-folder" data-id="${esc(p.id)}">文件夹</button>
        ${p.enabled
          ? `<button class="btn sm" data-act="plugin-disable" data-id="${esc(p.id)}" ${busy ? "disabled" : ""}>停用</button>`
          : `<button class="btn sm primary" data-act="plugin-enable" data-id="${esc(p.id)}" ${busy ? "disabled" : ""}>重新启用</button>`}
        <button class="btn sm danger" data-act="plugin-remove" data-id="${esc(p.id)}" ${busy ? "disabled" : ""}>删除</button>
      </div>
    </div>
  </article>`;
}

/** 「日志」这一栏的正文：插件出错、被停用、被重新启用的记录都在这里（页头在 pluginsPanel 里） */
export function pluginLogBody(s: Store): string {
  const rows = s.pluginLog;
  return `<section class="set-card plug-log">
    <header class="set-card-h">
      <span class="set-card-t"><b>最近 ${rows.length} 条</b><span>同一条错误在 2 分钟内再次出现会触发熔断，只记日志、不再自动重启。</span></span>
    </header>
    ${
      rows.length
        ? `<div class="plug-log-rows">${rows
            .map(
              (row) => `<div class="plug-log-row">
        <time>${logTime(row.at)}</time>
        <b>${esc(row.plugin || "（未署名）")}</b>
        <span class="plug-log-kind">${esc(row.kind)}</span>
        <span class="plug-log-msg" title="${esc(row.stack ?? "")}">${esc(row.message)}</span>
        ${row.fused ? '<span class="ptag is-warn">熔断</span>' : ""}
      </div>`,
            )
            .join("")}</div>`
        : `<p class="plug-log-none">还没有插件出过错。</p>`
    }
  </section>
  <div class="plug-foot">
    <span>完整记录写在 <code>plugins/plugin.log</code></span>
    <span class="plug-foot-hint">超过 512 KB 会自动转存成 <code>plugin.log.1</code></span>
  </div>`;
}
