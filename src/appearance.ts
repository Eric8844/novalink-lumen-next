/**
 * 外观：主题、强调色、背景（图片 / 视频）、背景音乐。
 *
 * 这一层只管「看起来怎么样」和「听什么」，不碰版本、不碰账号；
 * 所有取值都来自 Env.appearance / Env.music，改完由 main.ts 回写设置。
 */

import type { Appearance, Track } from "./data";

/** 选色盘里给的几个常用色，点一下就换，不用开取色器 */
export const ACCENT_PRESETS: { name: string; value: string }[] = [
  { name: "薄荷", value: "" },
  { name: "松石", value: "#12a594" },
  { name: "天青", value: "#2f7fd1" },
  { name: "紫罗兰", value: "#6d5bd0" },
  { name: "朱砂", value: "#c4553f" },
  { name: "琥珀", value: "#c08a1e" },
  { name: "石墨", value: "#4a5058" },
];

const DEFAULT_ACCENT = "#1e7a58";

type AssetHost = {
  __TAURI__?: { core?: { convertFileSrc?: (p: string) => string } };
  __TAURI_INTERNALS__?: { convertFileSrc?: (p: string) => string };
};

/** Tauri 2 把 convertFileSrc 挂在 __TAURI_INTERNALS__ 上；只有开了全局开关才有 __TAURI__ */
function convertFileSrc(path: string): string | null {
  const w = window as unknown as AssetHost;
  const fn = w.__TAURI_INTERNALS__?.convertFileSrc ?? w.__TAURI__?.core?.convertFileSrc;
  return typeof fn === "function" ? fn(path) : null;
}

function isTauri(): boolean {
  const w = window as unknown as AssetHost;
  return typeof (w.__TAURI_INTERNALS__?.convertFileSrc ?? w.__TAURI__?.core?.convertFileSrc) === "function";
}

/** 本地绝对路径 → WebView 能取到的地址（只在桌面版里有效） */
export function mediaSrc(path: string): string {
  if (!path) return "";
  if (/^(https?:|data:|blob:)/i.test(path)) return path;
  return convertFileSrc(path) ?? path;
}

export function accentOf(a: Appearance | null | undefined): string {
  const value = (a?.accent ?? "").trim();
  return /^#[0-9a-f]{6}$/i.test(value) ? value : DEFAULT_ACCENT;
}

/** 把外观写到 <html> 上：主题、强调色、背景压暗都在这里生效 */
export function applyAppearance(a: Appearance | null | undefined): void {
  const root = document.documentElement;
  const theme = a?.theme === "dark" ? "dark" : "light";
  root.dataset.theme = theme;
  const accent = accentOf(a);
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--accent-soft", `color-mix(in srgb, ${accent} 13%, var(--surface))`);
  root.style.setProperty("--accent-ink", theme === "dark" ? "#0b1512" : "#ffffff");
  const dim = Math.max(0, Math.min(90, a?.bgDim ?? 38));
  root.style.setProperty("--bg-dim", String(dim / 100));
  const hasBg = !!a && a.bgKind !== "none" && !!a.bgPath;
  root.classList.toggle("has-bg", hasBg);
}

/** 背景层：一张图或一段自动播放的静音视频；没有背景就是空的 */
export function bgLayerHtml(a: Appearance | null | undefined): string {
  if (!a || a.bgKind === "none" || !a.bgPath) return "";
  const src = mediaSrc(a.bgPath);
  const safe = src.replace(/"/g, "&quot;");
  const shade = `<div class="bg-shade"></div>`;
  if (a.bgKind === "video") {
    return `<video class="bg-media" src="${safe}" autoplay loop muted playsinline preload="auto"></video>${shade}`;
  }
  // 用 img 而不是 background-image：能拿到 load 事件，才知道什么时候算加载完
  return `<img class="bg-media" src="${safe}" alt="" decoding="async" />${shade}`;
}

/* ------------------------------------------------------------------ *
 * 设置页里的两段界面
 * ------------------------------------------------------------------ */

export interface AppearanceState {
  appearance: Appearance | null;
  music: Track[];
  playing: boolean;
  playingIndex: number;
  volume: number;
  musicBusy: boolean;
  /** 启动时自动播放背景音乐 */
  musicAutoplay: boolean;
}

function themeChip(id: "light" | "dark", label: string, current: string, glyph: string): string {
  const on = current === id ? " is-on" : "";
  return `<button class="opt-chip${on}" data-act="theme" data-theme-id="${id}">${glyph}<span>${label}</span></button>`;
}

/** 主题 + 强调色 + 背景 */
export function appearanceSection(s: AppearanceState): string {
  const a = s.appearance;
  const theme = a?.theme ?? "light";
  const accent = accentOf(a);
  const bgKind = a?.bgKind ?? "none";
  const bgName = a?.bgPath ? a.bgPath.split(/[\\/]/).pop() ?? "" : "";
  const dim = a?.bgDim ?? 38;

  const swatches = ACCENT_PRESETS.map((p) => {
    const on = (p.value || DEFAULT_ACCENT).toLowerCase() === accent.toLowerCase() ? " is-on" : "";
    const color = p.value || DEFAULT_ACCENT;
    return `<button class="swatch${on}" data-act="accent" data-color="${p.value}" title="${p.name}"
      style="--sw:${color}"><i></i></button>`;
  }).join("");

  const bgChips = (["none", "image", "video"] as const)
    .map((k) => {
      const label = k === "none" ? "纯色" : k === "image" ? "图片" : "视频";
      return `<button class="opt-chip${bgKind === k ? " is-on" : ""}" data-act="bg-kind" data-bg="${k}">${label}</button>`;
    })
    .join("");

  return `
    <section class="sect" data-sect="appearance">
      <h2 class="sect-title">外观</h2>

      <div class="set-row">
        <div class="set-label">
          <span class="set-ic">${iconFor("sun")}</span>
          <div><b>主题</b><small>晚上看着不刺眼就换深色</small></div>
        </div>
        <div class="set-ctrl opt-group">
          ${themeChip("light", "浅色", theme, "☀")}
          ${themeChip("dark", "深色", theme, "☾")}
        </div>
      </div>

      <div class="set-row">
        <div class="set-label">
          <span class="set-ic">${iconFor("palette")}</span>
          <div><b>强调色</b><small>按钮、选中项、进度条都跟着它变</small></div>
        </div>
        <div class="set-ctrl accent-line">
          ${swatches}
          <label class="swatch-pick" title="自己挑一个颜色">
            <input type="color" data-act="accent-custom" value="${accent}" />
            <span>自选</span>
          </label>
        </div>
      </div>

      <div class="set-row">
        <div class="set-label">
          <span class="set-ic">${iconFor("image")}</span>
          <div><b>背景</b><small>${bgName ? escapeText(bgName) : "现在用的是纯色背景"}</small></div>
        </div>
        <div class="set-ctrl opt-group">
          ${bgChips}
          ${bgKind === "none"
            ? `<button class="btn btn-sm" data-act="bg-pick">选个背景</button>`
            : `<button class="btn btn-sm ghost" data-act="bg-clear">去掉</button>`}
        </div>
      </div>

      ${bgKind === "none"
        ? ""
        : `<div class="set-row is-slider">
             <div class="set-label">
               <span class="set-ic">${iconFor("sun")}</span>
               <div><b>背景压暗</b><small>压暗一点，界面上的字更好认</small></div>
             </div>
             <div class="set-ctrl">
               <input class="slider" type="range" min="0" max="90" step="2" value="${dim}" data-act="bg-dim" />
             </div>
           </div>`}
    </section>`;
}

/** 背景音乐：列表 + 播放控制 */
export function musicSection(s: AppearanceState): string {
  const rows = s.music.length
    ? s.music
        .map((t, i) => {
          const on = s.playing && s.playingIndex === i ? " is-playing" : "";
          const cur = s.playingIndex === i ? " is-current" : "";
          return `<li class="mtrack${on}${cur}" data-act="music-play" data-index="${i}">
            <span class="mtrack-n">${s.playing && s.playingIndex === i ? "♫" : i + 1}</span>
            <span class="mtrack-name" title="${escapeText(t.path)}">${escapeText(t.name)}</span>
            <button class="icon-btn" data-act="music-remove" data-index="${i}" title="从列表里去掉">${iconFor("close")}</button>
          </li>`;
        })
        .join("")
    : `<li class="mtrack-empty">还没有加音乐。挑几首本地的，放起来当背景。</li>`;

  const disabled = s.music.length ? "" : " disabled";
  return `
    <section class="sect" data-sect="music">
      <h2 class="sect-title">背景音乐</h2>
      <div class="music-box">
        <div class="set-row is-switch">
          <div class="set-label">
            <span class="set-ic">${iconFor("play")}</span>
            <div><b>启动时自动播放</b><small>打开启动器就接着放上次那首</small></div>
          </div>
          <div class="set-ctrl">
            <button class="switch${s.musicAutoplay ? " is-on" : ""}" role="switch" aria-checked="${s.musicAutoplay}" data-act="music-autoplay" title="启动时自动放背景音乐"><span class="switch-knob"></span></button>
          </div>
        </div>
        <div class="music-acts">
          <button class="btn btn-sm" data-act="music-add"${s.musicBusy ? " disabled" : ""}>${iconFor("plus")}添加音乐</button>
          <div class="music-play">
            <button class="icon-btn" data-act="music-prev" title="上一首"${disabled}>${iconFor("chevronLeft")}</button>
            <button class="music-toggle" data-act="music-toggle" title="播放 / 暂停"${disabled}>
              ${s.playing ? iconFor("pause") : iconFor("play")}
            </button>
            <button class="icon-btn" data-act="music-next" title="下一首"${disabled}>${iconFor("chevronRight")}</button>
          </div>
          <label class="vol">
            <span>音量</span>
            <input class="slider" type="range" min="0" max="100" step="5" value="${Math.round(s.volume * 100)}" data-act="music-volume" />
          </label>
        </div>
        <ul class="mtracks">${rows}</ul>
      </div>
    </section>`;
}

/* ------------------------------------------------------------------ *
 * 播放器
 * ------------------------------------------------------------------ */

/** 背景音乐播放器：全局一个，切页不停 */
export class MusicPlayer {
  private audio: HTMLAudioElement | null = null;
  private tracks: Track[] = [];
  private index = -1;
  private volume = 0.35;

  onChange: () => void = () => {};
  /** 放不出来的时候（文件被删、格式不支持、地址取不到）让界面说一句 */
  onError: (message: string) => void = () => {};

  /** 挂到外壳里的 audio 上（只挂一次） */
  attach(audio: HTMLAudioElement): void {
    if (this.audio === audio) return;
    this.audio = audio;
    audio.volume = this.volume;
    audio.addEventListener("ended", () => this.next());
    audio.addEventListener("play", () => this.onChange());
    audio.addEventListener("pause", () => this.onChange());
    audio.addEventListener("error", () => {
      const code = audio.error?.code ?? 0;
      const track = this.current();
      const name = track?.name ?? "这一首";
      // 4 = 地址/格式都不认（多半是文件被删了或者路径取不到），2/3 是解码出问题
      this.onError(
        code === 4
          ? `「${name}」读不出来了，看看文件还在不在，或者重新添加一次。`
          : `「${name}」放不出来，换一首试试。`,
      );
      this.onChange();
    });
  }

  setTracks(list: Track[]): void {
    const before = this.current();
    this.tracks = list.slice();
    const at = before ? this.tracks.findIndex((t) => t.path === before.path) : -1;
    this.index = at;
    if (at < 0 && this.audio && !this.audio.paused) {
      this.audio.pause();
      this.audio.removeAttribute("src");
    }
  }

  get list(): Track[] {
    return this.tracks.slice();
  }
  get playing(): boolean {
    return !!this.audio && !this.audio.paused && !!this.audio.src;
  }
  get currentIndex(): number {
    return this.index;
  }
  get level(): number {
    return this.volume;
  }
  current(): Track | null {
    return this.index >= 0 && this.index < this.tracks.length ? this.tracks[this.index] : null;
  }

  playAt(index: number): void {
    if (!this.audio || index < 0 || index >= this.tracks.length) return;
    const track = this.tracks[index];
    this.index = index;
    this.audio.src = mediaSrc(track.path);
    this.audio.volume = this.volume;
    void this.audio.play().catch(() => {
      // 自动播放被拦（或文件被删了）就安静地停下，别弹一堆报错
      this.onChange();
    });
  }

  toggle(): void {
    if (!this.audio) return;
    if (this.playing) {
      this.audio.pause();
      return;
    }
    if (this.index < 0) {
      this.playAt(0);
      return;
    }
    void this.audio.play().catch(() => this.onChange());
  }

  next(): void {
    if (!this.tracks.length) return;
    this.playAt((this.index + 1 + this.tracks.length) % this.tracks.length);
  }

  prev(): void {
    if (!this.tracks.length) return;
    this.playAt((this.index - 1 + this.tracks.length) % this.tracks.length);
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.audio) this.audio.volume = this.volume;
  }

  stop(): void {
    if (!this.audio) return;
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.index = -1;
  }
}

export const player = new MusicPlayer();

/* ------------------------------------------------------------------ *
 * 小工具
 * ------------------------------------------------------------------ */

function escapeText(text: string): string {
  return text.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;",
  );
}

function iconFor(name: string): string {
  const table: Record<string, string> = {
    sun: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>`,
    palette: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M12 3a9 9 0 1 0 0 18c1.7 0 2.2-1.1 2.2-2.1 0-1.3-.9-1.8-.9-2.7 0-.8.7-1.4 1.6-1.4H17a4 4 0 0 0 4-4c0-4.4-4-7.8-9-7.8z"/><circle cx="8.5" cy="10" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="15.5" cy="10" r="1"/></svg>`,
    image: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 4.5-4.5 3 3L15 12l5 5"/></svg>`,
    plus: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
    close: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>`,
    play: `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10-6.5a1 1 0 0 0 0-1.72l-10-6.5A1 1 0 0 0 8 5.5z"/></svg>`,
    pause: `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="7" y="5" width="3.6" height="14" rx="1.2"/><rect x="13.4" y="5" width="3.6" height="14" rx="1.2"/></svg>`,
    chevronLeft: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="m14 6-6 6 6 6"/></svg>`,
    chevronRight: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="m10 6 6 6-6 6"/></svg>`,
  };
  return table[name] ?? "";
}

export { isTauri };
