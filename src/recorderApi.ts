/**
 * 游戏录制：界面和后台之间只有这一层。
 *
 * 后台只有几条命令——开始、结束、现在什么样、这台电脑能录什么声音——设置留在这台电脑上：
 * 编码器和码率是「这台机器能干什么」的事，不该跟着账号到处跑。
 */

import { IS_TAURI, onProgress } from "./core";
import { percentOf } from "./data";
import type { Task } from "./data";

/** 声音这一项选了什么；能不能真录上由这台电脑的设备清单决定 */
export type AudioChoice = "none" | "system" | "mic";

/** 和后端 RecordSettings 一一对应；数值的范围后端还会再收一次 */
export interface RecordSettings {
  /** 用哪个编码器，见 ENCODERS */
  encoder: string;
  fps: number;
  /** 目标码率，单位 kbps */
  bitrateKbps: number;
  /** 输出宽度；0 表示保持屏幕原样 */
  scaleWidth: number;
  /** 存到哪个文件夹；空串表示系统的视频文件夹 */
  saveDir: string;
  /** 声音：不录 / 系统声音 / 麦克风 */
  audio: AudioChoice;
}

/** 和后端 RecState 一一对应 */
export interface RecState {
  recording: boolean;
  file: string;
  /** 毫秒时间戳；没在录时是 0 */
  startedAt: number;
  encoder: string;
  error: string | null;
  /** 录的是哪扇窗；空串表示整块屏幕 */
  window: string;
  audioKind: AudioChoice;
  /** 上一次录制自己收尾时留下的话（比如「游戏窗口关掉了」） */
  notice: string | null;
  /** 这次录制在录什么：哪扇窗、声音从哪来 */
  message: string;
}

/** 这台电脑现在能录哪些声音。`checked` 为假表示还没有录制引擎，问不出来 */
export interface AudioDevices {
  system: string | null;
  mic: string | null;
  checked: boolean;
}

export interface EncoderOption {
  value: string;
  label: string;
  hint: string;
}

/**
 * 列出来的顺序就是「推荐的顺序」：先显卡，最后 CPU。
 * 显卡上不存在的编码器不用藏起来——真的选了，后端会自己换成能用的那个。
 */
export const ENCODERS: EncoderOption[] = [
  { value: "auto", label: "自动（按显卡挑）", hint: "先试显卡，哪一种都编不出来才用 CPU" },
  { value: "h264_nvenc", label: "NVIDIA 显卡 · H.264", hint: "N 卡首选，最省 CPU" },
  { value: "hevc_nvenc", label: "NVIDIA 显卡 · HEVC", hint: "同画质文件更小，老播放器可能放不了" },
  { value: "h264_qsv", label: "Intel 核显 · H.264", hint: "没有独显时用核显录" },
  { value: "hevc_qsv", label: "Intel 核显 · HEVC", hint: "核显上更省空间" },
  { value: "h264_amf", label: "AMD 显卡 · H.264", hint: "A 卡用这个" },
  { value: "hevc_amf", label: "AMD 显卡 · HEVC", hint: "A 卡上更省空间" },
  { value: "libx264", label: "只用 CPU 编码", hint: "最稳，但录的时候电脑会热一些" },
];

export const FPS_PRESETS: number[] = [30, 60, 120];
export const BITRATE_PRESETS: number[] = [8000, 12000, 20000, 40000];
/** 0 = 原尺寸 */
export const WIDTH_PRESETS: number[] = [0, 1280, 1920, 2560];

export interface AudioOption {
  value: AudioChoice;
  label: string;
  hint: string;
}

/**
 * 三档按「大多数人想录什么」排序：游戏视频默认要系统声音，
 * 麦克风是要解说的人才会去选，不录声音给想安静录像的人。
 */
export const AUDIO_OPTIONS: AudioOption[] = [
  { value: "system", label: "系统声音", hint: "录下游戏里听到的声音" },
  { value: "mic", label: "麦克风", hint: "录下你说话的声音" },
  { value: "none", label: "不录声音", hint: "只要画面" },
];

export const DEFAULT_SETTINGS: RecordSettings = {
  encoder: "auto",
  fps: 60,
  bitrateKbps: 12000,
  scaleWidth: 1920,
  saveDir: "",
  audio: "system",
};

export const IDLE_STATE: RecState = {
  recording: false,
  file: "",
  startedAt: 0,
  encoder: "",
  error: null,
  window: "",
  audioKind: "none",
  notice: null,
  message: "",
};

/** 还没问过设备清单时的样子：说「不知道」，不是「没有」 */
export const UNKNOWN_DEVICES: AudioDevices = { system: null, mic: null, checked: false };

/** 准备组件那条任务的 id，和后端 recorder.rs 里的常量一致 */
const SETUP_TASK = "recorder:setup";
const STORE_KEY = "lumen.recorder.settings";
/** 后台给的话都是中文；万一混进别的，就退回这句 */
const FALLBACK_FAILURE = "录制没能完成，再试一次。";
const LOCAL_ONLY = "这个窗口里录不了：桌面版才接得上录制引擎。";

/* ------------------------------------------------------------------ *
 * 设置：记住上次选的，下次打开还是它
 * ------------------------------------------------------------------ */

const settingsListeners = new Set<(next: RecordSettings) => void>();

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // 有些环境把本地存储关掉了，读不到不是错误，用默认值就好
    return null;
  }
}

function clampInt(value: unknown, low: number, high: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(high, Math.max(low, Math.round(n)));
}

function cleanAudio(value: unknown, fallback: AudioChoice = DEFAULT_SETTINGS.audio): AudioChoice {
  return value === "none" || value === "system" || value === "mic" ? value : fallback;
}

function sanitize(input: Partial<RecordSettings> | null | undefined): RecordSettings {
  const raw = input ?? {};
  const encoder =
    typeof raw.encoder === "string" && /^[a-z0-9_]{1,32}$/i.test(raw.encoder)
      ? raw.encoder
      : DEFAULT_SETTINGS.encoder;
  const bitrateKbps = clampInt(raw.bitrateKbps, 500, 200_000, DEFAULT_SETTINGS.bitrateKbps);
  // 宽度必须是偶数：奇数宽高的 H.264 在有的播放器上会花
  const scaleWidth = clampInt(raw.scaleWidth, 0, 7680, DEFAULT_SETTINGS.scaleWidth) & ~1;
  return {
    encoder,
    fps: clampInt(raw.fps, 5, 240, DEFAULT_SETTINGS.fps),
    bitrateKbps,
    scaleWidth,
    saveDir: typeof raw.saveDir === "string" ? raw.saveDir.trim() : "",
    audio: cleanAudio(raw.audio),
  };
}

export function loadSettings(): RecordSettings {
  const store = storage();
  if (!store) return { ...DEFAULT_SETTINGS };
  try {
    const raw = store.getItem(STORE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return sanitize(JSON.parse(raw) as Partial<RecordSettings>);
  } catch {
    // 存坏了就当没存过：宁可回到默认值，也别让设置页打不开
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(patch: Partial<RecordSettings>): RecordSettings {
  const next = sanitize({ ...loadSettings(), ...patch });
  const store = storage();
  try {
    store?.setItem(STORE_KEY, JSON.stringify(next));
  } catch {
    // 存不进去也照样生效，这一次用着先
  }
  for (const listener of settingsListeners) listener(next);
  return next;
}

/** 设置改了就通知一声，界面不用自己去轮询 */
export function onSettings(cb: (next: RecordSettings) => void): () => void {
  settingsListeners.add(cb);
  return () => {
    settingsListeners.delete(cb);
  };
}

/* ------------------------------------------------------------------ *
 * 命令
 * ------------------------------------------------------------------ */

function describe(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const text = raw.replace(/^.*?(?:Error:|error:)\s*/i, "").trim();
  if (!text) return FALLBACK_FAILURE;
  // 后台已经写好了人话，直接用；不是中文就说明是没翻译过的内部报错，换一句
  return /[\u4e00-\u9fa5]/.test(text) ? text : FALLBACK_FAILURE;
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const bridge = window.__TAURI__?.core;
  if (!bridge) throw new Error(IS_TAURI ? FALLBACK_FAILURE : LOCAL_ONLY);
  try {
    return await bridge.invoke<T>(command, args);
  } catch (err) {
    throw new Error(describe(err));
  }
}

let cached: RecState | null = null;

function normalize(state: RecState | null | undefined): RecState {
  if (!state || typeof state !== "object") return { ...IDLE_STATE };
  return {
    recording: state.recording === true,
    file: typeof state.file === "string" ? state.file : "",
    startedAt: typeof state.startedAt === "number" ? state.startedAt : 0,
    encoder: typeof state.encoder === "string" ? state.encoder : "",
    error: typeof state.error === "string" && state.error ? state.error : null,
    window: typeof state.window === "string" ? state.window : "",
    audioKind: cleanAudio(state.audioKind, "none"),
    notice: typeof state.notice === "string" && state.notice ? state.notice : null,
    message: typeof state.message === "string" ? state.message : "",
  };
}

function normalizeDevices(devices: AudioDevices | null | undefined): AudioDevices {
  if (!devices || typeof devices !== "object") return { ...UNKNOWN_DEVICES };
  const name = (value: unknown): string | null =>
    typeof value === "string" && value.trim() ? value.trim() : null;
  return {
    system: name(devices.system),
    mic: name(devices.mic),
    checked: devices.checked === true,
  };
}

/** 最近一次查到的状态：界面第一次画的时候先用它，不用等网络回来 */
export function lastState(): RecState {
  return cached ?? { ...IDLE_STATE };
}

export async function fetchState(): Promise<RecState> {
  try {
    const state = normalize(await call<RecState>("lumen_record_state"));
    cached = state;
    return state;
  } catch {
    // 查不到状态不该让界面报错，按「没在录」画就好
    return lastState();
  }
}

/** 开始录制，返回这次的文件名 */
export async function startRecording(): Promise<string> {
  const name = await call<string>("lumen_record_start", { settings: loadSettings() });
  cached = { ...lastState(), recording: true, file: name, startedAt: Date.now(), error: null };
  void fetchState();
  return name;
}

/** 结束录制，返回一句「存到哪、多大」 */
export async function stopRecording(): Promise<string> {
  const result = await call<string>("lumen_record_stop");
  cached = { ...IDLE_STATE };
  void fetchState();
  return result;
}

/** 让用户挑一个存录像的文件夹；挑了就地记住 */
export async function pickDir(): Promise<string | null> {
  try {
    const picked = await call<string | null>("lumen_record_pick_dir");
    return picked || null;
  } catch {
    return null;
  }
}

/** 这台电脑能录哪些声音；问不到就当「还不知道」，别吓唬用户说没有 */
export async function fetchDevices(): Promise<AudioDevices> {
  try {
    return normalizeDevices(await call<AudioDevices>("lumen_record_devices"));
  } catch {
    return { ...UNKNOWN_DEVICES };
  }
}

/** 上一次录制用的那套设置（后台存的那一份） */
export async function nativeSettings(): Promise<RecordSettings> {
  try {
    return sanitize(await call<Partial<RecordSettings>>("lumen_record_settings"));
  } catch {
    return loadSettings();
  }
}

/* ------------------------------------------------------------------ *
 * 插件页要的那一份快照
 * ------------------------------------------------------------------ */

/** 插件页一次问全：现在录没在录、能录什么声音、上次的设置是什么 */
export interface RecordSnapshot {
  state: RecState;
  devices: AudioDevices;
  settings: RecordSettings;
}

export async function snapshot(): Promise<RecordSnapshot> {
  const [state, devices, settings] = await Promise.all([
    fetchState(),
    fetchDevices(),
    nativeSettings(),
  ]);
  return { state, devices, settings };
}

/**
 * 插件页按自己的设置开始录制：只传它想改的那几项，其余沿用上次的设置。
 * 后台会把这套设置存下来，下次谁再问都是这一份。
 */
export async function startWith(patch: Partial<RecordSettings> | null | undefined): Promise<string> {
  const base = await nativeSettings();
  const settings = sanitize({ ...base, ...(patch ?? {}) });
  const name = await call<string>("lumen_record_start", { settings });
  cached = { ...lastState(), recording: true, file: name, startedAt: Date.now(), error: null };
  void fetchState();
  return name;
}

/* ------------------------------------------------------------------ *
 * 组件准备进度
 * ------------------------------------------------------------------ */

export interface SetupProgress {
  phase: string;
  percent: number;
  done: number;
  total: number;
  state: Task["state"];
  failed: boolean;
}

/** 只看「准备录制组件」这一条：别的下载进度和录制无关 */
export function watchProgress(cb: (progress: SetupProgress | null) => void): () => void {
  let last = "";
  return onProgress((tasks) => {
    const task = Array.isArray(tasks) ? tasks.find((t) => t.id === SETUP_TASK) : undefined;
    const next: SetupProgress | null = task
      ? {
          phase: task.phase ?? "",
          percent: percentOf(task),
          done: task.done ?? 0,
          total: task.total ?? 0,
          state: task.state,
          failed: task.state === "error",
        }
      : null;
    const key = next ? `${next.phase}|${next.percent}|${next.state}` : "";
    if (key === last) return;
    last = key;
    cb(next);
  });
}

/* ------------------------------------------------------------------ *
 * 给界面用的几个小读数
 * ------------------------------------------------------------------ */

/** 录了多久：mm:ss，超过一小时才带上小时 */
export function elapsedText(startedAt: number, now: number = Date.now()): string {
  if (!startedAt) return "00:00";
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 保存位置在界面上怎么念：没选过就说系统文件夹，别显示一个空串 */
export function saveDirLabel(settings: RecordSettings): string {
  return settings.saveDir.trim() || "系统的视频文件夹";
}

/** 编码器在界面上怎么念 */
export function encoderLabel(value: string): string {
  return ENCODERS.find((e) => e.value === value)?.label ?? value;
}

/** 声音这一项在界面上怎么念 */
export function audioLabel(value: AudioChoice): string {
  return AUDIO_OPTIONS.find((o) => o.value === value)?.label ?? "不录声音";
}

/**
 * 选中的那一档在这台电脑上到底能不能录。
 * 空串表示能用（不用解释），有话就是给用户看的一句实话。
 */
export function audioAvailability(choice: AudioChoice, devices: AudioDevices): string {
  if (choice === "none") return "";
  if (!devices.checked) return "开始录制时才知道这台电脑能不能录这个声音。";
  if (choice === "system" && !devices.system) {
    return devices.mic
      ? "这台电脑没有能录系统声音的设备，可以改录麦克风。"
      : "这台电脑没有能录系统声音的设备，这次只会录下画面。";
  }
  if (choice === "mic" && !devices.mic) {
    return devices.system
      ? "没有能用的麦克风，可以改录系统声音。"
      : "没有能用的麦克风，这次只会录下画面。";
  }
  return "";
}
