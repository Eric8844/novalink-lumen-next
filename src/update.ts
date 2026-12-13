/**
 * 启动器自己的更新：界面部分。
 *
 * 这里只负责「看起来怎么样」和「这些字怎么说」，真正去问发布仓、下载、安装
 * 都在核心层（update.rs）。界面拿到的永远是已经比较过版本的结果。
 */

import type { UpdateInfo } from "./data";
import { renderMarkdown } from "./viewer";

export interface UpdateState {
  info: UpdateInfo | null;
  /** 正在做什么：check / download / install；空串表示歇着 */
  busy: "" | "check" | "download" | "install";
  /** 用户主动点过检查，界面才提示「已是最新」；随启动自动查到的失败不打扰 */
  asked: boolean;
  version: string;
  channel: "stable" | "preview";
  auto: boolean;
  /** 上次检查的时间（毫秒） */
  checkedAt: number;
}

export interface NoteItem {
  /** new 新功能 / better 变好用 / fix 修问题 */
  kind: "new" | "better" | "fix";
  text: string;
}

export interface VersionNote {
  version: string;
  date: string;
  title: string;
  /** 更新之后那张卡上的标题（同一条说明，换一个说法更像「刚更新完」） */
  updateTitle?: string;
  items: NoteItem[];
}

/**
 * 版本说明。发版时在最前面加一段，版本号与 `src-tauri/Cargo.toml` 的 version 同步；
 * 第一次打开显示的是「初次见面」，之后每次版本变了就显示这一版写了什么。
 */
export const VERSION_NOTES: VersionNote[] = [
  {
    version: "0.1.4",
    date: "2026-12-13",
    title: "0.1.4：打开文件夹不再跑偏",
    updateTitle: "修好了「打开文件夹」",
    items: [
      { kind: "fix", text: "点「打开游戏文件夹」「打开文件夹」时，以前会跳到「文档」，现在会真的打开那一格（安装目录带空格时最容易遇到）。" },
      { kind: "fix", text: "版本、资源、插件三处的「打开文件夹」都按同一套方式打开，路径带空格、带中文都认得。" },
    ],
  },
  {
    version: "0.1.3",
    date: "2026-12-12",
    title: "0.1.3：启动器重新数了一遍版本",
    updateTitle: "这一版改了不少手感上的地方",
    items: [
      { kind: "new", text: "问候语按时段配一句短诗：早上、中午、下午、晚上、深夜各有几句，跨天换一句。" },
      { kind: "better", text: "主页只留一句问候和「这一版改了什么」，下面的快捷入口收起来了，看着清爽些。" },
      { kind: "new", text: "设置回到左侧栏最下面；底栏整条去掉，账号按钮收进主页头像那一块。" },
      { kind: "better", text: "音乐挪到左侧栏最下方，点一下就能播，播放中会显示跳动的三根条。" },
      { kind: "new", text: "进度页会把正在跑的任务列在最上面，做完的留一条历史，资源下载、游戏安装、启动、插件安装都算。" },
      { kind: "new", text: "插件说明页是完整一页：在商店点开就是资料页，可以接着「在启动器里打开」装进来。" },
      { kind: "new", text: "开发文档页多了两个按钮：生成示例插件、导出开发文档，插件作者不用再翻源码。" },
      { kind: "fix", text: "缺 Java 时会自己下一份对应的运行时，并把它登记进用户 PATH，别的启动器也扫得到。" },
    ],
  },
  {
    version: "0.1.2",
    date: "2026-12-11",
    title: "0.1.2：录制彻底搬进插件",
    updateTitle: "换好了，这些地方跟上一版不一样",
    items: [
      { kind: "new", text: "录制不再内置在启动器里：设置里的录制分区已经拿掉，录不录、怎么录全由「游戏录制」插件自己决定。" },
      { kind: "better", text: "插件页自己画编码器、声音、帧率、码率和存放位置，挑完直接开始，不用来回跳设置。" },
      { kind: "better", text: "录制改成单独的一项权限（record.capture）：插件要明确声明，启动器才把画面交给它。" },
      { kind: "fix", text: "没装录制插件时，界面上不会再出现任何录制相关的按钮或设置行。" },
    ],
  },
  {
    version: "0.1.1",
    date: "2026-12-09",
    title: "0.1.1：录制、下载、更新都顺手了",
    updateTitle: "换好了，这些地方跟上一版不一样",
    items: [
      { kind: "new", text: "录制会先试显卡的编码能力，哪一种都编不出来才退到 CPU，不再挑一个跑不动的就开始。" },
      { kind: "better", text: "录制时一直显示真实的录制时长，而不是只写一句话。" },
      { kind: "better", text: "插件市场下载改成多线程分片，装插件快了一大截。" },
      { kind: "better", text: "更新通道接到 GitHub 发布页，安装包同样多线程下载。" },
      { kind: "new", text: "全自动更新：下完问一句，同意后拉起安装程序、关掉启动器，装完自己再开回来。" },
      { kind: "better", text: "插件开发文档补了录制接口与更新相关的说明。" },
    ],
  },
  {
    version: "0.1.0",
    date: "2026-12-06",
    title: "NovaLink Lumen Next 第一次和大家见面",
    updateTitle: "换好了，这些地方跟上一版不一样",
    items: [
      { kind: "new", text: "版本自己管：装游戏、装加载器、改名、复制、隔离，一个版本一份内容。" },
      { kind: "new", text: "下载中心：模组 / 材质包 / 光影 / 整合包，按游戏版本筛，前置单独列成卡。" },
      { kind: "new", text: "整合包能装成一份新版本，本地 .mrpack 拖进窗口也行。" },
      { kind: "new", text: "插件市场与已装管理：版本范围校验、多源线路、崩溃自动停用。" },
      { kind: "new", text: "账号：离线档案、LittleSkin、微软正版；换账号就从服务器取最新皮肤。" },
      { kind: "new", text: "外观：深浅主题、任挑强调色、图片或视频背景、本地音乐。" },
      { kind: "better", text: "下载进度按字节算，点 × 真的能停下，不再等这一份文件下完。" },
      { kind: "better", text: "启动进度会等到游戏窗口真的出来才收；中途退出会带日志尾巴说明原因。" },
      { kind: "new", text: "设置里能选更新通道、检查更新，装好新版本会自己重开。" },
      { kind: "new", text: "内置插件开发文档，照着写就能做出一个能装进市场的插件。" },
    ],
  },
];

/** 当前版本那一段说明；没有就返回 null（界面只显示版本号） */
export function noteFor(version: string): VersionNote | null {
  return VERSION_NOTES.find((note) => note.version === version) ?? null;
}

const KIND_LABEL: Record<NoteItem["kind"], string> = {
  new: "新增",
  better: "更好用",
  fix: "修好",
};

function noteList(note: VersionNote): string {
  return note.items
    .map(
      (item) => `<li class="wn-item">
        <span class="wn-tag is-${item.kind}">${KIND_LABEL[item.kind]}</span>
        <span class="wn-text">${escape(item.text)}</span>
      </li>`,
    )
    .join("");
}

export interface WelcomeState {
  /** first = 第一次打开；update = 刚更新完 */
  kind: "first" | "update";
  version: string;
  note: VersionNote | null;
}

/**
 * 盖住整个启动器的欢迎/更新说明。
 * 第一次打开要说清「这是干什么的」，更新完只需要说清「这次改了什么」。
 */
export function welcomeHtml(state: WelcomeState): string {
  const first = state.kind === "first";
  const note = state.note;
  const items = note
    ? noteList(note)
    : `<li class="wn-item"><span class="wn-tag is-new">新增</span><span class="wn-text">这一版的说明还没写，不过已经可以用了。</span></li>`;

  const intro = first
    ? "第一次用也没关系：左边是你要玩的东西，右边是这次准备好的能力。挑一个版本就能开始。"
    : "已经换成新版本了。下面这些是这次动过的地方，看一眼再继续。";

  return `<div class="welcome" role="dialog" aria-modal="true" aria-labelledby="wn-title">
    <div class="wn-card">
      <button type="button" class="wn-x" data-act="welcome-close" aria-label="关掉这份说明">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
      </button>
      <aside class="wn-side">
        <div class="wn-mark" aria-hidden="true">
          <svg width="34" height="34" viewBox="0 0 34 34" fill="none">
            <path d="M17 3.5 29.5 10.4v13.2L17 30.5 4.5 23.6V10.4L17 3.5Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
            <path d="M17 11.4 23.6 15v6.8L17 25.4l-6.6-3.6V15L17 11.4Z" fill="currentColor" opacity=".22"/>
            <path d="M17 11.4 23.6 15M17 11.4 10.4 15M17 11.4v14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
        </div>
        <div class="wn-brand">
          <b>NovaLink Lumen</b>
          <span>Next · ${escape(state.version)}</span>
        </div>
        <p class="wn-intro">${escape(intro)}</p>
        <div class="wn-foot">
          <button type="button" class="btn primary wn-go" data-act="welcome-close">${first ? "开始使用" : "知道了"}</button>
          <span class="wn-hint">之后可以在 设置 → 更新 里再看这些说明</span>
        </div>
      </aside>
      <section class="wn-main">
        <header class="wn-head">
          <span class="wn-kicker">${first ? "第一次见面" : "这次更新了什么"}</span>
          <h1 id="wn-title">${escape(first ? note?.title ?? "欢迎使用 NovaLink Lumen Next" : note?.updateTitle ?? `已经更新到 ${state.version}`)}</h1>
          <span class="wn-meta">${escape(state.version)}${note?.date ? ` · ${escape(note.date)}` : ""}</span>
        </header>
        <ul class="wn-list">${items}</ul>
      </section>
    </div>
  </div>`;
}

/* ------------------------------------------------------------------ */
/* 设置里的「更新」卡                                                   */
/* ------------------------------------------------------------------ */

function whenText(ms: number): string {
  if (!ms) return "还没检查过";
  const diff = Date.now() - ms;
  if (diff < 60_000) return "刚刚查过";
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)} 分钟前查过`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)} 小时前查过`;
  return `${Math.round(diff / 86_400_000)} 天前查过`;
}

function sizeText(bytes: number): string {
  if (!bytes) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** 状态那一行：正在做什么、查到什么、出错时说人话 */
function statusLine(state: UpdateState): string {
  const { info, busy } = state;
  if (busy === "check") return `<span class="upd-state is-busy">正在问更新服务器…</span>`;
  if (busy === "download") return `<span class="upd-state is-busy">正在下载新版本，进度在底部</span>`;
  if (busy === "install") return `<span class="upd-state is-busy">正在装新版本，装完会自己打开</span>`;
  if (!info) return `<span class="upd-state">${escape(whenText(state.checkedAt))}</span>`;
  if (info.error) return `<span class="upd-state is-bad">${escape(info.error)}</span>`;
  if (info.available) {
    const tail = [sizeText(info.size), info.downloadUrl ? "" : "发布方还没传安装包"].filter(Boolean).join(" · ");
    return `<span class="upd-state is-new">有新版本 ${escape(info.latest)}${tail ? ` · ${escape(tail)}` : ""}</span>`;
  }
  // 通道里一条发布都没有时，notes 里放的是说明文字——别把这句说成「已是最新」
  if (!info.publishedAt && info.notes.trim()) {
    return `<span class="upd-state">${escape(info.notes.trim())}</span>`;
  }
  const same = info.latest && info.latest !== info.current ? `（通道里最新是 ${escape(info.latest)}）` : "";
  return `<span class="upd-state">已是最新${same}</span>`;
}

export function updateCard(state: UpdateState): string {
  const { info, busy } = state;
  const canDownload = Boolean(info?.available && info.downloadUrl) && !busy;
  const notes = info?.available && info.notes.trim() ? renderMarkdown(info.notes) : "";

  return `<div class="upd-box">
    <div class="upd-row">
      <div class="upd-main">
        <b>NovaLink Lumen Next ${escape(state.version)}</b>
        <span class="upd-sub">${statusLine(state)}</span>
      </div>
      <div class="upd-acts">
        <button type="button" class="btn btn-xs" data-act="welcome-open">这版改了什么</button>
        <button type="button" class="btn" data-act="update-check" ${busy ? "disabled" : ""}>${busy === "check" ? "检查中…" : "立即检查"}</button>
        ${
          info?.available
            ? `<button type="button" class="btn primary" data-act="update-go" ${canDownload ? "" : "disabled"}>${busy === "download" ? "下载中…" : busy === "install" ? "安装中…" : "下载并安装"}</button>`
            : ""
        }
      </div>
    </div>
    <div class="upd-row">
      <div class="upd-main">
        <b>更新通道</b>
        <span class="upd-sub">正式版只收正式版本；测试版能先拿到预览版，稳定性差一点。</span>
      </div>
      <div class="upd-acts">
        <div class="opt-group" role="group" aria-label="更新通道">
          <button type="button" class="opt-chip${state.channel === "stable" ? " is-on" : ""}" data-act="update-channel" data-channel="stable">正式版</button>
          <button type="button" class="opt-chip${state.channel === "preview" ? " is-on" : ""}" data-act="update-channel" data-channel="preview">测试版</button>
        </div>
      </div>
    </div>
    <div class="upd-row">
      <div class="upd-main">
        <b>打开时检查更新</b>
        <span class="upd-sub">查到新版本只会提示一句；要不要装、什么时候装，还是你说了算。</span>
      </div>
      <div class="upd-acts">
        <button type="button" class="switch${state.auto ? " is-on" : ""}" data-act="update-auto" role="switch" aria-checked="${state.auto ? "true" : "false"}" aria-label="打开时检查更新"><span class="switch-knob"></span></button>
      </div>
    </div>
    ${notes ? `<div class="upd-notes md">${notes}</div>` : ""}
  </div>`;
}

const ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

function escape(text: string): string {
  return String(text ?? "").replace(/[&<>"]/g, (char) => ESCAPE_MAP[char] ?? char);
}
