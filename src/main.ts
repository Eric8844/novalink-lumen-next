import "./styles.css";
import type {
  ApiVersion,
  AskState,
  ContentKind,
  Crash,
  DirHint,
  Env,
  LoaderOption,
  ResBrowser,
  ResDetail,
  ResKind,
  ResVersion,
  SearchItem,
  SearchPage,
  Task,
  View,
  Appearance,
  Track,
  MediaPick,
  Account,
  GameDirProgress,
  LaunchPatch,
} from "./data";
import { pinRecommended, baseMc, fmtSpeed, loaderKey, percentOf, RES_FOLDER, supportsText } from "./data";
import { createCore, friendly, IS_TAURI, watchGameDirProgress, watchMsClosed, watchMsCode, watchTasks, watchVersionsChanged, windowAction, type LumenCore } from "./core";
import { icon } from "./icons";
import { askOk, askText } from "./nask";
import { bindAvatar } from "./skin";
import { noteFor, updateCard, welcomeHtml } from "./update";
import { configurePluginRuntime, dispatchHook, mountPluginSection, remountPlugins, startPluginRuntime } from "./pluginRuntime";
import { knownZh } from "./zh";
import { askHtml, groupRowsHtml, resSheetBlocks, resSheetShell } from "./res";
import { bindViewer, patchViewer, renderMarkdown, viewerHtml, type ViewerImage } from "./viewer";
import "./viewer.css";
import {
  applyAppearance,
  appearanceSection,
  bgLayerHtml,
  mediaSrc,
  musicSection,
  player,
} from "./appearance";
import {
  contentRow,
  dockRowHtml,
  javaRegion,
  listRegion,
  loginBlocks,
  loginHtml,
  manageBlocks,
  manageItems,
  panel,
  progressBody,
  progressTools,
  rail,
  railMusic,
  remoteListItems,
  remoteRegion,
  remoteRowHtml,
  runningTasks,
  sheetBlocks,
  sheetRegion,
  chipsBlock,
  installBlocks,
  homeBanner,
  homeAccountBlocks,
  homeLaunchLabel,
  versionRowHtml,
  versionsBlocks,
  versionsBulk,
  visibleVersions,
  accountsSection,
  appearanceState,
  gameDirsSection,
  isolationSection,
  importOverlayHtml,
  logBody,
  logHtml,
  settingsBody,
  settingsGeneral,
  pluginBody,
  type LoginForm,
  type LoginMode,
  type SetTab,
  type Store,
} from "./views";
import { downloadPrefsSection, pluginDocsBody, pluginDocsPanel, pluginLogBody, pluginMarketBody } from "./views";
import {
  snapshot as recorderSnapshot,
  startWith as recorderStart,
  stopRecording as recorderStop,
  pickDir as recorderPickDir,
  type RecordSettings,
} from "./recorderApi";
import { joinDesc, planDesc } from "./desc";
import { mountVList } from "./vlist";
import { closeDropdowns, syncDropdowns, syncTabInk } from "./dropdown";

const core: LumenCore = createCore();

const store: Store = {
  view: "home",
  docsTab: "spec",
  docBusy: null,
  pluginsTab: "market",
  pluginMarket: null,
  pluginMarketError: null,
  pluginMarketBusy: false,
  pluginDoc: null,
  pluginDocBusy: "",
  pluginQuery: "",
  versions: [],
  diskMb: 0,
  remote: null,
  remoteError: null,
  env: null,
  gameVersions: [],
  query: "",
  filter: "all",
  kind: "all",
  busy: null,
  tasks: [],
  recentTasks: [],
  history: [],
  historyTotal: 0,
  historyBusy: false,
  historyLoadingMore: false,
  game: null,
  sheet: null,
  showLog: false,
  log: "",
  login: null,
  installing: null,
  selection: new Set<string>(),
  manage: null,
  dlTab: "game",
  res: null,
  resDetail: null,
  ask: null,
  mirrorNote: "",
  accounts: null,
  accountBusy: null,
  musicBusy: false,
  musicPlaying: false,
  report: null,
  reportBusy: false,
  reportZh: null,
  importing: null,
  isolationBusy: null,
  setTab: "general",
  plugins: null,
  pluginBusy: null,
  pluginLog: [],
  update: { info: null, busy: "", asked: false, version: "0.1.0", channel: "stable", auto: true, checkedAt: 0 },
  welcome: null,
};

const root = document.getElementById("app")!;

root.innerHTML = `<div class="win">
  <header class="titlebar">
    <div class="titlebar-drag" data-tauri-drag-region></div>
    <div class="win-actions">
      <button class="win-btn" data-win="min" title="最小化">${icon("minus", 14)}</button>
      <button class="win-btn" data-win="max" title="最大化">${icon("square", 12)}</button>
      <button class="win-btn win-close" data-win="close" title="关闭">${icon("close", 13)}</button>
    </div>
  </header>
  <div class="shell">
    <aside class="rail" id="rail"></aside>
    <main class="panel" id="panel"></main>
  </div>
  <div class="bg" id="bg" aria-hidden="true"></div>
  <div class="bg-wait" id="bg-wait" role="status" aria-live="polite" hidden><span class="bg-spin"></span><span class="bg-wait-t">正在准备背景</span></div>
  <div class="overlay" id="overlay"></div>
  <div class="overlay" id="log-layer"></div>
  <div class="overlay" id="imp-layer"></div>
  <div class="welcome-layer" id="welcome-layer"></div>
  <div class="dock-wrap" id="dock" hidden></div>
  <div class="toast" id="toast" role="status" aria-live="polite"></div>
  <div class="drop-veil" id="drop-veil" aria-hidden="true">
    <div class="drop-card">${icon("package", 26)}<b>放到这里，就给你装成一份新版本</b><span>整合包（.mrpack / .zip）可以直接拖进来</span></div>
  </div>
  <audio id="bgm" preload="none"></audio>
</div>`;

const railEl = document.getElementById("rail")!;
// 底栏提示：鼠标移到哪个按钮，中间那行字就说它能干什么
document.addEventListener("pointerover", (ev) => {
  const btn = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-hint]");
  const hint = document.getElementById("foot-hint");
  if (!hint) return;
  const text = btn?.getAttribute("data-hint");
  hint.textContent = text ?? "左边是音乐，右边是设置与账号";
});
const panelEl = document.getElementById("panel")!;
const dockEl = document.getElementById("dock")!;
const toastEl = document.getElementById("toast")!;
const bgEl = document.getElementById("bg")!;
const bgWaitEl = document.getElementById("bg-wait") as HTMLElement | null;
const audioEl = document.getElementById("bgm") as HTMLAudioElement;
player.attach(audioEl);

if (!IS_TAURI) root.classList.add("is-preview");

/* ------------------------------------------------------------------ *
 * 渲染
 * ------------------------------------------------------------------ */

type PaintOptions = { animate?: boolean; top?: boolean; force?: boolean };
type FocusSnap = { selector: string; start: number | null; end: number | null } | null;

function snapFocus(scope: HTMLElement): FocusSnap {
  const active = document.activeElement as HTMLInputElement | null;
  if (!active || !scope.contains(active)) return null;
  if (active.id) {
    const range =
      typeof active.selectionStart === "number"
        ? { start: active.selectionStart, end: active.selectionEnd }
        : { start: null, end: null };
    return { selector: `#${CSS.escape(active.id)}`, ...range };
  }
  return null;
}

function restoreFocus(snap: FocusSnap): void {
  if (!snap) return;
  const el = panelEl.querySelector<HTMLInputElement>(snap.selector);
  if (!el) return;
  el.focus({ preventScroll: true });
  if (snap.start !== null && typeof el.setSelectionRange === "function") {
    try {
      el.setSelectionRange(snap.start, snap.end ?? snap.start);
    } catch {
      /* 下拉框这类控件没有文本选区，忽略即可 */
    }
  }
}

function swapHTML(scope: HTMLElement, html: string): void {
  const snap = snapFocus(scope);
  scope.innerHTML = html;
  restoreFocus(snap);
}

function pulseEnter(el: HTMLElement): void {
  el.classList.remove("is-enter");
  void el.offsetWidth;
  el.classList.add("is-enter");
  window.setTimeout(() => el.classList.remove("is-enter"), 720);
}

let railOffset = -1;

function paintFoot(): void {
  store.musicPlaying = player.playing;
  const box = railEl.querySelector<HTMLElement>("#rail-bottom");
  if (box) box.innerHTML = railMusic(store);
}

function paintRail(): void {
  const nav = (railEl.querySelector(".nav.is-on") as HTMLElement | null) ?? null;
  railOffset = nav ? nav.offsetTop : -1;
  railEl.innerHTML = rail(store);
  const ind = railEl.querySelector<HTMLElement>(".nav-ind");
  const on = railEl.querySelector<HTMLElement>(".nav.is-on");
  if (!ind || !on) return;
  ind.style.height = `${on.offsetHeight}px`;
  ind.style.width = `${on.offsetWidth}px`;
  if (railOffset < 0) {
    ind.style.transform = `translateY(${on.offsetTop}px)`;
    return;
  }
  ind.style.transition = "none";
  ind.style.transform = `translateY(${railOffset}px)`;
  void ind.offsetWidth;
  ind.style.transition = "";
  ind.style.transform = `translateY(${on.offsetTop}px)`;
}

/**
 * 按 data-block 逐块比对：只有内容真的变了才换那一块的 innerHTML。
 * 这是「任何交互都不整块重渲染」的底座 —— 换块不会重挂节点，焦点、滚动、
 * 正在播放的过渡都不会被打断（也不会重播入场动画）。
 */
const blockCache = new WeakMap<Element, string>();

function patchBlocks(scope: ParentNode, blocks: Record<string, string>): boolean {
  let touched = false;
  for (const name of Object.keys(blocks)) {
    const el = scope.querySelector<HTMLElement>(`[data-block="${name}"]`);
    if (!el) continue;
    const html = blocks[name];
    if (blockCache.get(el) === html) continue;
    blockCache.set(el, html);
    el.innerHTML = html;
    touched = true;
  }
  // 长列表的空壳可能刚被换掉，换完就得重新挂上分窗渲染（数据可能比空壳晚到）
  if (touched && scope === panelEl) syncVLists();
  return touched;
}

let paintedView: View | null = null;

function paintPanel(options: PaintOptions = {}): void {
  const scroll = panelEl.scrollTop;
  // 只有换页、或者面板还是空的时候才整页重画
  const full = options.force === true || paintedView !== store.view || !panelEl.firstElementChild;
  if (full) {
    swapHTML(panelEl, panel(store));
    paintedView = store.view;
    panelEl.scrollTop = options.top ? 0 : scroll;
    if (options.animate) pulseEnter(panelEl);
    else panelEl.classList.remove("is-enter");
    // 换页是整块换进来的，这里不补一刀，插件页就永远停在骨架上
  } else {
    applyViewBlocks();
  }
  // 人物模型每次换内容都要重新挂上拖拽
  if (store.view === "home") bindAvatar(panelEl);
  syncVLists();
  // 有些视图走 applyViewBlocks 早退，等这一帧画完再统一对齐
  requestAnimationFrame(() => {
    syncDropdowns(panelEl);
    syncTabInk(panelEl);
  });
  // 换页会把锚点容器整块换掉，插件得重新摆一次；插件提供的设置栏也在这之后再画
  void remountPlugins().then(() => mountCurrentPluginSection());
}

/** 设置页里由插件提供的那一栏：切过去、或整页重画之后，把内容画进它的容器 */
async function mountCurrentPluginSection(): Promise<void> {
  if (store.view !== "settings" || !store.setTab.startsWith("plug:")) return;
  const id = store.setTab.slice(5);
  const host = panelEl.querySelector<HTMLElement>(`[data-plugin-section="${CSS.escape(id)}"] [data-block="plugset"]`);
  if (!host || host.dataset.plugMounted === "1") return;
  host.dataset.plugMounted = "1";
  try {
    const ok = await mountPluginSection(id, host);
    if (!ok) toast("提供这一栏的插件不在了，去「插件」页看看。", "warn");
  } catch (e) {
    delete host.dataset.plugMounted;
    toast(problemText(e, "这一栏没画出来，稍后再试一次。"), "warn");
  }
}

/**
 * 三处长列表只画当前看得见的那一段。
 * 视图给空壳、这里给行：换页/换筛选时 shell 会被整块换掉，所以要每次重挂。
 */
function syncVLists(): void {
  const host = (key: string): HTMLElement | null => panelEl.querySelector<HTMLElement>(`[data-vlist="${key}"]`);

  const remote = host("remote");
  if (remote) {
    const rows = remoteListItems(store);
    // 版本可以被改名（「26.2」「26.2-Fabric生存」都可能是同一份），
    // 所以按内核版本号找到本地那一份，而不是硬比 id。
    const installedByMc = new Map<string, string>();
    for (const v of store.versions) {
      const mc = v.mc || v.id;
      if (!installedByMc.has(mc)) installedByMc.set(mc, v.id);
    }
    const ids = store.versions.map((v) => v.id).join(",");
    mountVList(remote, panelEl, {
      total: rows.length,
      keyOf: (i) => rows[i].id,
      row: (i) => remoteRowHtml(rows[i], installedByMc.get(rows[i].id) ?? null, store.busy === rows[i].id),
      revision: `${rows.length}|${store.dlTab}|${store.res?.query ?? ""}|${ids}|${store.busy ?? ""}`,
    });
  }

  const versions = host("versions");
  if (versions) {
    const rows = visibleVersions(store);
    const picked = Array.from(store.selection).sort().join(",");
    mountVList(versions, panelEl, {
      total: rows.length,
      keyOf: (i) => rows[i].id,
      row: (i) => versionRowHtml(rows[i], store),
      revision: `${rows.length}|${picked}|${store.query}|${store.filter}|${rows.map((v) => v.id).join(",")}`,
    });
  }

  const contents = host("contents");
  const m = store.manage;
  if (contents && m) {
    const rows = manageItems(store);
    const picked = Array.from(m.selected).sort().join(",");
    mountVList(contents, panelEl, {
      total: rows.length,
      keyOf: (i) => rows[i].name,
      row: (i) => contentRow(rows[i], m),
      revision: `${rows.length}|${picked}|${m.busy}|${m.tab}|${rows.map((it) => `${it.name}:${it.size}`).join(",")}`,
    });
  }
}

/** 同一页里的数据变化只补该页的块 */
function applyViewBlocks(): void {
  if (store.view === "versions") {
    const b = versionsBlocks(store);
    patchBlocks(panelEl, { banner: b.banner, chips: b.chips, bulk: b.bulk, list: b.list });
    return;
  }
  if (store.view === "manage") {
    const b = manageBlocks(store);
    patchBlocks(panelEl, { mhead: b.head, mtabs: b.tabs, mbulk: b.bulk, mlist: b.list });
    return;
  }
  if (store.view === "install") {
    // 分栏切换只换 dlregion 这一块：标题、搜索框、分栏条都不动
    const b = installBlocks(store);
    patchBlocks(panelEl, b);
    return;
  }
  if (store.view === "progress") {
    // 只换列表：页头不闪，已经滚到的位置也不跳
    patchBlocks(panelEl, { histlist: progressBody(store), histtools: progressTools(store) });
    return;
  }
  if (store.view === "settings") {
    patchBlocks(panelEl, {
      java: javaRegion(store),
      appearance: appearanceSection(appearanceState(store)),
      accounts: accountsSection(store),
      music: musicSection(appearanceState(store)),
      gamedirs: gameDirsSection(store),
      isolation: isolationSection(store),
      dlprefs: downloadPrefsSection(store),
      general: settingsGeneral(store),
      update: updateCard(store.update),
    });
  }
  if (store.view === "plugins") {
    patchBlocks(panelEl, { plugbody: pluginBody(store) });
    return;
  }
  if (store.view === "home") {
    // 主页只有横幅和按钮文字会跟着运行状态变，按钮本体不能被换掉（否则会闪、还会丢焦点）
    patchBlocks(panelEl, { banner: homeBanner(store) });
    patchBlocks(panelEl, homeAccountBlocks(store));
    const label = panelEl.querySelector<HTMLElement>('[data-slot="launch-label"]');
    if (label) {
      const next = homeLaunchLabel(store);
      if (label.textContent !== next) label.textContent = next;
    }
  }
}

/** 只重画 Java 那一块：切换 Java 不该让整页闪一下 */
function paintJava(): void {
  if (store.view !== "settings") return;
  patchBlocks(panelEl, { java: javaRegion(store) });
}

function paint(options: PaintOptions = {}): void {
  paintRail();
  paintFoot();
  paintPanel(options);
}

/** 浮层按块更新：同一个版本只换变化的那几块，外壳与入场动画都不动 */
function paintSheet(): void {
  const sheet = store.sheet;
  // 浮层挂在 #overlay 上：#panel 会滚动、带定位，遮罩留在里面只能盖住中间那块
  const host = overlayEl().querySelector<HTMLElement>("#sheet-layer");
  if (!sheet) {
    host?.remove();
    return;
  }
  const open = host?.querySelector<HTMLElement>(".sheet");
  if (host && open && open.dataset.sheetId === sheet.id) {
    const blocks = sheetBlocks(store);
    if (blocks) patchBlocks(host, blocks);
    return;
  }
  const layer = document.createElement("div");
  layer.id = "sheet-layer";
  layer.innerHTML = sheetRegion(store);
  if (host) host.replaceWith(layer);
  else overlayEl().appendChild(layer);
}

/** 分类按钮就地换选中态：点一下立刻变黑，不等列表重画 */
function paintChips(): void {
  const block = panelEl.querySelector('[data-block="chips"]');
  if (!block) return;
  patchBlocks(panelEl, { chips: chipsBlock(store) });
}

/** 只换列表这一段：搜索框、chips 都不重建 */
function repaintList(): void {
  const scroll = panelEl.scrollTop;
  const region = panelEl.querySelector("#list-region");
  if (!region) {
    paintPanel({ force: true });
    return;
  }
  const html = store.view === "install" ? remoteRegion(store) : listRegion(store);
  region.outerHTML = html;
  panelEl.scrollTop = scroll;
  // 新空壳是拿 outerHTML 换进来的，不会经过 patchBlocks 的挂载钩子，这里补一次
  syncVLists();
}

/** 勾选版本：只改这一行与上面那条，不重画列表 */
function syncVersionSelection(): void {
  panelEl.querySelectorAll<HTMLElement>("#list-region .row[data-id]").forEach((row) => {
    const on = store.selection.has(row.dataset.id ?? "");
    row.classList.toggle("is-picked", on);
    const chk = row.querySelector<HTMLElement>(".check");
    if (chk) {
      chk.classList.toggle("is-on", on);
      chk.innerHTML = on ? icon("check", 12) : "";
    }
  });
  patchBlocks(panelEl, { bulk: versionsBulk(store) });
}

/** 勾选版本里的内容，同样只动被点的那一行 */
function syncContentSelection(): void {
  const m = store.manage;
  if (!m) return;
  panelEl.querySelectorAll<HTMLElement>(".crow[data-name]").forEach((row) => {
    const on = m.selected.has(row.dataset.name ?? "");
    row.classList.toggle("is-picked", on);
    const chk = row.querySelector<HTMLElement>(".check");
    if (chk) {
      chk.classList.toggle("is-on", on);
      chk.innerHTML = on ? icon("check", 12) : "";
    }
  });
  const blocks = manageBlocks(store);
  patchBlocks(panelEl, { mbulk: blocks.bulk });
}

/* ---------------- 进度条：按任务就地更新 ---------------- */

let dockShell = false;
const dockRows = new Map<string, HTMLElement>();

function dockHost(): HTMLElement {
  if (!dockShell) {
    dockEl.innerHTML = `<div class="dock" role="status" aria-live="polite"></div>`;
    dockShell = true;
  }
  return dockEl.querySelector<HTMLElement>(".dock")!;
}

function paintDock(): void {
  const live = runningTasks(store.tasks).slice(0, 2);
  const rest = runningTasks(store.tasks).length - live.length;

  if (!live.length) {
    if (!dockEl.hidden) {
      dockEl.hidden = true;
      dockHost().innerHTML = "";
      dockRows.clear();
    }
    return;
  }

  const wasHidden = dockEl.hidden;
  dockEl.hidden = false;
  const host = dockHost();
  const keep = new Set(live.map((t) => t.id));

  for (const [id, row] of dockRows) {
    if (keep.has(id)) continue;
    row.remove();
    dockRows.delete(id);
  }

  let more = host.querySelector<HTMLElement>(".dock-more");
  if (rest > 0) {
    if (!more) {
      more = document.createElement("div");
      more.className = "dock-more";
      host.appendChild(more);
    }
    more.textContent = `还有 ${rest} 个任务在排队`;
  } else if (more) {
    more.remove();
    // 变量还指着删掉的节点的话，下面 insertBefore 会拿它当参照物而抛错
    more = null;
  }

  for (const t of live) {
    const pct = percentOf(t);
    let row = dockRows.get(t.id);
    if (!row) {
      const holder = document.createElement("div");
      holder.innerHTML = dockRowHtml(t);
      row = holder.firstElementChild as HTMLElement;
      host.insertBefore(row, more);
      dockRows.set(t.id, row);
      // 进度页按这个 id 找对应的那一条，别在点击时再去翻任务列表
      row.dataset.taskId = t.id;
      row.classList.add("is-new");
      window.setTimeout(() => row!.classList.remove("is-new"), 400);
      continue;
    }
    const slot = (name: string): HTMLElement | null => row!.querySelector<HTMLElement>(`[data-slot="${name}"]`);
    const phase = slot("phase");
    const speed = slot("speed");
    const label = slot("label");
    const pctEl = slot("pct");
    const bar = slot("bar");
    if (label && label.textContent !== t.label) label.textContent = t.label;
    if (phase && phase.textContent !== t.phase) phase.textContent = t.phase;
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (speed) speed.textContent = fmtSpeed(t.speed);
    // 宽度交给 CSS 过渡，这里只写目标值，视觉上是连续爬升而不是一跳一跳
    if (bar) bar.style.width = `${pct}%`;
  }

  if (wasHidden) {
    dockEl.classList.remove("is-enter");
    void dockEl.offsetWidth;
    dockEl.classList.add("is-enter");
  }
}

/* ------------------------------------------------------------------ *
 * 提示
 * ------------------------------------------------------------------ */

let toastTimer = 0;

/** kind: ok = 普通完成，warn = 值得看一眼，bad = 这件事没成；hold 是这句话留几毫秒 */
function toast(message: string, kind: "ok" | "warn" | "bad" = "ok", hold = 2600): void {
  toastEl.textContent = message;
  toastEl.className = `toast is-on ${kind}`;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.className = "toast";
  }, hold);
}

function guard(flag: string): boolean {
  if (store.busy === flag) return false;
  store.busy = flag;
  return true;
}

/* ------------------------------------------------------------------ *
 * 数据
 * ------------------------------------------------------------------ */

async function loadEnv(): Promise<void> {
  try {
    store.env = await core.env();
  } catch (err) {
    toast(friendly(err, "没有读到本机环境，功能可能不完整。"), "warn");
  }
}

// 装完一个版本会先触发一次刷新、再做一次目录清理，两次读盘会并发；
// 只认最后一次发出的请求，晚到的旧结果不许覆盖新结果。
let loadSeq = 0;

async function loadVersions(): Promise<void> {
  const seq = ++loadSeq;
  try {
    const list = await core.versions();
    const disk = await core.disk();
    if (seq !== loadSeq) return;
    store.versions = list;
    store.diskMb = disk;
  } catch (err) {
    if (seq !== loadSeq) return;
    toast(friendly(err, "版本列表没有读出来，可以再试一次。"), "warn");
  }
}

async function loadRemote(force = false): Promise<void> {
  if (store.remote && !force) return;
  store.remoteError = null;
  if (force) store.remote = null;
  if (store.view === "install") paintPanel();
  try {
    store.remote = await core.remote();
  } catch (err) {
    store.remote = null;
    store.remoteError = friendly(err, "网络没有连上，稍后再试。");
  }
  if (store.view === "install") paintPanel();
}

/* ------------------------------------------------------------------ *
 * 游戏进程
 * ------------------------------------------------------------------ */

let lastGameKey = "";

function gameKey(): string {
  const g = store.game;
  if (!g) return "";
  return `${g.running}|${g.version}|${g.exited}|${g.exitCode ?? ""}|${g.crash?.kind ?? ""}`;
}

/** 被手动收起的崩溃报告指纹：同一份不再反复弹 */
let crashDismissed = "";

function crashKey(crash: Crash | null): string {
  return crash ? `${crash.report}|${crash.summary}` : "";
}

async function pollGame(force = false): Promise<void> {
  let next;
  try {
    next = await core.gameState();
  } catch {
    return;
  }
  // 用户点过「收起」的那一份，等下一次启动再提
  if (next.crash && crashKey(next.crash) === crashDismissed) {
    next = { ...next, crash: null };
  }
  const before = gameKey();
  store.game = next;
  const after = gameKey();
  if (before === after && !force) return;

  if (next.crash && before !== after) {
    toast(`${next.crash.kind}，看一下日志`, "warn");
  }
  if (store.view === "versions" || store.view === "home") {
    paintPanel();
  } else {
    paintRail();
  }
}

/* ------------------------------------------------------------------ *
 * 安装详情
 * ------------------------------------------------------------------ */

// 已经问过的加载器与 Fabric API 记在这里：切来切去不再重新联网
const loaderMemo = new Map<string, LoaderOption[]>();
const apiMemo = new Map<string, ApiVersion[]>();

function bestLoader(list: LoaderOption[]): LoaderOption | undefined {
  return list.find((l) => l.answered && l.supported && l.key === "fabric") ?? list.find((l) => l.answered && l.supported);
}

async function openSheet(id: string, refresh = false): Promise<void> {
  store.showLog = false;
  const memo = refresh ? null : loaderMemo.get(id);
  const chosen = memo ? bestLoader(memo) : undefined;
  store.sheet = {
    id,
    info: null,
    loaders: memo ?? null,
    loader: chosen?.key ?? "vanilla",
    loaderVersion: chosen ? (chosen.recommended ?? chosen.versions[0] ?? "") : "",
    apiVersions: apiMemo.get(id) ?? null,
    api: apiMemo.get(id)?.[0]?.version ?? "",
    error: null,
    busy: false,
    name: "",
  };
  paintSheet();
  if (memo && chosen?.key === "fabric" && !apiMemo.has(id)) void loadApi(id);

  try {
    const info = await core.versionInfo(id);
    if (store.sheet?.id === id) {
      store.sheet.info = info;
      paintSheet();
    }
  } catch (err) {
    if (store.sheet?.id === id) {
      store.sheet.error = friendly(err, "这个版本的资料没有拿到，可以再试一次。");
      paintSheet();
    }
    return;
  }

  if (memo) return;

  try {
    const loaders = await core.loaders(id, refresh);
    loaderMemo.set(id, loaders);
    if (store.sheet?.id !== id) return;
    store.sheet.loaders = loaders;
    const best = bestLoader(loaders);
    if (best && store.sheet.loader === "vanilla") {
      store.sheet.loader = best.key;
      store.sheet.loaderVersion = best.recommended ?? best.versions[0] ?? "";
    }
    paintSheet();
    if (store.sheet.loader === "fabric") void loadApi(id);
  } catch {
    if (store.sheet?.id !== id) return;
    store.sheet.loaders = [];
    paintSheet();
  }
}

// Modrinth 按加载器名字筛（fabric / quilt），跟具体加载器版本号无关
async function loadApi(id: string): Promise<void> {
  const cached = apiMemo.get(id);
  if (cached) {
    const sheet = store.sheet;
    if (sheet && sheet.id === id) {
      sheet.apiVersions = cached;
      sheet.api = cached[0]?.version ?? "";
      paintSheet();
    }
    return;
  }
  try {
    const list = await core.fabricApi(id, "fabric");
    apiMemo.set(id, list);
    if (!store.sheet || store.sheet.id !== id) return;
    // 只换「Fabric API」那一块，简介、名字、加载器卡都不动
    store.sheet.apiVersions = list;
    store.sheet.api = list[0]?.version ?? "";
  } catch {
    if (!store.sheet || store.sheet.id !== id) return;
    store.sheet.apiVersions = [];
    store.sheet.api = "";
  }
  paintSheet();
}

// 浮层淡出再拆，别和整块重绘抢同一帧；blur 的合成层留在过渡里一起走，拆得干净也不闪
let sheetClosing = 0;

function closeSheet(): void {
  const host = overlayEl().querySelector<HTMLElement>("#sheet-layer");
  const parts = host ? Array.from(host.querySelectorAll<HTMLElement>(".sheet-scrim, .sheet")) : [];
  store.sheet = null;
  if (!host || parts.length === 0) {
    paintSheet();
    return;
  }
  for (const el of parts) el.classList.add("is-closing");
  const token = ++sheetClosing;
  window.setTimeout(() => {
    if (token !== sheetClosing) return;
    host.remove();
  }, 170);
}

async function retryLoaders(): Promise<void> {
  const sheet = store.sheet;
  if (!sheet) return;
  const id = sheet.id;
  sheet.loaders = null;
  paintSheet();
  try {
    const loaders = await core.loaders(id, true);
    if (!store.sheet || store.sheet.id !== id) return;
    store.sheet.loaders = loaders;
    const best = loaders.find((l) => l.answered && l.supported);
    if (best && !loaders.some((l) => l.answered && l.supported && l.key === store.sheet!.loader)) {
      store.sheet.loader = best.key;
      store.sheet.loaderVersion = best.recommended ?? best.versions[0] ?? "";
    }
    paintSheet();
    if (store.sheet.loader === "fabric") void loadApi(id);
  } catch {
    if (!store.sheet || store.sheet.id !== id) return;
    store.sheet.loaders = [];
    paintSheet();
  }
}

function pickLoader(key: string): void {
  const sheet = store.sheet;
  if (!sheet) return;
  const option = sheet.loaders?.find((l) => l.key === key);
  if (option && option.answered && !option.supported) return;
  if (option && !option.answered) {
    toast("这个加载器的列表这次没拿到，正在重新查…", "warn");
    void retryLoaders();
    return;
  }
  sheet.loader = key;
  sheet.loaderVersion = option ? (option.recommended ?? option.versions[0] ?? "") : "";
  const cached = apiMemo.get(sheet.id);
  sheet.apiVersions = key === "fabric" ? (cached ?? null) : null;
  sheet.api = key === "fabric" ? (cached?.[0]?.version ?? "") : "";
  // 只换加载器卡与 Fabric API 两块，不联网、不整块重画
  paintSheet();
  if (key === "fabric" && !cached) void loadApi(sheet.id);
}

async function confirmInstall(): Promise<void> {
  const sheet = store.sheet;
  if (!sheet || sheet.busy) return;
  const id = sheet.id;
  const label = sheet.name.trim() || id;
  const loader = sheet.loader === "vanilla" ? null : sheet.loader;
  const options = {
    loader,
    loaderVersion: loader ? sheet.loaderVersion : null,
    fabricApi: loader === "fabric" ? sheet.api : null,
    name: sheet.name.trim() || null,
  };
  // 点了就开始：先把版本页铺好（不播入场，省掉一次强制回流），浮层随后淡出盖在上面
  store.installing = { id, label };
  store.view = "versions";
  paint({ top: true });
  closeSheet();
  try {
    await core.install(id, options);
    toast(`开始安装 ${label}`, "ok");
  } catch (err) {
    store.installing = null;
    if (store.view === "versions") repaintList();
    toast(friendly(err, "安装没有开始，稍后再试一次。"), "warn");
  }
}

/* ------------------------------------------------------------------ *
 * 动作
 * ------------------------------------------------------------------ */

async function goto(view: View): Promise<void> {
  if (store.view === view) return;
  store.view = view;
  paint({ animate: true, top: true });
  if (view === "install" && !store.remote) void loadRemote();
  if (view === "progress") void ensureHistory();
  if (view === "settings" && !store.env) void loadEnvThenPaint();
  if (view === "plugins" && store.pluginsTab === "market" && !store.pluginMarket) void loadPluginMarket(false);
  if (view === "plugins" && store.pluginsTab === "log") void refreshPluginLog();
}

/* ------------------------------------------------------------------ *
 * 进度中心：历史分段读取
 * ------------------------------------------------------------------ */

/** 一页取多少条：四十条够翻一屏半，到底了再取下一页 */
const HISTORY_PAGE = 40;

let historyLoaded = false;
let historyPending: Promise<void> | null = null;

/** 第一次进「进度」只取一页，别一进去就把全部历史读出来 */
function ensureHistory(): Promise<void> {
  if (historyLoaded) return Promise.resolve();
  // 并发进来的两次调用等同一个请求，不要取两遍第一页
  if (!historyPending) {
    historyPending = loadHistory(false).finally(() => {
      historyPending = null;
    });
  }
  return historyPending;
}

function repaintHistory(): void {
  if (store.view === "progress") patchBlocks(panelEl, { histlist: progressBody(store), histtools: progressTools(store) });
}

async function loadHistory(more: boolean): Promise<void> {
  if (more) {
    if (store.historyLoadingMore || store.history.length >= store.historyTotal) return;
    store.historyLoadingMore = true;
  } else {
    if (store.historyBusy) return;
    store.historyBusy = true;
  }
  repaintHistory();
  try {
    const offset = more ? store.history.length : 0;
    const page = await core.history(offset, HISTORY_PAGE);
    // 这段等待期间可能又落下几条新记录，按条数偏移会重出几条，按 id 去重更稳
    const seen = new Set(store.history.map((e) => e.id));
    const fresh = page.items.filter((e) => !seen.has(e.id));
    store.history = more ? [...store.history, ...fresh] : fresh;
    store.historyTotal = page.total;
    historyLoaded = true;
  } catch (err) {
    toast(friendly(err, "历史没读出来，过一会儿再试一次。"), "warn");
  } finally {
    store.historyBusy = false;
    store.historyLoadingMore = false;
    repaintHistory();
  }
}

async function clearHistory(): Promise<void> {
  const clearOk = await askOk({
    title: "清空进度记录？",
    message: "清掉之后就没法回看以前下载和启动的经过了。",
    ok: "清空",
    danger: true,
  });
  if (!clearOk) return;
  try {
    await core.historyClear();
    store.history = [];
    store.historyTotal = 0;
    // 清空之后再去问核心也是空的，下回进来不必重读
    historyLoaded = true;
    repaintHistory();
    toast("记录清空了");
  } catch (err) {
    toast(friendly(err, "记录没能清掉，过一会儿再试一次。"), "warn");
  }
}

/** 点进度条上的一行：跳到进度页，把对应的那条滚到眼前 */
async function jumpToHistory(taskId: string): Promise<void> {
  if (!taskId) return;
  if (store.view !== "progress") await goto("progress");
  // 第一次进来时历史还在路上，等它铺好再找，不然滚不到
  await ensureHistory();
  const row = panelEl.querySelector<HTMLElement>(`[data-hist-id="${CSS.escape(taskId)}"]`);
  if (!row) {
    // 这条已经不在这一页里（还在跑的会落在「正在进行」那块），退回页首
    panelEl.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }
  row.scrollIntoView({ block: "center", behavior: "smooth" });
  row.classList.add("is-hit");
  window.setTimeout(() => row.classList.remove("is-hit"), 1200);
}

/** 顶栏那颗按钮的去处：设置页的「账号」分区，登录入口都在那里 */
async function gotoToAccounts(): Promise<void> {
  if (store.view !== "settings") {
    await goto("settings");
  }
  switchSetTab("account");
  window.setTimeout(() => panelEl.querySelector<HTMLElement>(".set-body")?.scrollIntoView({ block: "start" }), 40);
}

async function loadEnvThenPaint(): Promise<void> {
  await loadEnv();
  paintPanel();
}

async function launchGame(id: string): Promise<void> {
  if (!guard(`launch:${id}`)) return;
  try {
    // 插件可以在这条链上改启动参数：加 JVM 参数、加游戏参数、加环境变量
    const carried = await dispatchHook("kernel.launchArgs", { versionId: id, patch: { jvm: [], game: [], env: {} } });
    const patch = (carried.patch ?? null) as LaunchPatch | null;
    await core.launch(id, patch);
    toast(`正在启动 ${id}`, "ok");
    void dispatchHook("kernel.afterLaunch", { versionId: id });
    // 启动后先密一点看两眼，确认进程真的活着
    window.setTimeout(() => void pollGame(true), 900);
    window.setTimeout(() => void pollGame(true), 2600);
  } catch (err) {
    toast(friendly(err, "没有启动起来，检查一下 Java 和版本文件。"), "warn");
    window.setTimeout(() => void pollGame(true), 400);
  } finally {
    store.busy = null;
    flashRow(id);
    void loadVersions().then(() => {
      if (store.view === "versions") paintPanel();
    });
  }
}

function flashRow(id: string): void {
  const row = panelEl.querySelector<HTMLElement>(`.row[data-id="${CSS.escape(id)}"]`);
  if (!row) return;
  row.classList.add("is-opening");
  window.setTimeout(() => row.classList.remove("is-opening"), 700);
}

async function repairVersion(id: string): Promise<void> {
  if (!guard(`repair:${id}`)) return;
  try {
    await core.repair(id);
    toast(`正在补全 ${id}`, "ok");
  } catch (err) {
    toast(friendly(err, "补全没有开始，稍后再试一次。"), "warn");
  } finally {
    store.busy = null;
  }
}

async function killGame(): Promise<void> {
  try {
    await core.killGame();
    toast("已经关掉游戏", "ok");
    window.setTimeout(() => void pollGame(true), 500);
  } catch (err) {
    toast(friendly(err, "没有关掉，可以再点一次。"), "warn");
  }
}

async function toggleLog(): Promise<void> {
  const running = store.game?.running ? store.game.version : store.game?.version;
  if (!running) return;
  store.showLog = !store.showLog;
  if (store.showLog && !store.log) {
    try {
      store.log = await core.gameLog(running);
    } catch (err) {
      store.log = friendly(err, "日志没有读出来。");
    }
  }
  paintPanel();
}

async function openLog(): Promise<void> {
  const layer = document.getElementById("log-layer");
  if (!layer) return;
  const running =
    (store.game?.running ? store.game.version : store.game?.version) ??
    store.env?.lastVersion ??
    store.versions[0]?.id ??
    null;
  store.report = null;
  store.reportZh = null;
  store.reportBusy = true;
  paintLog();
  try {
    store.report = await core.logReport(running ?? null);
  } catch (err) {
    store.report = {
      source: "none",
      path: "",
      bytes: 0,
      lines: 0,
      findings: [],
      tail: [friendly(err, "日志没有读出来。")],
      modCount: 0,
    };
  } finally {
    store.reportBusy = false;
    paintLog();
  }
}

function paintLog(): void {
  const layer = document.getElementById("log-layer");
  if (!layer) return;
  if (!store.report && !store.reportBusy) {
    layer.innerHTML = "";
    return;
  }
  if (!layer.firstElementChild) {
    layer.innerHTML = logHtml(store);
    return;
  }
  patchBlocks(layer, { logbody: logBody(store) });
}

function closeLog(): void {
  const layer = document.getElementById("log-layer");
  if (layer) layer.innerHTML = "";
  store.report = null;
  store.reportZh = null;
}

async function translateLog(): Promise<void> {
  const report = store.report;
  if (!report) return;
  if (store.reportZh) {
    store.reportZh = null;
    paintLog();
    return;
  }
  if (!report.findings.length) return;
  // 标题和建议本来就是中文，真正要翻的是那几行英文报错原文
  const lines = report.findings.map((f) => f.evidence);
  const idx = lines.map((line, i) => (line.trim() ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return;
  try {
    const translated = await core.translate(idx.map((i) => lines[i]));
    const filled: string[] = new Array(report.findings.length).fill("");
    idx.forEach((at, n) => {
      filled[at] = translated[n] ?? "";
    });
    store.reportZh = filled;
  } catch (err) {
    toast(friendly(err, "这次没翻译成，过一会儿再点一次。"), "warn");
    return;
  }
  paintLog();
}

async function dismissCrash(): Promise<void> {  crashDismissed = crashKey(store.game?.crash ?? null);
  if (store.game) store.game = { ...store.game, crash: null };
  store.showLog = false;
  paintPanel();
}

async function removeVersion(id: string): Promise<void> {
  // 删版本是不可逆的大事（哪怕进回收站，存档也跟着走了），先问一句
  store.ask = {
    title: `把 ${id} 放走？`,
    lines: [
      "整个版本文件夹会被放进回收站：游戏、模组、材质、存档都在里面。",
      "想反悔的话，去回收站还原就能捞回来。",
    ],
    confirm: "放进回收站",
    cancel: "先留着",
  };
  askAction = async () => {
    closeAsk();
    await doRemoveVersion(id, true);
  };
  paintAsk();
}

async function doRemoveVersion(id: string, trash: boolean): Promise<void> {
  try {
    await core.remove(id, trash);
    await loadVersions();
    paint();
    toast(`${id} ${trash ? "已放进回收站" : "已删掉"}`, "ok");
  } catch (err) {
    toast(friendly(err, "没有移出去，再试一次。"), "warn");
  }
}

async function reveal(id?: string): Promise<void> {
  try {
    await core.reveal(id);
    toast(IS_TAURI ? "已在文件管理器里打开" : "预览模式打不开文件管理器", IS_TAURI ? "ok" : "warn");
  } catch (err) {
    toast(friendly(err, "打不开这个目录。"), "warn");
  }
}

async function setJavaMode(mode: "auto" | "path", path?: string): Promise<void> {
  const before = store.env;
  if (!before) return;
  // 先在本地把选择切过去，界面立刻有反应，再让核心慢慢落盘
  store.env = { ...before, javaMode: mode, javaPath: mode === "path" ? (path ?? before.javaPath) : before.javaPath };
  paintJava();
  try {
    const fresh = await core.setJavaMode(mode, path);
    store.env = fresh;
    paintJava();
  } catch (err) {
    store.env = before;
    paintJava();
    toast(friendly(err, "没有换成，再试一次。"), "warn");
  }
}

async function pickJava(): Promise<void> {
  try {
    const env = await core.pickJava();
    if (!env) return;
    store.env = env;
    paintPanel();
    toast(IS_TAURI ? "已换用这份 Java" : "预览模式不会真的换 Java", IS_TAURI ? "ok" : "warn");
  } catch (err) {
    toast(friendly(err, "没有换成，再试一次。"), "warn");
  }
}

async function rescanJava(): Promise<void> {
  try {
    const list = await core.scanJava();
    if (store.env) store.env = { ...store.env, javas: list };
    paintPanel();
    toast(list.length ? `找到 ${list.length} 份 Java` : "本机没有找到 Java", list.length ? "ok" : "warn");
  } catch (err) {
    toast(friendly(err, "扫描没有完成，再试一次。"), "warn");
  }
}

/** 缺 Java 时手动补一份：下载进度会出现在「进度」页。 */
async function ensureJava(needed: number): Promise<void> {
  toast(`正在补一份 Java ${needed}，进度在「进度」页`);
  try {
    const path = await core.javaEnsure(needed);
    toast(`Java ${needed} 装好了，已登记进系统 PATH`, "ok");
    const list = await core.scanJava();
    if (store.env) store.env = { ...store.env, javas: list };
    paintPanel();
    void path;
  } catch (err) {
    toast(friendly(err, "Java 没补成，检查网络后重试。"), "warn");
  }
}

function beginRename(): void {
  const env = store.env;
  if (!env) return;
  const cell = panelEl.querySelector<HTMLElement>('[data-slot="username"]');
  if (!cell) return;
  cell.innerHTML = `<input class="inline-input" id="rename-input" value="${env.username}" spellcheck="false" autocomplete="off" />`;
  const input = panelEl.querySelector<HTMLInputElement>("#rename-input");
  if (!input) return;
  input.focus();
  input.select();
  const commit = async (): Promise<void> => {
    const name = input.value.trim();
    if (!name || name === env.username) {
      paintPanel();
      return;
    }
    try {
      store.env = await core.setUsername(name);
      paintPanel();
      toast("启动时会用这个名字", "ok");
    } catch (err) {
      paintPanel();
      toast(friendly(err, "名字没有改成，再试一次。"), "warn");
    }
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void commit();
    if (e.key === "Escape") paintPanel();
  });
  input.addEventListener("blur", () => void commit());
}

async function cancelTask(taskId: string): Promise<void> {
  // 先在本地点掉这一行：网络还在收尾时用户也能立刻看到「停下了」
  const local = store.tasks.find((t) => t.id === taskId);
  if (local && local.state === "running") {
    local.state = "cancelled";
    local.phase = "已停下";
    local.speed = 0;
    paintDock();
  }
  try {
    await core.cancel(taskId);
  } catch (err) {
    toast(friendly(err, "没能停下这个任务。"), "warn");
  }
}

/* ------------------------------------------------------------------ *
 * 主页与登录
 * ------------------------------------------------------------------ */

function overlayEl(): HTMLElement {
  return document.getElementById("overlay")!;
}

function paintLogin(): void {
  const host = overlayEl();
  if (!store.login) {
    host.innerHTML = "";
    return;
  }
  // 已经在显示就只换 tabs 与 body：切登录方式不会把整层重建
  if (host.querySelector(".login")) {
    patchBlocks(host, loginBlocks(store));
    return;
  }
  const snap = snapFocus(host);
  host.innerHTML = loginHtml(store);
  restoreFocus(snap);
}

function blankLoginForm(name = ""): LoginForm {
  return { name, server: "", email: "", password: "", error: null, busy: false };
}

function openLogin(mode: LoginMode = "offline"): void {
  const env = store.env;
  // 已经在某个体系里登录着，就停在那套体系上；否则停在调用方要的那套
  const kind = env?.account?.kind;
  const start: LoginMode = kind === "littleskin" || kind === "microsoft" ? kind : mode;
  store.login = {
    mode: start,
    forms: {
      // 离线栏预填的是「离线名字」，正版/LittleSkin 的账号名不能顶掉它
      offline: blankLoginForm(env?.username ?? ""),
      littleskin: blankLoginForm(),
      microsoft: blankLoginForm(),
    },
    device: null,
    msClient: env?.msClientId ?? "",
  };
  paintLogin();
  focusLoginField();
}

function focusLoginField(): void {
  const first = overlayEl().querySelector<HTMLInputElement>(".login-pane .pane-form input");
  window.setTimeout(() => first?.focus(), 60);
}

/** 当前这套体系自己的那份状态 */
function activeForm(): LoginForm | null {
  return store.login ? store.login.forms[store.login.mode] : null;
}

/** 切体系前把正在敲的内容存回它自己那套，切回来不会丢 */
function sessionDraftLoginFields(mode: LoginMode): void {
  const form = store.login?.forms[mode];
  if (!form) return;
  if (mode === "offline") form.name = readField("login-name") || form.name;
  if (mode === "littleskin") {
    form.email = readField("login-email") || form.email;
    form.password = readField("login-password") || form.password;
  }
}

function closeLogin(): void {
  // 关掉面板就别再等那个窗口了，顺手把窗口收掉
  void core.msWindowClose();
  if (!store.login) return;
  stopMsPoll();
  store.login = null;
  paintLogin();
}

/** 输入框里的值以界面上正在敲的为准，免得重画把内容冲掉 */
function readField(id: string): string {
  const el = document.getElementById(id) as HTMLInputElement | null;
  return el ? el.value.trim() : "";
}

function loginFailed(message: string): void {
  void core.msWindowClose();
  const form = activeForm();
  if (!form) return;
  form.busy = false;
  form.error = message;
  paintLogin();
}

function afterLogin(env: Env, message: string): void {
  store.env = env;
  store.login = null;
  paintLogin();
  refreshHomeIdentity();
  void loadAccounts();
  toast(message, "ok");
}

/** 换了账号只补主页的问候语/模型/账号胶囊，别的部分一律不动 */
function refreshHomeIdentity(): void {
  if (store.view === "home") {
    patchBlocks(panelEl, homeAccountBlocks(store));
    bindAvatar(panelEl);
  } else {
    paintRail();
  }
}

async function loginOffline(): Promise<void> {
  const login = store.login;
  const form = activeForm();
  if (!login || !form || form.busy) return;
  const name = readField("login-name") || form.name;
  if (!name) {
    loginFailed("起一个名字就能开始。");
    return;
  }
  form.busy = true;
  form.error = null;
  paintLogin();
  try {
    afterLogin(await core.loginOffline(name), `现在用 ${name} 玩`);
  } catch (err) {
    loginFailed(friendly(err, "没有登录上，再试一次。"));
  }
}

async function loginLittleSkin(): Promise<void> {
  const login = store.login;
  const form = activeForm();
  if (!login || !form || form.busy) return;
  const email = readField("login-email") || form.email;
  const password = readField("login-password") || form.password;
  if (!email || !password) {
    loginFailed("邮箱和密码都要填一下。");
    return;
  }
  form.busy = true;
  form.error = null;
  paintLogin();
  try {
    afterLogin(await core.loginLittleSkin(login.forms.littleskin.server, email, password), `已经用 ${email} 登录`);
  } catch (err) {
    loginFailed(friendly(err, "没有登录上，检查一下账号密码。"));
  }
}

let msTimer = 0;

function stopMsPoll(): void {
  if (msTimer) window.clearTimeout(msTimer);
  msTimer = 0;
}

function scheduleMsPoll(deviceCode: string, seconds: number): void {
  stopMsPoll();
  msTimer = window.setTimeout(async () => {
    const login = store.login;
    if (!login || !login.device) return;
    try {
      const env = await core.msPoll(deviceCode);
      if (env) {
        afterLogin(env, "正版登录完成");
        return;
      }
    } catch (err) {
      loginFailed(friendly(err, "登录没有完成，可以再点一次。"));
      return;
    }
    scheduleMsPoll(deviceCode, store.login?.device?.interval ?? seconds);
  }, Math.max(3, seconds) * 1000);
}

async function loginMsStart(): Promise<void> {
  const login = store.login;
  const form = login?.forms.microsoft;
  if (!login || !form || form.busy) return;
  const client = readField("login-client") || login.msClient;
  login.msClient = client;
  form.busy = true;
  form.error = null;
  paintLogin();
  try {
    // 登录面板里填了应用 ID 就先存下来，后端用的是设置里那份
    if (client && client !== store.env?.msClientId) {
      await core.setMsClient(client);
      if (store.env) store.env.msClientId = client;
    }
    await core.msWindow();
    // 登录窗口里点完，授权码会从事件回来；这里只把等待状态留着
    if (!store.login) return;
    store.login.forms.microsoft.busy = true;
    paintLogin();
  } catch (err) {
    loginFailed(friendly(err, "没打开登录窗口，重试一次看看。"));
  }
}

/** 登录窗口回来：拿到码就换登录状态，出错就把话说清楚 */
async function onMsCode(ev: { code: string | null; error: string | null }): Promise<void> {
  const login = store.login;
  if (!login) return;
  if (ev.error || !ev.code) {
    loginFailed(ev.error || "这次登录没有完成，重试一次就行。");
    return;
  }
  try {
    const env = await core.msCode(ev.code);
    afterLogin(env, "登录成功，现在用的是正版账号。");
  } catch (err) {
    loginFailed(friendly(err, "这次登录没有完成，重试一次就行。"));
  }
}

/** 登录窗口被关掉：如果还没登录成功，就把按钮放开，别一直转 */
function onMsClosed(): void {
  const form = store.login?.forms.microsoft;
  if (!form || !form.busy) return;
  form.busy = false;
  form.error = "登录窗口关掉了，想登再点一次。";
  paintLogin();
}

async function copyCode(): Promise<void> {
  const code = store.login?.device?.userCode;
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    toast("这串码已经复制好了", "ok");
  } catch {
    toast("复制没有成功，手动记一下这串码。", "warn");
  }
}

async function logoutAccount(): Promise<void> {
  try {
    store.env = await core.logout();
    // 退出只影响「当前用哪个」，登录面板里三套体系各自记住的档案都还在
    void loadAccounts();
    if (store.login) {
      store.login.forms.microsoft.busy = false;
      store.login.forms.microsoft.error = null;
      store.login.device = null;
    }
    stopMsPoll();
    paintLogin();
    refreshHomeIdentity();
    toast("已经退出登录", "ok");
  } catch (err) {
    toast(friendly(err, "没有退出成功，再试一次。"), "warn");
  }
}

/* ------------------------------------------------------------------ *
 * 主页
 * ------------------------------------------------------------------ */

async function homeLaunch(): Promise<void> {
  const select = panelEl.querySelector<HTMLSelectElement>("#home-version");
  const id = select?.value || store.env?.lastVersion || store.versions.find((v) => v.ready)?.id;
  if (!id) {
    toast("先装一个版本，再回来按这个按钮。", "warn");
    return;
  }
  if (store.game?.running) {
    toast("游戏已经在跑了", "warn");
    return;
  }
  await launchGame(id);
}

async function setHomeVersion(id: string): Promise<void> {
  if (!id) return;
  try {
    await core.setLastVersion(id);
    if (store.env) store.env = { ...store.env, lastVersion: id };
  } catch {
    /* 只是记一下上次的选择，记不住也不影响这次启动 */
  }
}

/* ------------------------------------------------------------------ *
 * 版本改名与复制
 * ------------------------------------------------------------------ */

function beginRenameVersion(id: string): void {
  const row = panelEl.querySelector<HTMLElement>(`.row[data-id="${CSS.escape(id)}"] .row-name`);
  if (!row) return;
  row.innerHTML = `<input class="inline-input mono" id="row-rename" value="${escAttr(id)}" spellcheck="false" autocomplete="off" />`;
  const input = row.querySelector<HTMLInputElement>("#row-rename");
  if (!input) return;
  input.focus();
  input.select();
  const commit = async (): Promise<void> => {
    const name = input.value.trim();
    if (!name || name === id) {
      repaintList();
      return;
    }
    try {
      const final = await core.renameVersion(id, name);
      await loadVersions();
      repaintList();
      paintRail();
      toast(`已改名为 ${final}`, "ok");
    } catch (err) {
      repaintList();
      toast(friendly(err, "名字没有改成，再试一次。"), "warn");
    }
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void commit();
    if (e.key === "Escape") repaintList();
  });
  input.addEventListener("blur", () => void commit());
}

function escAttr(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

async function cloneVersionNow(id: string): Promise<void> {
  if (!guard(`clone:${id}`)) return;
  try {
    const name = await core.cloneVersion(id);
    await loadVersions();
    paintPanel();
    toast(`已经复制成 ${name}`, "ok");
  } catch (err) {
    toast(friendly(err, "没有复制成，再试一次。"), "warn");
  } finally {
    store.busy = null;
  }
}

/* ------------------------------------------------------------------ *
 * 下载页：模组 / 材质包 / 光影
 * ------------------------------------------------------------------ */

const NONE_FILTER = "all";

/** 主页选中的版本，资源推荐跟它走 */
function homePin(): string {
  // 只看内核版本号：版本可能被改成「26.2生存」这种名字，名字本身不是游戏版本
  const picked = store.env?.lastVersion;
  const hit = picked ? store.versions.find((v) => v.id === picked) : undefined;
  const hitMc = baseMc(hit?.mc);
  if (hitMc) return hitMc;
  for (const v of store.versions) {
    const mc = baseMc(v.mc);
    if (mc) return mc;
  }
  return "";
}

function resFolderHint(kind: ResKind): string {
  return RES_FOLDER[kind];
}

function paintDl(withHead = false): void {
  if (store.view !== "install") return;
  const b = installBlocks(store);
  // 头部只有在换分栏时才换：搜索框被换掉就会丢焦点、丢光标
  if (withHead) {
    patchBlocks(panelEl, b);
    syncVLists();
    return;
  }
  // 资源分栏里筛选条与卡片各自成块，翻页时不动下拉框
  patchBlocks(
    panelEl,
    store.dlTab === "game" ? { dltabs: b.dltabs, dlregion: b.dlregion } : { dltabs: b.dltabs, resfilters: b.resfilters, resgrid: b.resgrid },
  );
  syncVLists();
}

async function switchDlTab(tab: ResKind | "game"): Promise<void> {
  if (store.dlTab === tab) return;
  store.dlTab = tab;
  if (tab === "game") {
    store.res = null;
    paintDl(true);
    return;
  }
  const pin = homePin();
  store.res = {
    kind: tab,
    homeVersion: pin,
    items: null,
    total: 0,
    nextOffset: 0,
    done: false,
    loadingMore: false,
    error: null,
    gameVersion: NONE_FILTER,
    loader: NONE_FILTER,
    category: "all",
    query: "",
    gameVersions: store.gameVersions,
  };
  paintDl(true);
  await fetchRes();
}

let resSeq = 0;

/* ---------- 短期记忆：同样的条件下再点回来，不重新问网络 ---------- *
 * 只活 90 秒，按「分栏 + 查询 + 版本 + 加载器 + 类型 + 翻页位」做键；
 * 点「刷新」会先把这一类清掉。
 */
const RES_TTL = 90_000;
const resCache = new Map<string, { at: number; page: SearchPage }>();
const verCache = new Map<string, { at: number; list: ResVersion[] }>();

function resCacheKey(r: ResBrowser, offset: number): string {
  const loader = r.kind === "mod" ? r.loader : "";
  return [r.kind, r.query.trim(), r.gameVersion, loader, r.category, String(offset)].join("|");
}

function readResCache(key: string): SearchPage | null {
  const hit = resCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > RES_TTL) {
    resCache.delete(key);
    return null;
  }
  return hit.page;
}

function writeResCache(key: string, page: SearchPage): void {
  if (resCache.size >= 80) {
    const oldest = resCache.keys().next();
    if (!oldest.done) resCache.delete(oldest.value);
  }
  resCache.set(key, { at: Date.now(), page });
}

function versionsCacheKey(id: string, mc: string | null, loader: string | null): string {
  return [id, mc ?? "", loader ?? ""].join("|");
}

function readVersionCache(key: string): ResVersion[] | null {
  const hit = verCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > RES_TTL) {
    verCache.delete(key);
    return null;
  }
  return hit.list;
}

function writeVersionCache(key: string, list: ResVersion[]): void {
  if (verCache.size >= 40) {
    const oldest = verCache.keys().next();
    if (!oldest.done) verCache.delete(oldest.value);
  }
  verCache.set(key, { at: Date.now(), list });
}

/** 清掉某一类资源的记忆（换了条件或者点刷新时用） */
function forgetRes(kind: ResKind | "game"): void {
  for (const key of [...resCache.keys()]) if (key.startsWith(`${kind}|`)) resCache.delete(key);
}

/**
 * CurseForge 那一路时通时不通：合并结果回来时可能一个平台标都没有。
 * 这时安静地再问一次（只补标和 CF 独有条目），问到了就直接画上去。
 */
let badgeRetryTimer = 0;
function scheduleBadgeRetry(mine: ResBrowser, seq: number): void {
  if (badgeRetryTimer) window.clearTimeout(badgeRetryTimer);
  badgeRetryTimer = window.setTimeout(() => {
    badgeRetryTimer = 0;
    if (store.res !== mine || seq !== resSeq) return;
    if (!mine.items?.length) return;
    if (mine.items.some((it) => (it.sources ?? []).length > 1)) return;
    void core
      .resSearch(
        mine.kind,
        mine.query,
        mine.gameVersion === NONE_FILTER ? null : mine.gameVersion,
        mine.kind === "mod" && mine.loader !== NONE_FILTER ? mine.loader : null,
        0,
        mine.category === "all" ? null : mine.category,
      )
      .then((page) => {
        if (store.res !== mine || seq !== resSeq) return;
        const byId = new Map(page.items.map((it) => [it.id, it]));
        let touched = false;
        for (const it of mine.items ?? []) {
          const peer = byId.get(it.id);
          if (peer?.sources?.length && (it.sources ?? []).length !== peer.sources.length) {
            it.sources = peer.sources;
            touched = true;
          }
        }
        if (touched) {
          paintDl();
          void ensureZh(mine);
        }
      })
      .catch(() => {
        /* 补标失败就算了，卡片本身已经能用 */
      });
  }, 9000);
}

/** 只问 Modrinth 的那一路：快到几乎没有等待感，先让列表有东西看 */
async function fetchResFast(mine: ResBrowser, seq: number): Promise<void> {
  try {
    const page = await core.resSearchMr(
      mine.kind,
      mine.query,
      mine.gameVersion === NONE_FILTER ? null : mine.gameVersion,
      mine.kind === "mod" && mine.loader !== NONE_FILTER ? mine.loader : null,
      0,
      mine.category === "all" ? null : mine.category,
    );
    // 合并结果先到就用合并的，别拿这份快的把它盖回去
    if (store.res !== mine || seq !== resSeq || mine.items) return;
    // 按版本筛出空结果时先别铺空态：留给合并那条去退版本
    if (page.items.length === 0 && mine.gameVersion !== NONE_FILTER) return;
    mine.items = pinRecommended(page.items);
    mine.total = page.total;
    mine.nextOffset = page.offset + page.items.length;
    mine.done = page.items.length === 0 || mine.nextOffset >= page.total;
    paintDl();
    void ensureZh(mine);
  } catch {
    // 快速路不通就安静地等合并那条
  }
}

async function fetchRes(append = false, force = false): Promise<void> {
  const res = store.res;
  if (!res) return;
  const mine = res;
  const seq = append ? resSeq : ++resSeq;
  const key = resCacheKey(mine, append ? mine.nextOffset : 0);

  // 同一条件下刚拿过：直接铺回去，一个网络请求都不用发
  if (!force) {
    const hit = readResCache(key);
    if (hit) {
      if (append && mine.items) {
        const seen = new Set(mine.items.map((it) => it.id));
        mine.items = mine.items.concat(hit.items.filter((it) => !seen.has(it.id)));
      } else {
        mine.items = hit.items;
      }
      mine.total = hit.total;
      mine.nextOffset = hit.offset + hit.items.length;
      mine.done = hit.items.length === 0 || mine.nextOffset >= hit.total;
      mine.error = null;
      mine.loadingMore = false;
      paintDl();
      void ensureZh(mine);
      return;
    }
  }

  if (!append) {
    mine.items = null;
    mine.error = null;
    mine.nextOffset = 0;
    mine.done = false;
    mine.loadingMore = false;
    paintDl();
    void fetchResFast(mine, seq);
  } else {
    mine.loadingMore = true;
    paintDl();
  }
  try {
    const page = await core.resSearch(
      mine.kind,
      mine.query,
      mine.gameVersion === NONE_FILTER ? null : mine.gameVersion,
      mine.kind === "mod" && mine.loader !== NONE_FILTER ? mine.loader : null,
      append ? mine.nextOffset : 0,
      mine.category === "all" ? null : mine.category,
    );
    if (store.res !== mine || seq !== resSeq) return;
    // 按版本筛出空结果：自动退回「全部版本」再找一次，别让用户对着空屏幕
    if (!append && page.items.length === 0 && mine.gameVersion !== NONE_FILTER && !mine.fallback) {
      mine.fallback = true;
      mine.gameVersion = NONE_FILTER;
      paintDl();
      void fetchRes();
      return;
    }
    if (append && mine.items) {
      const seen = new Set(mine.items.map((it) => it.id));
      mine.items = mine.items.concat(page.items.filter((it) => !seen.has(it.id)));
    } else if (mine.items) {
      // 快速结果先铺上了：合并那条只补平台标、把只在 CurseForge 有的条目补到后面，
      // 别整批换掉 —— 卡片已经画好了，重画一遍反而闪。
      const byId = new Map(page.items.map((it) => [it.id, it]));
      let touched = false;
      for (const it of mine.items) {
        const peer = byId.get(it.id);
        if (peer?.sources?.length && (it.sources ?? []).length !== peer.sources.length) {
          it.sources = peer.sources;
          touched = true;
        }
      }
      const seen = new Set(mine.items.map((it) => it.id));
      const extra = page.items.filter((it) => !seen.has(it.id));
      if (extra.length > 0) {
        mine.items = mine.items.concat(extra);
        touched = true;
      }
      if (touched) {
        paintDl();
        void ensureZh(mine);
      }
    } else {
      mine.items = pinRecommended(page.items);
    }
    // 翻页位按服务端给的 offset + 这次真正拿到的条数推进，不能用筛过的长度
    mine.nextOffset = page.offset + page.items.length;
    mine.total = page.total;
    mine.done = page.items.length === 0 || mine.nextOffset >= page.total;
    writeResCache(key, page);
    // 一个双平台标都没有：九秒后再补问一次（只补标，不动卡片）
    if (!append) scheduleBadgeRetry(mine, seq);
  } catch (err) {
    if (store.res !== mine || seq !== resSeq) return;
    if (!mine.items) mine.error = friendly(err, "资源站这次没回话，过一会儿再试一次。");
  }
  mine.loadingMore = false;
  paintDl();
  void ensureZh(mine);
}

/* ---------------- 中文名：卡片上英文旁边补一条中文（不重画卡片，只填文字） ---------------- */

const zhCache = new Map<string, string>();
const zhTried = new Set<string>();
let zhBusy = false;

/** 常见模组先用社区叫法（钠 / 机械动力 / 小地图…），不用等翻译服务 */
function applyKnownZh(mine: ResBrowser): void {
  for (const it of mine.items ?? []) {
    if (it.titleZh) continue;
    const zh = knownZh(it.slug, it.title);
    if (!zh || zh === it.title) continue;
    it.titleZh = zh;
    zhCache.set(it.id, zh);
    const slot = panelEl.querySelector<HTMLElement>(`.rcard[data-id="${CSS.escape(it.id)}"] [data-slot="zh"]`);
    if (slot) {
      slot.textContent = zh;
      slot.hidden = false;
    }
  }
}

/** 剩下的逐批交给翻译服务补齐，翻好的直接写进那一格，卡片本体不重画 */
async function ensureZh(mine: ResBrowser): Promise<void> {
  applyKnownZh(mine);
  if (zhBusy || !mine.items?.length) return;
  const need = mine.items.filter((it) => !it.titleZh && !zhCache.has(it.id) && !zhTried.has(it.id)).slice(0, 12);
  if (need.length === 0) return;
  zhBusy = true;
  try {
    const out = await core.translate(need.map((it) => it.title));
    need.forEach((it, i) => {
      zhTried.add(it.id);
      const zh = (out[i] ?? "").trim();
      if (!zh || zh.toLowerCase() === it.title.toLowerCase()) return;
      it.titleZh = zh;
      zhCache.set(it.id, zh);
      const slot = panelEl.querySelector<HTMLElement>(`.rcard[data-id="${CSS.escape(it.id)}"] [data-slot="zh"]`);
      if (slot) {
        slot.textContent = zh;
        slot.hidden = false;
      }
    });
  } catch {
    // 翻译服务不通就不显示中文，别打扰人
  } finally {
    zhBusy = false;
  }
}

let resTimer = 0;

function scheduleRes(): void {
  window.clearTimeout(resTimer);
  resTimer = window.setTimeout(() => void fetchRes(), 260);
}

/* ---------------- 资源详情 ---------------- */

function resLayer(): HTMLElement | null {
  return overlayEl().querySelector<HTMLElement>("#res-layer");
}

function paintRes(): void {
  const detail = store.resDetail;
  const host = overlayEl();
  const layer = resLayer();
  if (!detail) {
    layer?.remove();
    return;
  }
  if (layer) {
    const open = layer.querySelector<HTMLElement>(".res-sheet");
    if (open && open.dataset.resId === detail.id) {
      const blocks = resSheetBlocks(detail);
      if (blocks) patchBlocks(layer, blocks);
      return;
    }
    layer.remove();
  }
  const el = document.createElement("div");
  el.id = "res-layer";
  el.innerHTML = resSheetShell(detail);
  host.appendChild(el);
}

interface ResOpenOptions {
  kind: ResKind;
  item: SearchItem | null;
  /** 只用来选推荐版本的内核版本号，不是筛选条件 */
  hintMc: string;
  /** 版本清单的筛选条件；null 就是「全部版本」，不筛 */
  wantMc: string | null;
  wantLoader: string | null;
}

async function openRes(id: string): Promise<void> {
  const res = store.res;
  if (!res) return;
  const item = res.items?.find((it) => it.id === id) ?? null;
  const filtered = res.gameVersion !== NONE_FILTER;
  await openResProject(id, {
    kind: res.kind,
    item,
    hintMc: filtered ? res.gameVersion : homePin(),
    // 筛的是「全部版本」就别再拿主页那个版本去砍一刀：用户要看的是它都有哪些版本
    wantMc: filtered ? res.gameVersion : null,
    wantLoader: res.loader === NONE_FILTER ? null : res.loader,
  });
}

/**
 * 取一份版本清单。只问一次：线路慢的时候后端会自己掐断并回一句人话，
 * 这里再闷头重试一遍只会让用户多等一个十秒。
 */
async function fetchVersionsWithRetry(
  id: string,
  gameVersion: string | null,
  loader: string | null,
): Promise<ResVersion[] | null> {
  try {
    return await core.resVersions(id, gameVersion, loader);
  } catch {
    return null;
  }
}

/** 鼠标扫过卡片就先把它的版本清单取回来：真去点的时候基本是现成的 */
const prefetching = new Set<string>();
let prefetchQueued = 0;
function prefetchVersions(id: string): void {
  if (!store.res || prefetching.size >= 2) return;
  const key = versionsCacheKey(id, null, null);
  if (readVersionCache(key)) return;
  prefetching.add(id);
  window.setTimeout(() => {
    void core
      .resVersions(id, null, null)
      .then((list) => {
        if (list.length > 0) writeVersionCache(key, list);
      })
      .catch(() => {
        /* 预热失败无所谓，点开时还会再问一次 */
      })
      .finally(() => prefetching.delete(id));
  }, (prefetchQueued++ % 3) * 90);
}

async function openResProject(id: string, opts: ResOpenOptions): Promise<void> {
  store.resDetail = {
    kind: opts.kind,
    id,
    item: opts.item,
    detail: null,
    detailHtml: "",
    detailMd: "",
    descOpen: false,
    versions: null,
    recommendedId: null,
    selectedVersion: null,
    error: null,
    gameVersion: opts.hintMc || NONE_FILTER,
    loader: opts.wantLoader ?? "",
    openGroups: [],
    descZh: null,
    translating: false,
  };
  paintRes();
  try {
    // 详情和版本列表一起发：版本列表不依赖详情内容，串着等纯属浪费
    // 版本列表按当前筛选来问，否则一个热门模组有三百多份文件，光等就要 20 秒
    const wantMc = opts.wantMc;
    const wantLoader = opts.wantLoader;
    const vKey = versionsCacheKey(id, wantMc, wantLoader);
    const cachedVersions = readVersionCache(vKey);
    const versionsRequest = cachedVersions
      ? Promise.resolve(cachedVersions)
      : fetchVersionsWithRetry(id, wantMc, wantLoader);
    const detail = await core.resProject(id);
    const d = store.resDetail;
    if (!d || d.id !== id) return;
    // 卡片上已经标了「两个平台都有」，详情里别又缩回一个平台
    if (opts.item?.sources?.length) detail.sources = opts.item.sources;
    d.detail = detail;
    d.detailMd = detail.body || detail.description || "";
    d.detailHtml = renderMarkdown(d.detailMd);
    paintRes();
    // 版本列表不按当前游戏版本筛：要在卡片里看出「这个模组支持哪些版本」，
    // 所以整份拉回来分组，推荐项再指向当前版本那一组。
    // 那头偶尔会一直不回（两个平台各自的线路都可能挂），别让卡片永远转下去
    const versions = await Promise.race([
      versionsRequest.catch(() => null),
      new Promise<null>((done) => window.setTimeout(() => done(null), 19000)),
    ]);
    // 只有拿到东西才记下来：空清单要是进了缓存，接下来一分钟里
    // 这个资源都会一口咬定自己「没有文件」，而且关掉重开也一样
    if (versions && versions.length > 0 && !cachedVersions) writeVersionCache(vKey, versions);
    const cur = store.resDetail;
    if (!cur || cur.id !== id) return;
    // 筛出来的版本里一份文件都没有（比如主页选的是刚发布的快照）：别偷偷整份拉回来
    // —— 那要十几秒。先给一句说明加一个「看全部版本」的按钮，用户自己决定要不要等。
    const list = versions;
    cur.versions = list;
    cur.versionHint = list && list.length === 0 ? wantMc : null;
    cur.versionError = list ? null : "版本清单这会儿没拿到，可能线路有点慢。";
    if (!list) {
      paintRes();
      return;
    }
    cur.recommendedId = recommend(cur, list);
    cur.selectedVersion = cur.recommendedId;
    // 一打开先把推荐项所在的那组展开，其余折起来，免得一屏几十行
    const rec = list.find((v) => v.id === cur.recommendedId);
    if (rec) cur.openGroups = [`${rec.source ?? "modrinth"}::${rec.gameVersions[0] ?? "—"}`];
    paintRes();
  } catch (err) {
    const d = store.resDetail;
    if (!d || d.id !== id) return;
    d.error = friendly(err, "这个资源的详情没拿到，过一会儿再试一次。");
    paintRes();
  }
}

/** 资源管理里哪些分类能在资源站上找到对应条目 */
const CONTENT_RES_KIND: Partial<Record<ContentKind, ResKind>> = {
  mods: "mod",
  resourcepacks: "resourcepack",
  shaderpacks: "shader",
};

/** 「Sodium-0.5.8+mc1.20.1.jar」→「sodium」：资源站认名字，不认文件名 */
function resQueryFromFile(name: string): string {
  const stem = name.replace(/\.(jar|zip|litemod)$/i, "");
  const words = stem.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const isVersionish = (w: string): boolean => /^v?\d+(?:\.\d+)*$/.test(w.toLowerCase()) || /^mc\d/i.test(w);
  // 末尾那个 -fabric / -forge 只是文件名后缀，不是标题的一部分；开头的 fabric 往往是真名字
  const tags = new Set(["fabric", "forge", "neoforge", "quilt", "mod", "shaders", "shader", "resourcepack", "mc"]);
  let keep = words.filter((w) => !isVersionish(w));
  while (keep.length > 1 && tags.has(keep[keep.length - 1]!.toLowerCase())) keep = keep.slice(0, -1);
  if (!keep.length) keep = words;
  return keep.join(" ").trim();
}

function plainName(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** 搜索结果里挑最像本地这份文件的一条 */
function pickOnlineMatch(items: SearchItem[], file: string): SearchItem | null {
  if (!items.length) return null;
  // 两个平台都有的项目，搜索排序常常先撞上只在另一个平台收录的那份；
  // 那一份的版本清单要等另一个平台慢慢回，卡片会空转十几秒，所以先挑资源站的条目
  const here = items.filter((it) => it.sources?.includes("modrinth"));
  const pool = here.length ? here : items;
  const want = plainName(resQueryFromFile(file));
  if (!want) return pool[0]!;
  const exact = pool.find((it) => plainName(it.title) === want || plainName(it.slug) === want);
  if (exact) return exact;
  const fuzzy = pool.find((it) => {
    const t = plainName(it.title);
    return t.startsWith(want) || want.startsWith(t);
  });
  if (fuzzy) return fuzzy;
  // 名字都对不上时（常见于移植版、旧版本分家），取前几条里下载量最大的那条：
  // 正主一般比同名移植版热得多，直接拿第一条容易点到冷门老版本
  return pool.slice(0, 5).reduce((best, it) => (it.downloads > best.downloads ? it : best), pool[0]!);
}

/**
 * 版本管理里点一份本地内容，去资源站上找它的资料。
 * 用这个版本的内核版本与加载器找，不看版本名 —— 「26.2生存」这种名字也要认得出来。
 */
async function openContentCard(name: string): Promise<void> {
  const m = store.manage;
  if (!m) return;
  const kind = CONTENT_RES_KIND[m.tab];
  if (!kind) {
    toast("存档在资源站上没有对应的条目，本机直接用就好。");
    return;
  }
  const version = store.versions.find((v) => v.id === m.versionId);
  const mc = baseMc(version?.mc);
  const loader = kind === "mod" ? loaderKey(version?.loader) : "";
  const query = resQueryFromFile(name);
  const local = manageItems(store).find((it) => it.name === name);

  // 先开一张「正在找」的卡片：点下去要有反应，不能等网络回来才动
  const placeholderId = `local:${m.versionId}:${m.tab}:${name}`;
  const placeholder: SearchItem = {
    id: placeholderId,
    slug: "",
    title: query || name,
    description: "",
    iconUrl: local?.icon ?? null,
    downloads: 0,
    categories: [],
    gameVersions: mc ? [mc] : [],
    loaders: loader ? [loader] : [],
    author: "",
  };
  store.resDetail = {
    kind,
    id: placeholderId,
    item: placeholder,
    detail: null,
    detailHtml: "",
    detailMd: "",
    descOpen: false,
    versions: null,
    recommendedId: null,
    selectedVersion: null,
    error: null,
    gameVersion: mc || NONE_FILTER,
    loader,
    openGroups: [],
    descZh: null,
    translating: false,
  };
  paintRes();

  let page: SearchPage | null = null;
  try {
    page = await core.resSearch(kind, query, mc || null, kind === "mod" && loader ? loader : null, 0, "all");
  } catch {
    page = null;
  }
  if (store.resDetail?.id !== placeholderId) return;

  const match = page ? pickOnlineMatch(page.items, name) : null;
  if (!match) {
    store.resDetail = {
      ...store.resDetail,
      versions: [],
      error: "资源站上没有这份内容的资料，也许它不是从资源站下的。",
    };
    paintRes();
    return;
  }
  // 找到了就换成真卡片：详情、图集、版本清单都按它自己来
  await openResProject(match.id, {
    kind,
    item: match,
    hintMc: mc,
    wantMc: mc || null,
    wantLoader: kind === "mod" && loader ? loader : null,
  });
}

/** 某个版本没有文件时，用户点「看看全部版本」才会去拉整份清单（这份可能很多行） */
async function loadAllVersions(): Promise<void> {
  const d = store.resDetail;
  if (!d) return;
  d.versions = null;
  d.versionHint = null;
  d.versionError = null;
  paintRes();
  const wantLoader = d.loader || null;
  const vKey = versionsCacheKey(d.id, null, wantLoader);
  const cached = readVersionCache(vKey);
  try {
    const versions = cached ?? (await core.resVersions(d.id, null, wantLoader));
    if (!cached) writeVersionCache(vKey, versions);
    const cur = store.resDetail;
    if (!cur || cur.id !== d.id) return;
    cur.versions = versions;
    cur.recommendedId = recommend(cur, versions);
    cur.selectedVersion = cur.recommendedId;
    const rec = versions.find((v) => v.id === cur.recommendedId);
    cur.openGroups = rec ? [`${rec.source ?? "modrinth"}::${rec.gameVersions[0] ?? "—"}`] : [];
    paintRes();
  } catch (err) {
    const cur = store.resDetail;
    if (!cur || cur.id !== d.id) return;
    cur.versions = [];
    cur.error = friendly(err, "这份版本清单没拿到，过一会儿再试一次。");
    paintRes();
  }
}

/** 资源里写的加载器（Fabric / NeoForge…）和本地版本里的 key（fabric / neoforge…）对齐 */
function loaderTag(name: string | null | undefined): string {
  const text = (name ?? "").trim().toLowerCase();
  if (!text) return "";
  if (text.startsWith("neo")) return "neoforge";
  if (text.startsWith("forge")) return "forge";
  if (text.startsWith("quilt")) return "quilt";
  if (text.startsWith("fabric")) return "fabric";
  if (text.includes("liteloader")) return "liteloader";
  return text;
}

/** 主页那个版本用的是哪个加载器；筛过加载器时以筛的为准 */
function pinnedLoader(mc: string): string {
  const picked = store.env?.lastVersion;
  const mine = picked ? store.versions.find((v) => v.id === picked) : undefined;
  const all = mine ? [mine, ...store.versions] : store.versions;
  // 同一个游戏版本上有多个加载器时，优先认主页选中的那个
  const hit = all.find((v) => v.loader && (!mc || baseMc(v.mc) === mc));
  return loaderTag(hit?.loader);
}

/**
 * 最上面那条推荐：先对游戏版本，再对加载器，最后看是不是稳定版。
 * 只按游戏版本推的话，一个只支持 Forge 的文件会被推给玩 Fabric 的人。
 */
function recommend(d: ResDetail, versions: ResVersion[]): string | null {
  if (!versions.length) return null;
  const mc = d.gameVersion && d.gameVersion !== NONE_FILTER ? d.gameVersion : "";
  const want = loaderTag(d.loader) || pinnedLoader(mc);
  const score = (v: ResVersion): number => {
    let n = 0;
    if (mc && v.gameVersions.includes(mc)) n += 100;
    else if (!mc) n += 20;
    const kinds = v.loaders.map(loaderTag);
    if (want && kinds.includes(want)) n += 60;
    else if (want && kinds.length > 0) n -= 26;
    else if (!want) n += 8;
    if (!/(alpha|beta|pre|rc|snapshot)/i.test(v.versionNumber)) n += 6;
    if (v.file) n += 2;
    return n;
  };
  return [...versions]
    .sort((a, b) => {
      const gap = score(b) - score(a);
      if (gap !== 0) return gap;
      return (b.datePublished || "").localeCompare(a.datePublished || "");
    })[0].id;
}

function closeRes(): void {
  store.resDetail = null;
  paintRes();
}

/** 简介一键翻译：只换简介那一块，抽屉别的地方不动 */
async function translateDesc(): Promise<void> {
  const d = store.resDetail;
  if (!d || !d.detail || d.translating) return;
  // 已经翻译过就切回原文
  if (d.descZh) {
    d.descZh = null;
    paintRes();
    return;
  }
  d.translating = true;
  paintRes();
  try {
    const detail = d.detail;
    const body = (detail.body || "").trim();
    const intro = (detail.description || "").trim();
    // 正文里已经带了简介就不再重复，免得同一句话被翻两遍
    const md = [body.includes(intro) ? "" : intro, body].filter(Boolean).join("\n\n");
    // 按结构翻：标题、列表、截图各自留着，只把文字换掉，译文才能照原样排版
    const plan = planDesc(md);
    if (!plan.texts.length) {
      toast("这段简介里没有文字可翻，换一篇再试试。", "warn");
    } else {
      const out = await core.translate(plan.texts);
      if (store.resDetail !== d) return;
      d.descZh = joinDesc(plan, out);
      // 免费翻译站偶尔限流，会原样退回几行；明说比让人盯着半中半英猜要好
      const misses = out.filter((line, index) => line === plan.texts[index]).length;
      if (misses > 0) {
        toast(`有 ${misses} 行没翻出来，翻译服务一时忙不过来，过一会儿再点一次。`, "warn");
      }
    }
  } catch {
    toast("翻译这次没成功，过一会儿再试一次。", "warn");
  }
  if (store.resDetail === d) {
    d.translating = false;
    paintRes();
  }
}

function pickResVersion(versionId: string): void {
  const d = store.resDetail;
  if (!d || d.selectedVersion === versionId) return;
  d.selectedVersion = versionId;
  paintRes();
}

/* ---------------- 下载前提醒 ---------------- */

let askAction: (() => Promise<void>) | null = null;

function paintAsk(): void {
  const host = overlayEl();
  let layer = host.querySelector<HTMLElement>("#ask-layer");
  if (!store.ask) {
    layer?.remove();
    return;
  }
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "ask-layer";
    host.appendChild(layer);
  }
  layer.innerHTML = askHtml(store.ask);
}

async function downloadRes(versionId?: string): Promise<void> {
  const d = store.resDetail;
  if (!d || !d.versions) return;
  const target = versionId ?? d.selectedVersion ?? d.recommendedId;
  const v = d.versions.find((x) => x.id === target) ?? null;
  if (!v || !v.file) {
    toast("这个版本没有可下载的文件，换一个版本试试。", "warn");
    return;
  }
  const file = v.file;
  // 默认不问，直接落到这个资源该待的文件夹；想自己挑位置的人在设置里打开「下载时先问我放哪儿」
  const askFirst = store.env?.askDownloadDir === true;
  const dir = askFirst
    ? await core.pickDir(d.kind, homeVersionId())
    : await core.downloadDir(d.kind, homeVersionId());
  if (!dir) return;

  let hint: DirHint | null = null;
  if (askFirst) {
    try {
      hint = await core.checkDir(dir, d.kind);
    } catch {
      hint = null;
    }
  }

  const folder = resFolderHint(d.kind);
  const lines: string[] = [];
  if (hint && !hint.insideGame) {
    lines.push(`这个位置不在游戏目录里，游戏启动时读不到它。放进 ${folder} 才最稳妥。`);
  } else if (hint && !hint.correctFolder) {
    lines.push(`选了 ${folder} 以外的文件夹，游戏通常只读 ${folder}。`);
  }
  if (d.gameVersion && v.gameVersions.length && !v.gameVersions.includes(d.gameVersion)) {
    lines.push(`这个文件是给 ${v.gameVersions.join(" / ")} 的，和你现在看的 ${d.gameVersion} 对不上。`);
  }

  const title = d.detail?.title ?? d.item?.title ?? "这个资源";
  const start = async (): Promise<void> => {
    try {
      await core.resDownload(file.url, dir, file.filename, `${title} ${v.versionNumber}`, file.size);
      toast(`正在下载 ${file.filename}，直接放进 ${folder}`, "ok");
    } catch (err) {
      toast(friendly(err, "下载没有开始，过一会儿再试一次。"), "warn");
    }
  };

  if (!lines.length) {
    await start();
    return;
  }
  askAction = start;
  store.ask = { title: "下载前先看一眼", lines, confirm: "还是下载" };
  paintAsk();
}

function closeAsk(): void {
  store.ask = null;
  askAction = null;
  paintAsk();
}

/* ---------------- 图片查看器 ---------------- */

let disposeViewer: (() => void) | null = null;
/** 查看器当前这组图，翻页时就地重画，不用重新打开 */
let viewerImages: ViewerImage[] = [];

function showViewer(images: ViewerImage[], index: number): void {
  if (!images.length) return;
  viewerImages = images;
  renderViewer(index < 0 ? 0 : index);
}

function renderViewer(index: number): void {
  let layer = overlayEl().querySelector<HTMLElement>("#viewer-layer");
  if (!layer) {
    layer = document.createElement("div");
    layer.id = "viewer-layer";
    overlayEl().appendChild(layer);
  }
  // 已经在屏幕上就原地换一张：重建 DOM 会让图片重新取一次，中间空一下就是「闪」
  if (disposeViewer && layer.querySelector(".viewer") && patchViewer(layer, viewerImages, index)) return;
  layer.innerHTML = viewerHtml(viewerImages, index);
  disposeViewer?.();
  disposeViewer = bindViewer(layer, viewerImages, (next) => {
    if (next < 0) {
      closeShot();
      return;
    }
    // 上一张/下一张/点缩略图：只换这一层的内容。
    // 这里不能拿闭包里的 index 去比对：原地换图时回调不会重新绑定，那个值永远停在第一次打开的位置。
    renderViewer(next);
  });
}

function openShot(index: number): void {
  const shots = store.resDetail?.detail?.gallery ?? [];
  showViewer(
    shots.map((g) => ({ url: g.url, title: g.title ?? undefined })),
    index,
  );
}

/** 简介正文里的截图：点哪张就从哪张开始看 */
function openDescImage(el: HTMLElement): void {
  // 说明正文可能在资源详情浮层里，也可能在插件商店的说明页里，统一按文档找
  const body = document.querySelector<HTMLElement>(".res-desc-body");
  const imgs = body ? [...body.querySelectorAll<HTMLImageElement>("img")] : [];
  if (!imgs.length) return;
  const images: ViewerImage[] = imgs.map((img, i) => ({
    url: img.getAttribute("src") ?? "",
    title: img.getAttribute("alt") || `截图 ${i + 1}`,
  }));
  const at = imgs.indexOf(el as HTMLImageElement);
  showViewer(images, at < 0 ? 0 : at);
}

function closeShot(): void {
  disposeViewer?.();
  disposeViewer = null;
  overlayEl().querySelector("#viewer-layer")?.remove();
}
/* ------------------------------------------------------------------ *
 * 外观 / 背景 / 音乐
 * ------------------------------------------------------------------ */

/** 把当前外观刷到 <html> 与背景层上（换主题、选背景、启动时都走这里） */
function paintBg(): void {
  const a = store.env?.appearance ?? null;
  applyAppearance(a);
  const html = bgLayerHtml(a);
  if (bgEl.dataset.html !== html) {
    bgEl.dataset.html = html;
    bgEl.innerHTML = html;
  }
  watchBgLoading();
}

/**
 * 背景是一张大图或一段视频，从磁盘读出来要时间：在真正可用之前挂着「正在准备背景」，
 * 好了才收起来；读不出来就直说，别让人对着黑屏猜。
 */
function showBgWait(message: string | null): void {
  if (!bgWaitEl) return;
  bgWaitEl.hidden = message === null;
  const hint = bgWaitEl.querySelector<HTMLElement>(".bg-wait-t");
  if (hint && message) hint.textContent = message;
}

function watchBgLoading(): void {
  const media = bgEl.querySelector<HTMLImageElement | HTMLVideoElement>(".bg-media");
  const hint = bgWaitEl?.querySelector<HTMLElement>(".bg-wait-t");
  const show = (busy: boolean, message = "正在准备背景") => {
    if (!bgWaitEl) return;
    bgWaitEl.hidden = !busy;
    if (hint) hint.textContent = message;
  };
  if (!media) {
    show(false);
    bgEl.classList.remove("is-loading");
    return;
  }
  const settle = (ok: boolean) => {
    bgEl.classList.remove("is-loading");
    if (ok) {
      show(false);
      return;
    }
    show(true, "背景没能载入，换一张试试");
    bgEl.classList.add("is-stalled");
  };
  if (media instanceof HTMLImageElement) {
    if (media.complete) {
      settle(media.naturalWidth > 0);
      return;
    }
  } else if (media.readyState >= 2) {
    settle(true);
    return;
  }
  bgEl.classList.add("is-loading");
  bgEl.classList.remove("is-stalled");
  show(true);
  const ok = () => settle(true);
  const bad = () => settle(false);
  media.addEventListener("load", ok, { once: true });
  media.addEventListener("loadeddata", ok, { once: true });
  media.addEventListener("error", bad, { once: true });
  // 磁盘上的大文件有时既不入 error 也不触发 load（路径失效、编码不认），兜个底
  window.setTimeout(() => {
    if (bgEl.classList.contains("is-loading")) settle(false);
  }, 15000);
}

/**
 * 自动播放：先直接试一次，被浏览器拦下就等用户第一次按下再放。
 * 不静默重试——无声重试更容易被判定成自动播放，反而放不出来。
 */
function startMusicWhenAllowed(): void {
  try {
    player.playAt(0);
  } catch {
    /* playAt 失败会走 onError，这里不重复报 */
  }
  if (player.playing) return;
  window.addEventListener("pointerdown", function once() {
    window.removeEventListener("pointerdown", once);
    if (!player.playing) player.playAt(0);
  }, { once: true });
}

function paintMusic(): void {
  if (store.view !== "settings") return;
  patchBlocks(panelEl, { music: musicSection(appearanceState(store)) });
}

// 播放状态一变（自动下一首 / 被系统暂停）就只重画音乐那一块
player.onChange = () => paintMusic();
// 放不出来时别静默：告诉用户是哪一首、该看哪里
player.onError = (message) => toast(message, "warn");

async function setAppearance(patch: Partial<Appearance>): Promise<void> {
  const before = store.env?.appearance ?? null;
  // 先立刻生效，再去落盘：切换主题不该等磁盘
  if (store.env && before) {
    store.env = { ...store.env, appearance: { ...before, ...patch } };
    applyAppearance(store.env.appearance);
  }
  paintBg();
  if (store.view === "settings") {
    patchBlocks(panelEl, { appearance: appearanceSection(appearanceState(store)) });
  }
  try {
    const next = await core.appearance(patch);
    if (store.env) {
      store.env = { ...store.env, appearance: next };
      applyAppearance(next);
    }
    paintBg();
    if (store.view === "settings") patchBlocks(panelEl, { appearance: appearanceSection(appearanceState(store)) });
  } catch (err) {
    if (store.env && before) {
      store.env = { ...store.env, appearance: before };
      applyAppearance(before);
    }
    paintBg();
    toast(friendly(err, "外观没存下来，再试一次。"), "warn");
  }

  // 主题换了：插件可以跟着换配色；样式文件在加载时已经注入，这里只通知
  void dispatchHook("ui.themeChanged", {
    theme: store.env?.appearance?.theme ?? "light",
    accent: store.env?.appearance?.accent ?? "",
  });
}

async function pickBackground(kind: "image" | "video"): Promise<void> {
  // 选文件要开系统窗口，大图大视频还要复制+解码：先给个「正在弄」的说法，
  // 否则点完界面一声不响，看着就像卡住了。
  showBgWait("正在打开选择窗口…");
  try {
    const pick = await core.pickMedia(kind);
    const one = Array.isArray(pick) ? pick[0] : pick;
    if (!one) {
      showBgWait(null);
      return;
    }
    showBgWait("正在准备背景");
    await setAppearance({ bgKind: kind, bgPath: one.path });
  } catch (err) {
    showBgWait(null);
    toast(friendly(err, "没能读到这个文件，换一张试试。"), "warn");
  }
}

async function addMusic(): Promise<void> {
  store.musicBusy = true;
  paintMusic();
  try {
    const pick = await core.pickMedia("music");
    const list = Array.isArray(pick) ? pick : pick ? [pick] : [];
    if (!list.length) return;
    const tracks: Track[] = [
      ...(store.env?.music ?? []),
      ...list.map((p: MediaPick) => ({ path: p.path, name: p.name, durationMs: p.durationMs ?? null })),
    ];
    const saved = await core.music(tracks);
    if (store.env) store.env = { ...store.env, music: saved };
    player.setTracks(saved);
    toast(list.length === 1 ? `加了一首：${list[0].name}` : `加了 ${list.length} 首`);
  } catch (err) {
    toast(friendly(err, "这几首没能加进列表，换几首试试。"), "warn");
  } finally {
    store.musicBusy = false;
    paintMusic();
  }
}

async function removeMusic(index: number): Promise<void> {
  const tracks = store.env?.music ?? [];
  if (index < 0 || index >= tracks.length) return;
  const next = tracks.filter((_, i) => i !== index);
  try {
    const saved = await core.music(next);
    if (store.env) store.env = { ...store.env, music: saved };
    player.setTracks(saved);
  } catch (err) {
    toast(friendly(err, "没删掉，再试一次。"), "warn");
  }
  paintMusic();
}

/* ------------------------------------------------------------------ *
 * 账号
 * ------------------------------------------------------------------ */

async function loadAccounts(): Promise<void> {
  try {
    store.accounts = await core.accounts();
  } catch {
    store.accounts = [];
  }
  if (store.view === "settings") patchBlocks(panelEl, { accounts: accountsSection(store) });
}

/** 账号一变：重新取 env（当前账号跟着变），并顺手刷新主页 */
async function afterAccountChange(env: Env | null, message: string): Promise<void> {
  await loadAccounts();
  const next = env ?? (await core.env());
  store.env = next;
  if (store.view === "settings") patchBlocks(panelEl, { accounts: accountsSection(store) });
  // 不管现在停在哪一页，主页的人物都要立刻按新账号重画：
  // 之前只在设置页里刷，从登录面板换完账号再回主页，人物还贴着上一个人。
  refreshHomeIdentity();
  if (message) toast(message);
}

function accountBusyNote(id: string | null): void {
  store.accountBusy = id;
  if (store.view === "settings") patchBlocks(panelEl, { accounts: accountsSection(store) });
}

/**
 * 让当前账号的皮肤跟服务器对齐。
 * 换账号、传完皮肤、每次打开应用都走这一趟：人物模型贴的是服务器上现在生效的那张，
 * 进游戏也读同一份（正版由官方发、LittleSkin 由 authlib-injector 取）。
 * 返回这次有没有真的对上服务器：调用方可以据此说一句实话，而不是一律报成功。
 */
async function refreshSkin(id: string | null = null, talk = false): Promise<boolean> {
  try {
    const env = await core.accountRefreshSkin(id);
    store.env = env;
    await loadAccounts();
    if (store.view === "settings") patchBlocks(panelEl, { accounts: accountsSection(store) });
    refreshHomeIdentity();
    if (talk) toast("皮肤已经跟服务器对齐了");
    return true;
  } catch (err) {
    // 没对上服务器也要按本地现在这张重画：否则人物会停在上一个账号的皮肤上
    try {
      store.env = await core.env();
      await loadAccounts();
      refreshHomeIdentity();
    } catch {
      // 连本地现状都取不到时保持界面原样，至少不把已画好的模型清空
    }
    if (talk) toast(friendly(err, "这次没取到服务器上的皮肤，先用本地这张"), "warn");
    return false;
  }
}

async function addAccount(): Promise<void> {
  const input = panelEl.querySelector<HTMLInputElement>("#new-account");
  const name = (input?.value ?? "").trim();
  if (!name) {
    toast("先给这个账号起个名字。", "warn");
    input?.focus();
    return;
  }
  accountBusyNote("add");
  try {
    const env = await core.accountAdd(name);
    await afterAccountChange(env, `已经切到 ${name}`);
    const again = panelEl.querySelector<HTMLInputElement>("#new-account");
    if (again) again.value = "";
  } catch (err) {
    toast(friendly(err, "这个账号没加成，换一个名字试试。"), "warn");
  } finally {
    accountBusyNote(null);
  }
}

async function switchAccount(id: string): Promise<void> {
  accountBusyNote(id);
  try {
    const env = await core.accountSwitch(id);
    await afterAccountChange(env, "已经换过来了");
    // 登录面板开着的时候（从面板里直接挑一个记住的账号）也要跟着变
    if (store.login) paintLogin();
  } catch (err) {
    toast(friendly(err, "没切成，再点一次试试。"), "warn");
  } finally {
    accountBusyNote(null);
  }
}

async function pickProfile(id: string, uuid: string): Promise<void> {
  accountBusyNote(id);
  try {
    const env = await core.accountPick(id, uuid);
    await afterAccountChange(env, "角色换好了");
    if (store.login) paintLogin();
  } catch (err) {
    toast(friendly(err, "没换成，再点一次试试。"), "warn");
  } finally {
    accountBusyNote(null);
  }
}

/**
 * 多角色号第一次点开账号卡时去服务器查角色与皮肤，查过就写回账号里，
 * 下次打开不用再等。只有一条角色（普通号）时什么都不做。
 */
async function ensureProfiles(): Promise<void> {
  const current = store.env?.account;
  if (!current || current.kind === "offline") return;
  if (profileFetched.has(current.id)) return;
  profileFetched.add(current.id);
  try {
    const list = await core.accountProfiles(current.id);
    const row = (store.accounts ?? []).find((a) => a.id === current.id);
    if (row) row.profiles = list;
    if (store.view === "settings" && store.setTab === "account") {
      patchBlocks(panelEl, { accounts: accountsSection(store) });
    }
  } catch {
    // 查角色只是锦上添花：失败就保持单角色显示，不打扰人
    profileFetched.delete(current.id);
  }
}

const profileFetched = new Set<string>();

async function renameAccount(id: string): Promise<void> {
  const current = (store.accounts ?? []).find((a) => a.id === id);
  if (!current) return;
  if (current.kind === "microsoft") {
    // 正版名的所有权在微软那边，改这里没用，先把话说清楚
    toast("正版账号的名字由微软那边定，这里改不了。要换名字得先去微软改。", "warn");
    return;
  }
  const typed = await askText({
    title: "换个名字",
    label: "新的名字",
    value: current?.name ?? "",
    hint: "只改这台电脑上显示的名字，不影响别处。",
    ok: "改好",
  });
  const name = typed?.trim();
  if (!name) return;
  accountBusyNote(id);
  try {
    const env = await core.accountRename(id, name);
    await afterAccountChange(env, `现在叫 ${name}`);
  } catch (err) {
    toast(friendly(err, "这个名字没改成，换一个试试。"), "warn");
  } finally {
    accountBusyNote(null);
  }
}

async function removeAccount(id: string): Promise<void> {
  const current = (store.accounts ?? []).find((a) => a.id === id);
  if (!current) return;
  const removeOk = await askOk({
    title: `把「${current.name}」删掉？`,
    message: "只是从账号列表里拿掉，游戏本身不会被动。",
    ok: "删掉",
    danger: true,
  });
  if (!removeOk) return;
  accountBusyNote(id);
  try {
    const env = await core.accountRemove(id);
    await afterAccountChange(env, "已经删掉了");
  } catch (err) {
    toast(friendly(err, "没删掉，再试一次。"), "warn");
  } finally {
    accountBusyNote(null);
  }
}

async function changeSkin(id: string): Promise<void> {
  const target = (store.accounts ?? []).find((a) => a.id === id);
  if (target?.kind === "microsoft") {
    // 正版账号：「换皮肤」就是换掉微软账号上那张，所以先问一句，选完立刻上传
    store.ask = {
      title: "换掉微软账号上的皮肤？",
      lines: [
        "你挑的这张会先存到本地，然后直接传到微软——多人游戏里别人看到的就是它。",
        "想反悔的话，重新挑一张就行。",
      ],
      confirm: "挑一张并上传",
    };
    askAction = () => pushNewSkin(id);
    paintAsk();
    return;
  }
  accountBusyNote(id);
  try {
    const env = await core.accountSkin(id);
    await afterAccountChange(env, "皮肤已经换好了");
  } catch (err) {
    toast(friendly(err, "这张图没能用上，换一张 64×64 的 PNG 试试。"), "warn");
  } finally {
    accountBusyNote(null);
  }
}

/** 正版：挑一张 → 存本地 → 上传到微软，一步到位 */
async function pushNewSkin(id: string): Promise<void> {
  accountBusyNote(id);
  try {
    const env = await core.accountSkin(id);
    await afterAccountChange(env, "皮肤已经存下来了，正在传到微软…");
    await core.accountUploadSkin(id);
    toast("微软账号上的皮肤已经换成这张了");
  } catch (err) {
    toast(friendly(err, "皮肤没换成，过一会儿再试一次。"), "warn");
  } finally {
    accountBusyNote(null);
  }
}

async function uploadSkin(id: string): Promise<void> {
  // 这一步会改掉微软账号上真正生效的皮肤，先说清楚再做
  store.ask = {
    title: "把这张皮肤传到微软？",
    lines: ["传上去之后，你微软账号上的皮肤会被换成这张，多人游戏里别人看到的也是它。"],
    confirm: "传上去",
  };
  askAction = () => pushSkin(id);
  paintAsk();
}

async function pushSkin(id: string): Promise<void> {
  accountBusyNote(id);
  toast("正在把皮肤传到微软…");
  try {
    await core.accountUploadSkin(id);
    // 传完立刻按服务器给的结果重贴一次：微软存下来的可能被压过 / 换了模型
    const synced = await refreshSkin(id);
    toast(
      synced
        ? "皮肤已经传上去了，游戏里也会跟着变"
        : "皮肤传上去了，服务器那边还没刷新，过一会儿再看一眼",
    );
  } catch (err) {
    toast(friendly(err, "皮肤没传上去，过一会儿再试一次。"), "warn");
  } finally {
    accountBusyNote(null);
  }
}
/* ------------------------------------------------------------------ *
 * 事件
 * ------------------------------------------------------------------ */

root.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;

  const winBtn = target.closest<HTMLElement>("[data-win]");
  if (winBtn) {
    void handleWindowAction(winBtn.dataset.win as "min" | "max" | "close");
    return;
  }

  const actEl = target.closest<HTMLElement>("[data-act]");
  if (!actEl) return;
  const act = actEl.dataset.act;
  const id = actEl.dataset.id;

  switch (act) {
    case "theme":
      void setAppearance({ theme: (actEl.dataset.themeId === "dark" ? "dark" : "light") });
      break;
    case "accent":
      void setAppearance({ accent: actEl.dataset.color ?? "" });
      break;
    case "bg-kind": {
      const kind = (actEl.dataset.bg ?? "none") as Appearance["bgKind"];
      if (kind === "none") void setAppearance({ bgKind: "none", bgPath: "" });
      else void pickBackground(kind);
      break;
    }
    case "bg-pick":
      void pickBackground(store.env?.appearance?.bgKind === "video" ? "video" : "image");
      break;
    case "bg-clear":
      void setAppearance({ bgKind: "none", bgPath: "" });
      break;
    case "music-add":
      void addMusic();
      break;
    case "music-toggle":
      player.toggle();
      paintMusic();
      paintFoot();
      break;
    case "music-next":
      player.next();
      paintMusic();
      break;
    case "music-prev":
      player.prev();
      paintMusic();
      break;
    case "music-play":
      if (id === undefined && actEl.dataset.index !== undefined) {
        const at = Number(actEl.dataset.index);
        if (player.currentIndex === at && player.playing) {
          player.toggle();
        } else {
          player.playAt(at);
        }
        paintMusic();
      }
      break;
    case "music-remove": {
      const at = Number(actEl.dataset.index);
      void removeMusic(at);
      break;
    }
    case "account-add":
      void addAccount();
      break;
    case "account-profile": {
      const accId = actEl.dataset.id ?? "";
      const profileId = actEl.dataset.uuid ?? "";
      if (accId && profileId) void pickProfile(accId, profileId);
      break;
    }
    case "account-switch":
      if (id) void switchAccount(id);
      break;
    case "account-skin":
      if (id) void changeSkin(id);
      break;
    case "account-upload-skin":
      if (id) void uploadSkin(id);
      break;
    case "account-rename":
      if (id) void renameAccount(id);
      break;
    case "account-remove":
      if (id) void removeAccount(id);
      break;
    case "nav":
      void goto(actEl.dataset.view as View);
      break;
    case "history-more":
      if (store.view === "progress") void loadHistory(true);
      break;
    case "history-clear":
      void clearHistory();
      break;
    case "dock-row":
      // 进度条上的任务点一下就回到「进度」里对应的那一条
      if (actEl.dataset.taskId) void jumpToHistory(actEl.dataset.taskId);
      break;
    case "filter":
      if (store.filter === actEl.dataset.filter) break;
      store.filter = actEl.dataset.filter as Store["filter"];
      paintChips();
      repaintList();
      break;
    case "kind":
      if (store.kind === actEl.dataset.kind) break;
      store.kind = actEl.dataset.kind as Store["kind"];
      paintChips();
      repaintList();
      break;
    case "open-sheet":
      if (id) void openSheet(id);
      break;
    case "close-sheet":
      closeSheet();
      break;
    case "pick-loader":
      if (actEl.dataset.loader) pickLoader(actEl.dataset.loader);
      break;
    case "retry-loaders":
      void retryLoaders();
      break;
    case "confirm-install":
      void confirmInstall();
      break;
    case "launch":
      if (id) void launchGame(id);
      break;
    case "kill":
      void killGame();
      break;
    case "repair":
      if (id) void repairVersion(id);
      break;
    case "remove":
      if (id) void removeVersion(id);
      break;
    case "reveal":
      void reveal(id);
      break;
    case "cancel":
      if (actEl.dataset.task) void cancelTask(actEl.dataset.task);
      break;
    case "toggle-log":
      void toggleLog();
      break;
    case "open-log":
      void openLog();
      break;
    case "close-log":
      closeLog();
      break;
    case "translate-log":
      void translateLog();
      break;
    case "import-gamedir":
      void pickAndImport();
      break;
    case "switch-gamedir":
      if (actEl.dataset.path) void switchGameDir(actEl.dataset.path);
      break;
    case "remove-gamedir":
      if (actEl.dataset.path) void removeGameDir(actEl.dataset.path);
      break;
    case "set-isolation":
      void setIsolation(actEl.dataset.id || null, !actEl.classList.contains("is-on"));
      break;
    case "set-tab":
      switchSetTab(actEl.dataset.tab as SetTab);
      break;
    case "plugin-docs":
      sessionStorage.removeItem("lumen.mockRestart");
      if (store.view === "plugins") switchPluginsTab("docs");
      else void goto("plugins").then(() => switchPluginsTab("docs"));
      break;
    case "plugin-log-open":
      sessionStorage.removeItem("lumen.mockRestart");
      if (store.view === "plugins") switchPluginsTab("log");
      else void goto("plugins").then(() => switchPluginsTab("log"));
      break;
    case "plugin-docs-tab": {
      const tab = actEl.dataset.tab === "ext" ? "ext" : "spec";
      switchDocsTab(tab);
      break;
    }
    case "plugin-docs-tab-unused": {
      const tab = actEl.dataset.tab === "ext" ? "ext" : "spec";
      if (store.docsTab !== tab) {
        store.docsTab = tab;
        paintPanel();
      }
      break;
    }
    case "docs-example":
      void runDocTask("example");
      break;
    case "docs-example-install":
      void runDocTask("install");
      break;
    case "docs-export":
      void runDocTask("export");
      break;
    case "plugin-scaffold": {
      const field = root.querySelector<HTMLInputElement>("#new-plugin-id");
      const wanted = (field?.value ?? "").trim();
      if (!/^[a-z0-9]+(\.[a-z0-9-]+)*$/.test(wanted)) {
        toast("插件 id 只能用小写字母、数字和点，例如 acme.hello", "warn");
        break;
      }
      void scaffoldPlugin(wanted);
      break;
    }
    case "download-ask":
      void toggleDownloadAsk();
      break;
    case "memory-auto": {
      const on = !store.env?.memoryAuto;
      // 先让界面跟手，再写盘；写失败时 savePerf 会用后端返回的 env 覆盖回来
      if (store.env) store.env = { ...store.env, memoryAuto: on };
      patchBlocks(panelEl, { general: settingsGeneral(store) });
      void savePerf({ memoryAuto: on });
      break;
    }
    case "music-autoplay":
      void saveMusicAutoplay(store.env?.musicAutoplay !== true);
      break;
    case "update-check":
      void checkUpdate(true);
      break;
    case "update-go":
      void runUpdate();
      break;
    case "update-channel":
      void chooseUpdateChannel(actEl.dataset.channel === "preview" ? "preview" : "stable");
      break;
    case "update-auto":
      void toggleUpdateAuto();
      break;
    case "welcome-close":
      void closeWelcome();
      break;
    case "welcome-open":
      reopenWelcome();
      break;
    case "plugin-tab":
      switchPluginsTab(
        actEl.dataset.tab === "manage"
          ? "manage"
          : actEl.dataset.tab === "log"
            ? "log"
            : actEl.dataset.tab === "docs"
              ? "docs"
              : "market",
      );
      break;
    case "plugin-market-refresh":
      void loadPluginMarket(true);
      break;
    case "plugin-install":
      if (actEl.dataset.repo) void installMarketPlugin(actEl.dataset.repo);
      break;
    case "plugin-doc":
      if (actEl.dataset.repo) void openPluginDoc(actEl.dataset.repo);
      break;
    case "plugin-doc-back":
      store.pluginDoc = null;
      store.pluginDocBusy = "";
      repaintPlugins();
      break;
    case "plugin-doc-refresh":
      if (actEl.dataset.repo) void openPluginDoc(actEl.dataset.repo);
      break;
    case "plugin-log-refresh":
      void refreshPluginLog();
      break;
    case "plugin-scan":
      void scanPlugins();
      break;
    case "plugin-restart":
      void restartLauncher();
      break;
    case "plugin-enable":
      if (actEl.dataset.id) void setPluginEnabled(actEl.dataset.id, true);
      break;
    case "plugin-disable":
      if (actEl.dataset.id) void setPluginEnabled(actEl.dataset.id, false);
      break;
    case "plugin-remove":
      if (actEl.dataset.id) void removePluginFolder(actEl.dataset.id);
      break;
    case "plugin-open-folder":
      if (actEl.dataset.id) void core.pluginOpenFolder(actEl.dataset.id);
      break;
    case "plugin-log-clear":
      void clearPluginLog();
      break;
    case "plugin-enable-all":
      void enableAllPlugins();
      break;
    case "pack-install":
      if (actEl.dataset.version) void installPack(actEl.dataset.project ?? store.resDetail?.id ?? "", actEl.dataset.version);
      break;
    case "import-pack":
      void importPack();
      break;
    case "dismiss-crash":
      void dismissCrash();
      break;
    case "open-report":
      void reveal();
      break;
    case "rename":
      beginRename();
      break;
    case "java-auto":
      void setJavaMode("auto");
      break;
    case "pick-java-item":
      if (actEl.dataset.path) void setJavaMode("path", actEl.dataset.path);
      break;
    case "pick-java":
      void pickJava();
      break;
    case "rescan-java":
      void rescanJava();
      break;
    case "ensure-java":
      void ensureJava(21);
      break;
    case "reload-remote":
      void loadRemote(true);
      break;
    case "dd-toggle": {
      const dd = actEl.closest(".dd");
      const willOpen = !dd?.classList.contains("is-open");
      closeDropdowns();
      if (dd && willOpen) {
        dd.classList.add("is-open");
        dd.querySelector<HTMLElement>(".dd-btn")?.setAttribute("aria-expanded", "true");
        dd.querySelector<HTMLElement>(".dd-pop")?.scrollIntoView?.({ block: "nearest" });
      }
      break;
    }
    case "dd-pick": {
      const dd = actEl.closest(".dd");
      const src = dd?.querySelector<HTMLSelectElement>("select.dd-src");
      const value = actEl.dataset.value ?? "";
      if (!dd || !src) break;
      if (src.value !== value) {
        src.value = value;
        src.dispatchEvent(new Event("change", { bubbles: true }));
      }
      syncDropdowns(dd.parentElement ?? panelEl);
      closeDropdowns();
      break;
    }
    case "dl-tab":
      void switchDlTab((actEl.dataset.tab ?? "game") as ResKind | "game");
      break;
    case "res-reload":
      if (store.res) forgetRes(store.res.kind);
      void fetchRes(false, true);
      break;
    case "res-tag":
      if (store.res) {
        const tag = actEl.dataset.tag ?? "all";
        // 再点一次同一个标签就回到全部
        store.res.category = store.res.category === tag ? "all" : tag;
        store.res.fallback = false;
        void fetchRes();
      }
      break;
    case "res-more":
      void fetchRes(true);
      break;
    case "toggle-vgroup": {
      const group = actEl.dataset.group ?? "";
      const d = store.resDetail;
      if (d && group) {
        const open = !d.openGroups.includes(group);
        d.openGroups = open
          ? [...d.openGroups, group]
          : d.openGroups.filter((g) => g !== group);
        // 只翻这一组的 class，别的组和行都不动
        const wrap = actEl.closest(".vgroup-wrap");
        if (wrap) wrap.classList.toggle("is-open", open);
        actEl.classList.toggle("is-open", open);
        // 第一次展开时补上行内容（收起的组里是空的，免得一次铺一千行）
        if (open) {
          const body = wrap?.querySelector<HTMLElement>(".vgroup-body");
          if (body && body.childElementCount === 0) body.innerHTML = groupRowsHtml(d, group);
        }
      }
      break;
    }
    case "open-res":
      if (id) void openRes(id);
      break;
    case "open-dep":
      // 前置模组也是一张卡：点了就换到那个模组，路径不积攒
      if (id && id !== store.resDetail?.id) void openRes(id);
      break;
    case "translate-desc":
      void translateDesc();
      break;
    case "desc-open":
    case "desc-close":
      if (store.resDetail) {
        store.resDetail.descOpen = actEl.dataset.act === "desc-open";
        paintRes();
      }
      break;
    case "load-all-versions":
      void loadAllVersions();
      break;
    case "close-res":
      closeRes();
      break;
    case "pick-res-version":
      if (actEl.dataset.version) pickResVersion(actEl.dataset.version);
      break;
    case "download-res":
      void downloadRes(actEl.dataset.version ?? undefined);
      break;
    case "open-shot":
      openShot(Number(actEl.dataset.index ?? "0"));
      break;
    case "open-md-image":
      openDescImage(actEl);
      break;
    case "ask-cancel":
      closeAsk();
      break;
    case "ask-ok":
      if (askAction) {
        const run = askAction;
        closeAsk();
        void run();
      }
      break;
    case "goto-settings":
      void goto("settings");
      break;
    case "open-login":
      // 顶栏那颗「登录」不再弹浮层，直接把人送到账号设置里 —— 那里有离线/LittleSkin/正版三个入口
      void gotoToAccounts();
      break;
    case "account-login":
      openLogin((actEl.dataset.mode as LoginMode) ?? "offline");
      break;
    case "close-login":
      closeLogin();
      break;
    case "login-mode":
      if (store.login && actEl.dataset.mode) {
        const next = actEl.dataset.mode as LoginMode;
        if (next !== store.login.mode) {
          // 输入框里没提交的内容先留在自己那套体系上，切回来还在
          sessionDraftLoginFields(store.login.mode);
          store.login.mode = next;
          paintLogin();
          focusLoginField();
        }
      }
      break;
    case "login-offline":
      void loginOffline();
      break;
    case "login-littleskin":
      void loginLittleSkin();
      break;
    case "login-ms-start":
      void loginMsStart();
      break;
    case "open-login-page":
      {
        const dev = store.login?.device;
        const link = dev?.verificationUrlComplete || dev?.url || "";
        if (link) {
          void core.openWeb(link).catch(() => toast("没能打开浏览器，链接可以复制出来手动打开。", "warn"));
        }
      }
      break;
    case "copy-code":
      void copyCode();
      break;
    case "logout":
      void logoutAccount();
      break;
    case "home-launch":
      void homeLaunch();
      break;
    case "rename-version":
      if (id) beginRenameVersion(id);
      break;
    case "clone-version":
      if (id) void cloneVersionNow(id);
      break;
    case "select-version":
      if (id) toggleVersionSelection(id);
      break;
    case "select-all":
      selectAllVersions();
      break;
    case "clear-selection":
      clearVersionSelection();
      break;
    case "bulk-remove":
      void bulkRemoveVersions();
      break;
    case "open-manage":
      if (id) void openManage(id);
      break;
    case "close-manage":
      closeManage();
      break;
    case "manage-tab":
      if (actEl.dataset.kind) switchContentTab(actEl.dataset.kind as ContentKind);
      break;
    case "toggle-content":
      if (actEl.dataset.name) toggleContent(actEl.dataset.name);
      break;
    case "open-content-card":
      if (actEl.dataset.name) void openContentCard(actEl.dataset.name);
      break;
    case "select-all-content":
      selectAllContent();
      break;
    case "clear-content-selection":
      clearContentSelection();
      break;
    case "remove-content":
      void removeSelectedContent();
      break;
    case "pick-content":
      void pickContent();
      break;
    case "reveal-content":
      void revealContent();
      break;
    default:
      break;
  }
});

root.addEventListener("change", (e) => {
  const el = e.target as HTMLSelectElement;
  if (el.dataset.act === "memory-mb") {
    void savePerf({ memoryMb: Number(el.value) });
    return;
  }
  if (el.dataset.act === "download-threads") {
    void savePerf({ threads: Number(el.value) });
    return;
  }
  // 取色器松手、压暗滑块松手：这时候才写进设置
  if ((el as unknown as HTMLInputElement).dataset?.act === "accent-custom") {
    void setAppearance({ accent: el.value });
    return;
  }
  if ((el as unknown as HTMLInputElement).dataset?.act === "bg-dim") {
    void setAppearance({ bgDim: Number(el.value) });
    return;
  }
  if (el.dataset.act === "home-version") {
    void setHomeVersion(el.value);
    return;
  }
  if (el.dataset.act === "res-game" && store.res) {
    // 下拉里的空值就是「全部版本」：统一存成 NONE_FILTER，
    // 否则后面判断「筛过版本没有」会把它当成一个真的版本号
    store.res.gameVersion = el.value || NONE_FILTER;
    store.res.fallback = false;
    void fetchRes();
    return;
  }
  if (el.dataset.act === "res-loader" && store.res) {
    store.res.loader = el.value;
    store.res.fallback = false;
    void fetchRes();
    return;
  }
  const sheet = store.sheet;
  if (!sheet || !el.dataset.act) return;
  if (el.dataset.act === "loader-version") {
    sheet.loaderVersion = el.value;
    if (sheet.loader === "fabric") void loadApi(sheet.id);
  }
  if (el.dataset.act === "api-version") {
    sheet.api = el.value;
  }
});

root.addEventListener("input", (e) => {
  const input = e.target as HTMLInputElement;
  if (input.id === "q") {
    store.query = input.value;
    repaintList();
    return;
  }
  if (input.id === "plug-q") {
    // 商店的搜索只在已经取回来的清单里过滤，不打网络，打字不会卡
    store.pluginQuery = input.value;
    repaintPlugins();
    return;
  }
  if (input.id === "rq" && store.res) {
    store.res.query = input.value;
    store.res.fallback = false;
    scheduleRes();
    return;
  }
  if (input.id === "sheet-name" && store.sheet) {
    store.sheet.name = input.value;
    return;
  }
  if (input.dataset.act === "accent-custom") {
    // 取色器是连续拖动的：只实时刷颜色，松手（change）才落盘
    document.documentElement.style.setProperty("--accent", input.value);
    return;
  }
  if (input.dataset.act === "bg-dim") {
    document.documentElement.style.setProperty("--bg-dim", String(Number(input.value) / 100));
    return;
  }
  if (input.dataset.act === "music-volume") {
    player.setVolume(Number(input.value) / 100);
    return;
  }
});

root.addEventListener("dblclick", (e) => {
  const target = e.target as HTMLElement;
  if (target.closest("[data-tauri-drag-region]")) void handleWindowAction("max");
});

// 扫过卡片就顺手把它的文件清单取回来，点开时就不用干等那一路慢线路
root.addEventListener("pointerover", (e) => {
  const card = (e.target as HTMLElement).closest<HTMLElement>('.rcard[data-act="open-res"]');
  const id = card?.dataset.id;
  if (id) prefetchVersions(id);
});

// 下拉浮层：点别处、按 Esc 都收起
document.addEventListener("pointerdown", (e) => {
  const t = e.target as HTMLElement | null;
  if (!t?.closest?.(".dd")) closeDropdowns();
});
// 面板里随时会有异步内容补进来（骨架 → 真卡片），每一帧都重新对齐一次就够了
let uiSyncQueued = false;
new MutationObserver(() => {
  if (uiSyncQueued) return;
  uiSyncQueued = true;
  requestAnimationFrame(() => {
    uiSyncQueued = false;
    syncDropdowns(panelEl);
    syncTabInk(panelEl);
  });
}).observe(panelEl, { childList: true, subtree: true });

window.addEventListener("resize", () => syncTabInk(panelEl));

document.addEventListener("keydown", (e) => {
  const active = document.activeElement as HTMLElement | null;
  const typing = !!active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT");
  if (e.key === "/" && !typing) {
    const q = panelEl.querySelector<HTMLInputElement>("#q");
    if (q) {
      e.preventDefault();
      q.focus();
    }
  }
  if (e.key === "Escape") {
    // 一层一层往下关：大图 → 提醒 → 资源详情 → 版本详情
    if (overlayEl().querySelector("#viewer-layer")) {
      closeShot();
      return;
    }
    if (store.ask) {
      closeAsk();
      return;
    }
    if (store.resDetail) {
      closeRes();
      return;
    }
    if (store.sheet) {
      closeSheet();
      return;
    }
    if (active?.id === "q") {
      (active as HTMLInputElement).value = "";
      store.query = "";
      repaintList();
    }
  }
});


/* ------------------------------------------------------------------ *
 * 版本内容管理
 * ------------------------------------------------------------------ */

/* ---------------- 游戏文件夹 / 版本隔离 ---------------- */

/** 正在用的那个版本（版本 id），下载资源时用它当默认落点 */
function homeVersionId(): string | null {
  return store.env?.lastVersion ?? store.versions[0]?.id ?? null;
}

function paintImport(): void {
  const host = document.getElementById("imp-layer");
  if (host) host.innerHTML = importOverlayHtml(store);
}

function onGameDirProgress(ev: GameDirProgress): void {
  store.importing = ev;
  paintImport();
}

/** 换完文件夹，版本、内容、资源、环境全部重读一遍 */
async function afterGameDir(env: Env, note: string): Promise<void> {
  store.env = env;
  store.res = null;
  store.resDetail = null;
  store.manage = null;
  store.selection.clear();
  resCache.clear();
  verCache.clear();
  await loadVersions();
  paintPanel();
  toast(note, "ok");
}

async function pickAndImport(): Promise<void> {
  if (store.importing) return;
  let path: string | null = null;
  try {
    path = await core.pickGameDir();
  } catch (err) {
    toast(friendly(err, "没能打开文件夹选择器。"), "warn");
    return;
  }
  if (!path) return;
  if (store.env?.gameDirs.some((d) => d.path.toLowerCase() === path!.toLowerCase())) {
    toast("这个文件夹已经在列表里了，直接切过去就行。", "warn");
    return;
  }
  store.importing = { phase: "reading", label: "正在看看这个文件夹里有什么", done: 1, total: 5 };
  paintImport();
  try {
    const env = await core.importGameDir(path);
    await afterGameDir(env, `已经切到 ${env.gameDir}`);
  } catch (err) {
    toast(friendly(err, "这个文件夹没能导入，挑一个真的 .minecraft 再试一次。"), "warn");
  } finally {
    window.setTimeout(() => {
      store.importing = null;
      paintImport();
    }, 420);
  }
}

async function switchGameDir(path: string): Promise<void> {
  if (store.importing) return;
  // 换文件夹要重新读版本与内容，中间有几十上百毫秒的空档。
  // 与其让界面僵住，不如把同一张遮罩摆出来，说清楚现在在做什么。
  store.importing = { phase: "reading", label: "正在切过去，先看看这个文件夹", done: 0, total: 3 };
  paintImport();
  try {
    const env = await core.switchGameDir(path);
    store.importing = { phase: "versions", label: "正在数这个文件夹里有多少个版本", done: 1, total: 3 };
    paintImport();
    await afterGameDir(env, `已经切到 ${env.gameDir}`);
    store.importing = { phase: "isolation", label: "正在认每个版本是不是隔离的", done: 2, total: 3 };
    paintImport();
    await new Promise((resolve) => window.setTimeout(resolve, 260));
  } catch (err) {
    toast(friendly(err, "这个文件夹没法切过去。"), "warn");
  } finally {
    window.setTimeout(() => {
      store.importing = null;
      paintImport();
    }, 320);
  }
}

async function removeGameDir(path: string): Promise<void> {
  try {
    const env = await core.removeGameDir(path);
    store.env = env;
    if (store.view === "settings") {
      patchBlocks(panelEl, { gamedirs: gameDirsSection(store), isolation: isolationSection(store) });
    }
    toast("已从列表里移出，文件还在原地。", "ok");
  } catch (err) {
    toast(friendly(err, "没能移除这个文件夹。"), "warn");
  }
}

/** 切设置分区：只换分区里的内容那一块，标签条原地改类名 */
function switchSetTab(tab: SetTab): void {
  if (store.setTab === tab) return;
  store.setTab = tab;
  panelEl.querySelectorAll<HTMLElement>(".set-tab").forEach((el) => {
    const on = el.dataset.tab === tab;
    el.classList.toggle("is-on", on);
    el.setAttribute("aria-selected", String(on));
  });
  patchBlocks(panelEl, { setbody: settingsBody(store) });
  const body = panelEl.querySelector<HTMLElement>(".set-body");
  if (body) {
    body.classList.remove("is-slide-l", "is-slide-r");
    void body.offsetWidth;
    body.classList.add("is-slide-l");
  }
  syncTabInk(panelEl);
  syncDropdowns(panelEl);
  void mountCurrentPluginSection();
  if (tab === "account") void ensureProfiles();
}

async function setIsolation(id: string | null, isolated: boolean): Promise<void> {
  if (store.isolationBusy !== null) return;
  store.isolationBusy = id ?? "";
  patchBlocks(panelEl, { isolation: isolationSection(store) });
  try {
    store.env = await core.setIsolation(id, isolated);
  } catch (err) {
    toast(friendly(err, "这次没改成功，再试一次。"), "warn");
  } finally {
    store.isolationBusy = null;
    if (store.view === "settings") patchBlocks(panelEl, { isolation: isolationSection(store) });
  }
}

async function openManage(versionId: string): Promise<void> {
  store.selection.clear();
  store.manage = { versionId, tab: "mods", contents: null, selected: new Set(), error: null, busy: false };
  store.view = "manage";
  paint({ animate: true, top: true });
  await loadContents();
}

async function loadContents(): Promise<void> {
  const m = store.manage;
  if (!m) return;
  m.error = null;
  try {
    const c = await core.contents(m.versionId);
    if (store.manage !== m) return;
    m.contents = c;
  } catch (err) {
    if (store.manage !== m) return;
    m.error = friendly(err, "这个目录打不开，可能正被别的程序占着。");
  }
  const blocks = manageBlocks(store);
  patchBlocks(panelEl, { mhead: blocks.head, mtabs: blocks.tabs, mbulk: blocks.bulk, mlist: blocks.list });
}

function closeManage(): void {
  store.manage = null;
  void goto("versions");
}

function switchContentTab(kind: ContentKind): void {
  const m = store.manage;
  if (!m || m.tab === kind) return;
  m.tab = kind;
  m.selected.clear();
  const blocks = manageBlocks(store);
  patchBlocks(panelEl, { mhead: blocks.head, mtabs: blocks.tabs, mbulk: blocks.bulk, mlist: blocks.list });
}

function toggleContent(name: string): void {
  const m = store.manage;
  if (!m) return;
  if (m.selected.has(name)) m.selected.delete(name);
  else m.selected.add(name);
  syncContentSelection();
}

function selectAllContent(): void {
  const m = store.manage;
  if (!m || !m.contents) return;
  const items = m.contents[m.tab];
  if (m.selected.size === items.length) m.selected.clear();
  else for (const it of items) m.selected.add(it.name);
  syncContentSelection();
}

function clearContentSelection(): void {
  const m = store.manage;
  if (!m) return;
  m.selected.clear();
  syncContentSelection();
}

async function removeSelectedContent(): Promise<void> {
  const m = store.manage;
  if (!m || !m.selected.size) return;
  const kind = m.tab;
  const names = [...m.selected];
  try {
    const n = await core.removeContents(kind, names, m.versionId);
    m.selected.clear();
    await loadContents();
    toast(n ? `删掉 ${n} 项` : "这几项没有删掉，它们可能已经不在了", n ? "ok" : "warn");
  } catch (err) {
    toast(friendly(err, "删不掉，可能正被游戏占着。"), "warn");
  }
}

async function pickContent(): Promise<void> {
  const m = store.manage;
  if (!m) return;
  try {
    const n = await core.addContents(m.tab, m.versionId);
    if (!n) return;
    await loadContents();
    toast(`已添加 ${n} 个文件`, "ok");
  } catch (err) {
    toast(friendly(err, "没能加进来，再试一次。"), "warn");
  }
}

async function revealContent(): Promise<void> {
  const m = store.manage;
  if (!m) return;
  try {
    await core.revealContents(m.tab, m.versionId);
  } catch (err) {
    toast(friendly(err, "这个目录打不开。"), "warn");
  }
}

/* ------------------------------------------------------------------ *
 * 版本多选
 * ------------------------------------------------------------------ */

function toggleVersionSelection(id: string): void {
  if (store.selection.has(id)) store.selection.delete(id);
  else store.selection.add(id);
  syncVersionSelection();
}

function selectAllVersions(): void {
  const list = visibleVersions(store);
  if (store.selection.size >= list.length) store.selection.clear();
  else for (const v of list) store.selection.add(v.id);
  syncVersionSelection();
}

function clearVersionSelection(): void {
  store.selection.clear();
  syncVersionSelection();
}

async function bulkRemoveVersions(): Promise<void> {
  const ids = [...store.selection];
  if (!ids.length) return;
  const results = await Promise.allSettled(ids.map((id) => core.remove(id)));
  const failed = results.filter((r) => r.status === "rejected").length;
  store.selection.clear();
  await loadVersions();
  paintPanel({ force: true });
  toast(failed ? `移出 ${ids.length - failed} 个，${failed} 个没删掉` : `已移出 ${ids.length} 个版本`, failed ? "warn" : "ok");
}

async function handleWindowAction(action: "min" | "max" | "close"): Promise<void> {
  if (!IS_TAURI) {
    toast("预览模式下窗口控制不可用", "warn");
    return;
  }
  try {
    const state = (await windowAction(action)) as { maximized?: boolean } | undefined;
    root.classList.toggle("is-maximized", !!state?.maximized);
  } catch (err) {
    toast(friendly(err, "这一步没有完成，可以再试一次。"), "warn");
  }
}

/* ------------------------------------------------------------------ *
 * 进度
 * ------------------------------------------------------------------ */

const seen = new Map<string, Task["state"]>();

function onTasks(tasks: Task[]): void {
  store.tasks = tasks;
  for (const t of tasks) {
    const prev = seen.get(t.id);
    if (prev === "running" && t.state !== "running") {
      if (t.state === "done") {
        toast(`${t.label} 完成`, "ok");
        if (t.label.startsWith("安装")) {
          void loadVersions().then(() => {
            if (store.view === "versions" || store.view === "install") paintPanel();
          });
        }
        if (t.label.startsWith("启动")) window.setTimeout(() => void pollGame(true), 1200);
      }
      if (t.state === "error") {
        // 原因由核心写进 error：带上它，用户才知道该改什么，而不是只听到「没成功」
        toast(t.error ? `${t.label}：${t.error}` : `${t.label} 没成功，可以再试一次`, "warn", 5200);
      }
      if (t.state === "cancelled") toast(`${t.label} 已停下`, "ok");
      // 跑完的先在「刚结束」里留一会儿：用户往往是回来才看进度页的
      store.recentTasks = [Object.assign({}, t), ...store.recentTasks.filter((r) => r.id !== t.id)].slice(0, 4);
      // 这一条装完（或不装了），骨架行就该撤掉
      if (store.installing) {
        store.installing = null;
        if (store.view === "versions") repaintList();
      }
    }
    seen.set(t.id, t.state);
  }
  paintDock();
  paintMarketProgress(tasks);
  // 进度页正开着的话，「正在进行」和刚留下的记录也要跟着走
  if (store.view === "progress") repaintHistory();
}

/**
 * 商店卡片上的进度条：卡片是在点「安装」时画的，之后不再整体重画，
 * 所以这里按插件仓库名找对应的任务，直接把百分比与阶段写进卡片。
 */
function paintMarketProgress(tasks: Task[]): void {
  if (store.view !== "plugins") return;
  const cards = panelEl.querySelectorAll<HTMLElement>("[data-mprog]");
  if (!cards.length) return;
  for (const card of cards) {
    const repo = card.dataset.mprog ?? "";
    const task = tasks.find((t) => t.id === `plugin:${repo}`);
    const pct = task ? percentOf(task) : 0;
    const known = !!task && task.total > 0;
    const bar = card.querySelector<HTMLElement>(".mcard-bar");
    const fill = card.querySelector<HTMLElement>(".mcard-bar > span");
    const phase = card.querySelector<HTMLElement>(".mcard-phase");
    if (bar) bar.classList.toggle("is-indet", !known);
    if (fill) fill.style.width = known ? `${pct}%` : "100%";
    if (phase) phase.textContent = task ? `${task.phase}${known ? ` · ${pct}%` : ""}` : "正在准备…";
    card.setAttribute("aria-valuenow", String(pct));
  }
}

/* ------------------------------------------------------------------ *
 * 启动
 * ------------------------------------------------------------------ */

/** 启动时空跑一次镜像测速：测出来的最快线路会缓存 90 秒，连接也热好了 */
async function warmMirrors(): Promise<void> {
  try {
    const picks = await core.resPing();
    const mr = picks.find((p) => p.route === "modrinth");
    const cf = picks.find((p) => p.route === "curseforge");
    const host = (url: string): string => url.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    const bits: string[] = [];
    if (mr) bits.push(`Modrinth 走 ${host(mr.url)}（${Math.round(mr.rttMs)}ms）`);
    if (cf) bits.push(`CurseForge 走 ${host(cf.url)}（${Math.round(cf.rttMs)}ms）`);
    store.mirrorNote = bits.join(" · ");
    if (store.view === "settings") paintPanel();
  } catch {
    store.mirrorNote = "线路还没测出来，等网络稳一点再进下载页看看。";
  }
}

async function boot(): Promise<void> {
  // 截图与排查时可以直接落到某一页：?view=install / ?view=settings
  const params = new URLSearchParams(location.search);
  const wanted = params.get("view");
  if (wanted === "home" || wanted === "install" || wanted === "progress" || wanted === "settings" || wanted === "versions")
    store.view = wanted as View;

  await Promise.all([loadEnv(), loadVersions()]);
  // 外观、背景、音乐、账号都是「打开就要对」的东西，先挂上再画界面
  if (store.env) {
    applyAppearance(store.env.appearance);
    paintBg();
    player.setTracks(store.env.music ?? []);
    // 上次是开着音乐关掉的，这次进来接着放；浏览器不让自动出声就等第一次点按
    if (store.env.musicAutoplay && (store.env.music ?? []).length) startMusicWhenAllowed();
    // 版本号、更新通道都以核心为准，界面只照着显示
    store.update.version = store.env.version || store.update.version;
    store.update.channel = store.env.updateChannel ?? store.update.channel;
    store.update.auto = store.env.autoCheckUpdate ?? store.update.auto;
  }
  configurePluginRuntime({
    core,
    state: pluginRuntimeState,
    call: pluginInvoke,
    heal: healPlugin,
  });
  void loadAccounts();
  // 打开就把当前账号的皮肤跟服务器对一次：在别处换过皮肤，这里也能立刻看到
  void refreshSkin();
  void scanPlugins();
  // 资源筛选要给全量版本：启动时抓一次，之后点开下载页不用再等
  void loadGameVersions();
  initDrop();
  // 顺手把资源镜像测一遍：这样用户点进「下载」时不用再等一轮测速（首次请求实测要 3 秒）
  void warmMirrors();
  if (store.view === "install") await loadRemote();
  // 直接从 ?view=progress 进来时，先把第一页取回来再画，省掉一次骨架闪
  if (store.view === "progress") await ensureHistory();
  paint({ animate: true, top: true });
  paintDock();
  void dispatchHook("app.routeChanged", { view: store.view });
  // 第一次打开、或版本变了，先说明一句再进界面
  // ?welcome=first|update 可以直接摆出这两种形态，截图和自检时不用改数据目录
  const forcedWelcome = params.get("welcome");
  if ((forcedWelcome === "first" || forcedWelcome === "update") && store.env) {
    store.welcome = { kind: forcedWelcome, version: store.env.version, note: noteFor(store.env.version) };
    paintWelcome();
  } else {
    decideWelcome();
  }
  // 界面画完再问更新，不让网络拖慢首屏
  if (store.update.auto) void checkUpdate(false, true);
  const off = watchTasks(onTasks);
  watchMsCode((ev) => void onMsCode(ev));
  watchMsClosed(onMsClosed);
  const offDir = watchGameDirProgress(onGameDirProgress);
  const offVer = watchVersionsChanged(() => {
    void loadVersions().then(() => {
      if (store.view === "versions" || store.view === "install" || store.view === "home") paintPanel();
    });
  });
  window.addEventListener("beforeunload", () => { off(); offDir(); offVer(); }, { once: true });
  try {
    onTasks(await core.tasks());
  } catch {
    /* 核心还没起来的时候忽略，进度会随着下一次推送补上 */
  }
  void pollGame(true);
  window.setInterval(() => void pollGame(), 1500);

  // ?task=demo 起一条演示进度，方便确认这条通道通了
  if (params.get("task") === "demo" && store.remote?.length) {
    const first = store.remote.find((v) => !store.versions.some((x) => x.id === v.id)) ?? store.remote[0];
    void openSheet(first.id);
  }
}

/* ---------------- 更新与欢迎 ---------------- */

const welcomeLayer = document.getElementById("welcome-layer")!;

/** 第一次打开（还没记过看过的版本）和「版本变了」要分开说：一个讲能干啥，一个讲改了什么 */
function decideWelcome(): void {
  const env = store.env;
  if (!env) return;
  const seen = env.lastSeenVersion.trim();
  if (seen === env.version) return;
  store.welcome = {
    kind: seen ? "update" : "first",
    version: env.version,
    note: noteFor(env.version),
  };
  paintWelcome();
}

function paintWelcome(): void {
  if (!store.welcome) {
    welcomeLayer.innerHTML = "";
    welcomeLayer.classList.remove("is-on");
    return;
  }
  welcomeLayer.innerHTML = welcomeHtml(store.welcome);
  welcomeLayer.classList.add("is-on");
  // 让入场动画每次都能从头放（只重放一次，不靠全局定时器）
  const card = welcomeLayer.querySelector(".wn-card");
  card?.classList.add("is-enter");
}

async function closeWelcome(): Promise<void> {
  const state = store.welcome;
  store.welcome = null;
  paintWelcome();
  if (!state) return;
  try {
    await core.welcomeDone(state.version);
    if (store.env) store.env = { ...store.env, lastSeenVersion: state.version };
  } catch {
    /* 记不住也不影响用，下次再说明一次而已 */
  }
}

/** 打开「这次更新了什么」，给设置页用的入口 */
function reopenWelcome(): void {
  const env = store.env;
  if (!env) return;
  store.welcome = { kind: "update", version: env.version, note: noteFor(env.version) };
  paintWelcome();
}

async function checkUpdate(force: boolean, quiet = false): Promise<void> {
  if (store.update.busy) return;
  store.update.busy = "check";
  store.update.asked = force || store.update.asked;
  repaintUpdate();
  try {
    const info = await core.updateCheck(force);
    store.update.info = info;
    store.update.checkedAt = info.checkedAt || Date.now();
    if (info.available) {
      toast(`有新版本 ${info.latest}，在 设置 → 更新 里可以装上`, "ok");
    } else if (force && !info.error) {
      toast("已经是最新版本", "ok");
    } else if (force && info.error && !quiet) {
      toast(info.error, "bad");
    }
  } catch (e) {
    const text = problemText(e, "更新信息没取到，稍后再试一次。");
    store.update.info = {
      current: store.update.version,
      channel: store.update.channel,
      available: false,
      latest: "",
      notes: "",
      downloadUrl: "",
      size: 0,
      assetName: "",
      publishedAt: "",
      repo: "",
      checkedAt: Date.now(),
      error: text,
    };
    if (!quiet) toast(text, "bad");
  } finally {
    store.update.busy = "";
    repaintUpdate();
  }
}

function repaintUpdate(): void {
  if (store.view !== "settings") return;
  const host = panelEl.querySelector('[data-block="update"]');
  if (host) host.innerHTML = updateCard(store.update);
  // 通道 / 自动检查同时写在 env 里，设置页切换后要保持一致
  const auto = panelEl.querySelector('[data-act="update-auto"]');
  if (auto) auto.classList.toggle("is-on", store.update.auto);
}

async function chooseUpdateChannel(channel: "stable" | "preview"): Promise<void> {
  if (store.update.channel === channel || store.update.busy) return;
  const prev = store.update.channel;
  store.update.channel = channel;
  store.update.info = null;
  store.update.checkedAt = 0;
  repaintUpdate();
  try {
    const prefs = await core.updatePrefs({ channel });
    store.update.channel = prefs.channel;
    store.update.auto = prefs.auto;
    if (store.env) store.env = { ...store.env, updateChannel: prefs.channel, autoCheckUpdate: prefs.auto };
    repaintUpdate();
    void checkUpdate(true, true);
  } catch (e) {
    store.update.channel = prev;
    repaintUpdate();
    toast(problemText(e, "通道没换成功，稍后再试一次。"), "bad");
  }
}

async function toggleUpdateAuto(): Promise<void> {
  const next = !store.update.auto;
  store.update.auto = next;
  repaintUpdate();
  try {
    const prefs = await core.updatePrefs({ auto: next });
    store.update.auto = prefs.auto;
    if (store.env) store.env = { ...store.env, autoCheckUpdate: prefs.auto };
  } catch (e) {
    store.update.auto = !next;
    toast(problemText(e, "这个开关没保存成功。"), "bad");
  }
  repaintUpdate();
}

/** 先下安装包（进度在底部），下完问一句，同意了才拉起安装程序 */
async function runUpdate(): Promise<void> {
  const info = store.update.info;
  if (!info?.available || store.update.busy) return;
  store.update.busy = "download";
  repaintUpdate();
  let path = "";
  try {
    path = await core.updateDownload(info);
  } catch (e) {
    store.update.busy = "";
    repaintUpdate();
    toast(problemText(e, "安装包没下下来，可以再试一次。"), "bad");
    return;
  }
  store.update.busy = "";
  repaintUpdate();

  const install = async (): Promise<void> => {
    closeAsk();
    store.update.busy = "install";
    repaintUpdate();
    try {
      await core.updateInstall(path);
      toast("安装程序已经在装了，装完会自己打开", "ok");
    } catch (e) {
      store.update.busy = "";
      repaintUpdate();
      toast(problemText(e, "新版本没装成，可以再试一次。"), "bad");
    }
  };
  askAction = install;
  store.ask = {
    title: `${info.latest} 已经下载好了`,
    lines: ["现在安装的话，启动器会先关掉。", "装完它会自己打开，回到你刚才在看的页面。"],
    confirm: "现在安装",
  };
  paintAsk();
}

void boot();

/* ---------------- 插件与整合包 ---------------- */

/** 核心那边的报错本来就是写给人看的中文，直接拿来说；实在没有再用兜底那句 */
function problemText(e: unknown, fallback: string): string {
  const text = typeof e === "string" ? e : e instanceof Error ? e.message : "";
  const clean = text.replace(/^Error:\s*/i, "").trim();
  return clean && clean.length <= 140 ? clean : fallback;
}



/* ---------------- 插件：扫描 / 启用 / 自愈 ---------------- */

/** 商店卡片的说明页：取一次仓库 README，取不到就退回去，不把列表弄丢 */
async function openPluginDoc(repo: string): Promise<void> {
  if (!repo || store.pluginDocBusy === repo) return;
  store.pluginDoc = null;
  store.pluginDocBusy = repo;
  repaintPlugins();
  try {
    store.pluginDoc = await core.pluginDoc(repo);
  } catch (e) {
    toast(problemText(e, "这个插件的说明现在没拿到，网络通了再点一次。"), "warn");
  } finally {
    store.pluginDocBusy = "";
    repaintPlugins();
  }
}

/** 商店 / 管理 / 日志是同一页的三栏：切换时整页重画一次，头部的按钮也跟着换 */
const PLUG_TAB_ORDER: Array<"market" | "manage" | "log" | "docs"> = ["market", "manage", "log", "docs"];

function switchPluginsTab(tab: "market" | "manage" | "log" | "docs"): void {
  if (store.pluginsTab === tab) return;
  const wise = PLUG_TAB_ORDER.indexOf(tab) - PLUG_TAB_ORDER.indexOf(store.pluginsTab);
  store.pluginsTab = tab;
  // 离开商店时把说明页收起来，回来时看到的是列表
  if (tab !== "market") {
    store.pluginDoc = null;
    store.pluginDocBusy = "";
  }
  // 同一页里换栏，要整页重画才会把标签条和页头一起换过去
  paintPanel({ force: true });
  const body = panelEl.querySelector<HTMLElement>(".plug-body");
  if (body) {
    body.classList.remove("is-slide-l", "is-slide-r");
    void body.offsetWidth;
    body.classList.add(wise > 0 ? "is-slide-l" : "is-slide-r");
  }
  syncTabInk(panelEl);
  if (tab === "market" && !store.pluginMarket && !store.pluginMarketBusy) void loadPluginMarket(false);
  if (tab === "log") void refreshPluginLog();
}

/** 去商店取清单；取不到就把原因写在页面上，上一次的结果先留着 */
async function loadPluginMarket(refresh: boolean): Promise<void> {
  if (store.pluginMarketBusy) return;
  store.pluginMarketBusy = true;
  store.pluginMarketError = null;
  repaintPlugins();
  try {
    store.pluginMarket = await core.pluginMarket(refresh, "");
  } catch (e) {
    store.pluginMarketError = problemText(e, "商店这会儿没拿到清单，检查网络后再试一次。");
  } finally {
    store.pluginMarketBusy = false;
    repaintPlugins();
  }
}

/** 点一下就从商店装进来；装好切到「插件管理」，让人立刻看见它 */
async function installMarketPlugin(repo: string): Promise<void> {
  if (store.pluginBusy) return;
  store.pluginBusy = repo;
  repaintPlugins();
  try {
    const plugin = await core.pluginInstall(repo);
    if (store.pluginMarket) {
      store.pluginMarket = store.pluginMarket.map((m) => (m.repo === repo ? { ...m, installed: true } : m));
    }
    await reloadPluginScene(false);
    store.pluginsTab = "manage";
    paintPanel({ force: true });
    toast(`${plugin.name} 装好了`, "ok");
  } catch (e) {
    toast(problemText(e, "这个插件没装上，稍后再试一次。"), "warn");
  } finally {
    store.pluginBusy = null;
    repaintPlugins();
  }
}

/** 「日志」那一栏：重新读一遍插件日志 */
async function refreshPluginLog(): Promise<void> {
  try {
    store.pluginLog = await core.pluginLog(200);
  } catch {
    // 读不到日志不算故障，保留上一次的内容
  }
  if (store.view === "plugins") repaintPlugins();
}

function repaintPlugins(): void {
  if (store.view !== "plugins") return;
  patchBlocks(panelEl, {
    plugbody:
      store.pluginsTab === "manage"
        ? pluginBody(store)
        : store.pluginsTab === "log"
          ? pluginLogBody(store)
          : pluginMarketBody(store),
  });
}

async function reloadPluginScene(talk: boolean): Promise<void> {
  try {
    const scene = await core.scan();
    store.plugins = scene;
    store.pluginLog = await core.pluginLog(12);
    repaintPlugins();
    await startPluginRuntime();
    if (scene.restartRecommended) {
      toast("有插件没能加载，已经先停用；重启之后就不会再加载它。", "warn", 5200);
    } else if (talk) {
      toast("插件已经重新扫过");
    }
  } catch (e) {
    toast(problemText(e, "插件没扫出来，再试一次。"), "warn");
  }
}

async function scanPlugins(): Promise<void> {
  await reloadPluginScene(true);
}

async function restartLauncher(): Promise<void> {
  toast("正在重启启动器…");
  try {
    await core.appRestart();
  } catch (e) {
    toast(problemText(e, "重启没成功，手动关掉再打开一次。"), "warn");
  }
}

function switchDocsTab(tab: "spec" | "ext"): void {
  if (store.docsTab === tab) return;
  store.docsTab = tab;
  // 文档现在是插件页的一个分栏：只换那一块，不整页跳走
  if (store.view === "plugins") {
    patchBlocks(panelEl, { plugbody: pluginDocsBody(store) });
    const body = panelEl.querySelector<HTMLElement>(".plug-body");
    if (body) {
      body.classList.remove("is-slide-l", "is-slide-r");
      void body.offsetWidth;
      body.classList.add("is-slide-l");
    }
    syncTabInk(panelEl);
    return;
  }
  swapHTML(panelEl, pluginDocsPanel(store));
  window.scrollTo({ top: 0 });
}

/** 「生成示例插件 / 导出文档」这类一次性的活：按钮先锁住，做完给一句人话 */
async function runDocTask(kind: "example" | "install" | "export"): Promise<void> {
  if (store.docBusy) return;
  store.docBusy = kind;
  paintPanel({ force: true });
  try {
    if (kind === "example") {
      const dir = await core.examplePlugin();
      toast(`示例插件写好了：${dir}`);
    } else if (kind === "install") {
      const id = await core.exampleInstall();
      toast(`已经装进来：${id}`);
      await reloadPluginScene(false);
    } else {
      const dir = await core.exportDocs();
      toast(`文档导出好了：${dir}`);
    }
  } catch (e) {
    toast(problemText(e, "这一步没做成，再试一次。"), "warn");
  } finally {
    store.docBusy = null;
    if (store.view === "plugins") paintPanel({ force: true });
  }
}

async function scaffoldPlugin(id: string): Promise<void> {
  try {
    const dir = await core.pluginScaffold(id);
    toast(`骨架写好了：${dir}`);
    await reloadPluginScene(false);
  } catch (e) {
    toast(problemText(e, "骨架没生成成，再试一次。"), "warn");
  }
}

async function savePerf(patch: { memoryAuto?: boolean; memoryMb?: number; threads?: number }): Promise<void> {
  try {
    store.env = await core.perfPrefs(patch);
    patchBlocks(panelEl, { general: settingsGeneral(store) });
  } catch (e) {
    toast(problemText(e, "这项设置先没存住，再试一次。"), "warn");
  }
}

async function saveMusicAutoplay(on: boolean): Promise<void> {
  try {
    store.env = await core.musicAutoplay(on);
    paintMusic();
    toast(on ? "以后启动时会自动放背景音乐" : "启动时不再自动播放");
  } catch (e) {
    toast(problemText(e, "先没存住，再试一次。"), "warn");
  }
}

async function toggleDownloadAsk(): Promise<void> {
  const ask = store.env?.askDownloadDir === true;
  try {
    store.env = await core.downloadPrefs(!ask);
    patchBlocks(panelEl, { dlprefs: downloadPrefsSection(store) });
  } catch (e) {
    toast(problemText(e, "这个开关先没存住，再试一次。"), "warn");
  }
}

async function setPluginEnabled(id: string, enabled: boolean): Promise<void> {
  store.pluginBusy = id;
  repaintPlugins();
  try {
    await core.pluginSetEnabled(id, enabled);
    await reloadPluginScene(false);
    toast(enabled ? "插件已经打开" : "插件已经停用");
  } catch (e) {
    toast(problemText(e, "这个插件没动成，再试一次。"), "warn");
  } finally {
    store.pluginBusy = null;
    repaintPlugins();
  }
}

async function removePluginFolder(id: string): Promise<void> {
  store.pluginBusy = id;
  repaintPlugins();
  try {
    await core.pluginRemove(id);
    // 商店卡片上的「已安装」是跟着目录算的，删完得重取一次
    store.pluginMarket = null;
    await reloadPluginScene(false);
    toast("插件的文件夹已经删掉了");
  } catch (e) {
    toast(problemText(e, "删不掉，可能有文件正被占用。"), "warn");
  } finally {
    store.pluginBusy = null;
    repaintPlugins();
  }
}

async function clearPluginLog(): Promise<void> {
  try {
    await core.pluginClearLog();
    store.pluginLog = [];
    repaintPlugins();
    toast("插件日志已经清空");
  } catch (e) {
    toast(problemText(e, "日志没清掉，再试一次。"), "warn");
  }
}

async function enableAllPlugins(): Promise<void> {
  const scene = store.plugins;
  if (!scene) return;
  const off = scene.plugins.filter((p) => !p.enabled);
  for (const p of off) await setPluginEnabled(p.id, true);
  store.pluginLog = await core.pluginLog(12);
  repaintPlugins();
  if (off.length) toast(`已经重新启用 ${off.length} 个插件`);
}

/** 插件在任何一环出错都走这里：写标记、记日志、必要时重启 */
async function healPlugin(id: string, kind: string, message: string, stack: string): Promise<void> {
  try {
    const result = await core.pluginHeal(id, kind, message, stack);
    store.pluginLog = await core.pluginLog(12);
    repaintPlugins();
    if (result.action === "restart") {
      toast(`插件「${id}」出错了，已经停用它，正在重启启动器…`, "warn", 4000);
      await core.appRestart();
    } else if (result.fused) {
      // 熔断：同一个插件刚出过错，这次只记日志，绝不重启，免得无限重启
      toast(`插件「${id}」反复出错，已经熔断：这次只记日志。`, "warn", 5200);
    } else if (result.action === "disabled") {
      toast(`插件「${id}」出错了，已经停用；停用标记没写进去，下次启动可能还会加载。`, "warn", 5200);
    }
  } catch (e) {
    toast(problemText(e, "插件出错的处理没走完，日志里应该有记录。"), "warn");
  }
}

function pluginRuntimeState(): Record<string, unknown> {
  return {
    view: store.view,
    playing: store.game?.running ? store.game.version : null,
    theme: {
      accent: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(),
    },
    versions: (store.versions ?? []).map((v) => ({
      id: v.id,
      mc: baseMc(v.id),
      loader: v.loader ?? null,
      ready: v.ready,
    })),
  };
}

async function pluginInvoke(method: string, params: Record<string, unknown>): Promise<unknown> {
  switch (method) {
    case "state.get":
      return pluginRuntimeState();
    case "nav.open": {
      const view = String(params.view ?? "");
      if (!["home", "versions", "install", "progress", "plugins", "settings"].includes(view)) {
        throw new Error(`没有「${view}」这个页面`);
      }
      await goto(view as View);
      return true;
    }
    case "toast": {
      const text = String(params.text ?? "").slice(0, 140);
      if (text) toast(text, (params.kind as "ok" | "warn" | "bad") ?? "ok");
      return true;
    }
    case "theme.set": {
      const accent = String(params.accent ?? "");
      if (/^#[0-9a-f]{6}$/i.test(accent)) {
        document.documentElement.style.setProperty("--accent", accent);
        void setAppearance({ accent });
        return true;
      }
      throw new Error("强调色要写成 #rrggbb");
    }
    case "launch": {
      const id = String(params.id ?? "");
      if (!id) throw new Error("启动要给版本 id");
      await core.launch(id);
      return true;
    }
    case "plugins.list": {
      const scene = await core.scan();
      return scene.plugins.map((p) => ({
        id: p.id,
        name: p.name,
        version: p.version,
        enabled: p.enabled,
        hooks: p.hooks,
        ui: p.ui,
      }));
    }
    default:
      throw new Error(`没有「${method}」这个方法`);
  }
}

async function loadGameVersions(): Promise<void> {
  try {
    store.gameVersions = await core.gameVersions();
  } catch {
    // 版本清单只是筛选用的：取不到就保持空的，不挡别的操作
  }
}

async function installPack(projectId: string, versionId: string): Promise<void> {
  try {
    toast("正在把整合包装成一份版本…");
    await core.packInstall(projectId, versionId);
    await loadVersions();
    if (store.view === "versions" || store.view === "install" || store.view === "home") paintPanel();
    else await goto("versions");
  } catch (e) {
    toast(problemText(e, "这个整合包没装上，再试一次。"), "warn");
  }
}

async function importPackFile(path: string): Promise<void> {
  try {
    toast("正在读这个整合包…");
    await core.packImport(path);
    await loadVersions();
    if (store.view === "versions" || store.view === "install" || store.view === "home") paintPanel();
    else await goto("versions");
  } catch (e) {
    toast(problemText(e, "这个整合包没能装进来，确认一下文件有没有坏。"), "warn");
  }
}

async function importPack(): Promise<void> {
  try {
    const path = await core.pickPack();
    if (!path) return;
    await importPackFile(path);
  } catch (e) {
    toast(problemText(e, "没能打开选择窗口，再试一次。"), "warn");
  }
}

function setDropVeil(on: boolean): void {
  const veil = document.getElementById("drop-veil");
  if (veil) veil.classList.toggle("is-on", on);
}

function initDrop(): void {
  const bridge = (window as unknown as { __TAURI__?: { webview?: { onDragDropEvent?: (cb: (e: { payload: unknown }) => void) => Promise<unknown> } } }).__TAURI__?.webview;
  if (bridge && typeof bridge.onDragDropEvent === "function") {
    void bridge.onDragDropEvent((event: { payload: unknown }) => {
      const payload = event.payload as { type?: string; paths?: string[] };
      setDropVeil(payload?.type === "over");
      if (payload?.type === "drop") {
        const file = (payload.paths ?? []).find((p) => /\.(mrpack|zip)$/i.test(p));
        if (file) void importPackFile(file);
      }
    });
    return;
  }
  document.addEventListener("dragover", (e) => {
    e.preventDefault();
    setDropVeil(true);
  });
  document.addEventListener("dragleave", () => setDropVeil(false));
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    setDropVeil(false);
    const file = e.dataTransfer?.files?.[0];
    if (file && /\.(mrpack|zip)$/i.test(file.name)) toast("拖进来的文件要在桌面版里才能直接装");
  });
}
