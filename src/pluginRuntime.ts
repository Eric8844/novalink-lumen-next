/*
 * 插件宿主：扫描结果 → 动态加载 index.js → init(host) → 注册钩子 / 挂载界面。
 * 任何一步出错都交给 main.ts 的自愈通道（core.pluginHeal），宿主自己不吞错、不重启。
 */
import type { LumenCore } from "./core";
import type { PluginView, Scene } from "./data";

export type HookPayload = Record<string, unknown>;
export type HookFn = (payload: HookPayload, next: () => Promise<HookPayload>) => unknown;

export interface PluginHost {
  /** 声明一个钩子；同一个名字可以注册多次，按注册顺序串成责任链 */
  registerHook(name: string, fn: HookFn): void;
  /** 拿到某个锚点的容器；锚点不存在时返回 null（插件自己决定要不要重试） */
  getMountPoint(name: string): HTMLElement | null;
  /** 在设置页里占一整栏：id 记住选中项、label 是标签、mount 负责往容器里画内容 */
  addSettingsSection(spec: PluginSettingsSectionSpec): void;
  /** 调宿主给的能力（state.get / nav.open / toast / theme.set / launch / plugins.list） */
  invoke(method: string, params?: Record<string, unknown>): Promise<unknown>;
  /** 写进插件日志（跟自愈日志同一个文件） */
  log(...args: unknown[]): void;
}

export interface PluginSettingsSectionSpec {
  id: string;
  label: string;
  mount: (el: HTMLElement) => void | Promise<void>;
}

export interface PluginSettingsSection {
  id: string;
  label: string;
  plugin: string;
  mount: (el: HTMLElement) => void | Promise<void>;
}

interface MountDecl {
  point: string;
  render: (el: HTMLElement, host: PluginHost) => void;
}

interface Instance {
  id: string;
  host: PluginHost;
  hooks: Map<string, HookFn[]>;
  mounts: MountDecl[];
  dispose?: () => void;
  /** 不指定锚点的那种挂载只跑一次，重复跑会把同一个东西插进页面好几遍 */
  loose?: boolean;
}

interface RuntimeHooks {
  state: () => Record<string, unknown>;
  call: (method: string, params: Record<string, unknown>, pluginId: string) => Promise<unknown>;
  heal: (id: string, kind: string, message: string, stack: string) => Promise<void>;
  core: LumenCore;
}

let hooks: RuntimeHooks | null = null;
const instances = new Map<string, Instance>();
const mounted = new Map<string, HTMLElement>();
/** 插件占用的设置分区；键是插件自定义的 id，同一时间只能有一个插件占用 */
const sections = new Map<string, PluginSettingsSection>();
/** 插件提前拿到的占位容器：锚点一出现就把内容搬进去 */
const pendingAnchors = new Map<HTMLElement, string>();
/** 同一个插件的同一个锚点复用同一个占位容器，不然会越挂越多 */
const holders = new Map<string, HTMLElement>();

export function configurePluginRuntime(opts: RuntimeHooks): void {
  hooks = opts;
}

function describe(e: unknown): string {
  if (e instanceof Error) return e.message || e.name;
  return String(e ?? "未知错误");
}

/** 插件里抛出来的东西不一定在同一个时间线上，统一在这里上报 */
async function fail(id: string, kind: string, e: unknown): Promise<void> {
  const message = describe(e);
  const stack = e instanceof Error && e.stack ? e.stack : "";
  // 上报失败也不能再抛，否则会顺着事件回调冒到界面上
  try {
    await hooks?.heal(id, kind, message, stack);
  } catch {
    /* 自愈通道自己坏掉时只能安静地算了 */
  }
}

function makeHost(plugin: PluginView, instance: Pick<Instance, "hooks" | "mounts">): PluginHost {
  return {
    registerHook(name, fn) {
      if (typeof fn !== "function") {
        void fail(plugin.id, "hook.registration", new Error(`钩子 ${name} 挂的不是函数`));
        return;
      }
      const list = instance.hooks.get(name) ?? [];
      list.push(fn);
      instance.hooks.set(name, list);
    },
    getMountPoint(name) {
      const found = document.querySelector<HTMLElement>(`[data-mount="${name}"]`);
      if (found) return found;
      // 锚点还没画出来（别的页面、别的设置分区）：先给个占位容器，
      // 等那一页出现的时候把里面的东西整个搬过去，插件不用自己轮询。
      // 同一个插件的同一个锚点要复用同一个容器，否则每次调用都会多出一份。
      const key = `${plugin.id}::${name}`;
      const cached = holders.get(key);
      if (cached) return cached;
      const holder = document.createElement("div");
      holder.dataset.mountHolder = name;
      holder.style.display = "contents";
      holders.set(key, holder);
      pendingAnchors.set(holder, name);
      return holder;
    },
    addSettingsSection(spec) {
      if (!spec || typeof spec !== "object") {
        void fail(plugin.id, "settings.section", new Error("addSettingsSection 需要 { id, label, mount }"));
        return;
      }
      const id = String(spec.id ?? "").trim();
      const label = String(spec.label ?? "").trim();
      if (!/^[a-z0-9][a-z0-9._-]*$/i.test(id)) {
        void fail(plugin.id, "settings.section", new Error(`分区 id「${id}」不合法`));
        return;
      }
      if (!label) {
        void fail(plugin.id, "settings.section", new Error(`分区 ${id} 没写标签`));
        return;
      }
      if (typeof spec.mount !== "function") {
        void fail(plugin.id, "settings.section", new Error(`分区 ${id} 的 mount 不是函数`));
        return;
      }
      const owner = sections.get(id);
      if (owner && owner.plugin !== plugin.id) {
        void fail(plugin.id, "settings.section", new Error(`分区 ${id} 已经被 ${owner.plugin} 占用`));
        return;
      }
      sections.set(id, { id, label, plugin: plugin.id, mount: spec.mount });
    },
    async invoke(method, params = {}) {
      if (!hooks) throw new Error("宿主还没准备好");
      return hooks.call(method, params, plugin.id);
    },
    log(...args) {
      // 插件自己的日志不算故障：只往控制台写，别把"打印了一行字"当成崩溃
      // eslint-disable-next-line no-console
      console.log(`[plugin ${plugin.id}]`, ...args);
    },
  };
}

function runHookChain(list: HookFn[], payload: HookPayload): Promise<HookPayload> {
  let at = 0;
  const step = async (): Promise<HookPayload> => {
    if (at >= list.length) return payload;
    const fn = list[at++];
    const result = await fn(payload, step);
    return result && typeof result === "object" ? (result as HookPayload) : payload;
  };
  return step();
}

/** 把插件声明的挂载点摆到界面上；容器不存在就记一笔，不挡别的插件 */
async function mountOne(plugin: PluginView, instance: Instance, decl: MountDecl): Promise<void> {
  try {
    // point 为 "*" 表示插件自己用 getMountPoint 找锚点：直接调它，异常一律算挂载失败
    if (decl.point === "*") {
      await decl.render(document.body, instance.host);
      return;
    }
    const el = document.querySelector<HTMLElement>(`[data-mount="${decl.point}"]`);
    if (!el) {
      // 锚点还没画出来（比如设置页别的分区）：跳过，下次切换再挂
      return;
    }
    el.innerHTML = "";
    el.classList.add("plug-mounted");
    el.dataset.plugMounted = "1";
    await decl.render(el, instance.host);
  } catch (e) {
    await fail(plugin.id, "mount", e);
  }
}

function clearMounts(): void {
  for (const [key, el] of mounted) {
    if (el.isConnected) el.innerHTML = "";
    mounted.delete(key);
  }
  document.querySelectorAll<HTMLElement>("[data-mount]").forEach((el) => {
    el.innerHTML = "";
    el.classList.remove("plug-mounted");
    delete el.dataset.plugMounted;
  });
}

export function disposePlugins(): void {
  for (const inst of instances.values()) {
    try {
      inst.dispose?.();
    } catch {
      /* 卸载时的异常没人能处理，记一笔就够 */
    }
  }
  instances.clear();
  sections.clear();
  clearMounts();
}

/** 当前在用的插件设置分区，按注册顺序 */
export function pluginSettingsSections(): PluginSettingsSection[] {
  return [...sections.values()];
}

/** 把某个插件分区画进容器；分区已经不在（插件被停用）时返回 false */
export async function mountPluginSection(id: string, el: HTMLElement): Promise<boolean> {
  const spec = sections.get(id);
  if (!spec) return false;
  await spec.mount(el);
  return true;
}

function normalizeMounts(raw: unknown): MountDecl[] {
  if (!raw) return [];
  if (typeof raw === "object" && !Array.isArray(raw)) {
    return Object.entries(raw as Record<string, unknown>)
      .filter(([, fn]) => typeof fn === "function")
      .map(([point, fn]) => ({ point, render: fn as MountDecl["render"] }));
  }
  return [];
}

async function loadPlugin(plugin: PluginView): Promise<void> {
  if (!hooks) return;
  let code = "";
  try {
    code = await hooks.core.pluginSource(plugin.id);
  } catch (e) {
    await fail(plugin.id, "load", e);
    return;
  }
  if (!code.trim()) {
    await fail(plugin.id, "load", new Error("插件入口是空的"));
    return;
  }

  const instance: Instance = {
    id: plugin.id,
    hooks: new Map(),
    mounts: [],
    host: null as unknown as PluginHost,
  };
  instance.host = makeHost(plugin, instance);

  let module: { init?: (host: PluginHost) => unknown } | null = null;
  try {
    const blob = new Blob([code], { type: "text/javascript" });
    const url = URL.createObjectURL(blob);
    try {
      module = (await import(/* @vite-ignore */ url)) as { init?: (host: PluginHost) => unknown };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch (e) {
    await fail(plugin.id, "load", e);
    return;
  }

  if (!module || typeof module.init !== "function") {
    await fail(plugin.id, "init", new Error("index.js 没有导出 init(host)"));
    return;
  }

  let result: Record<string, unknown> | undefined;
  try {
    const out = await module.init(instance.host);
    if (out === undefined || out === null) {
      // 没返回东西是允许的：只有挂载或钩子的插件也会走这里
      result = {};
    } else if (typeof out !== "object") {
      await fail(plugin.id, "init", new Error(`init 返回了 ${typeof out}，应该是对象`));
      return;
    } else {
      result = out as Record<string, unknown>;
    }
  } catch (e) {
    await fail(plugin.id, "init", e);
    return;
  }

  // init 里可以直接 return hooks / ui，也可以在 init 里用 host.registerHook 注册；两种都收
  const returnedHooks = result.hooks;
  if (returnedHooks && typeof returnedHooks === "object") {
    for (const [name, fn] of Object.entries(returnedHooks as Record<string, unknown>)) {
      if (typeof fn === "function") instance.host.registerHook(name, fn as HookFn);
    }
  }

  const ui = result.ui as Record<string, unknown> | undefined;
  instance.mounts = normalizeMounts(ui?.mount);
  // 规范也允许 ui.mount 直接是一个函数：它内部用 host.getMountPoint 自己找锚点
  const singleMount = ui?.mount;
  if (typeof singleMount === "function") {
    instance.mounts.push({
      point: "*",
      render: async () => {
        await (singleMount as () => unknown | Promise<unknown>).call(null);
      },
    });
  }
  if (typeof result.dispose === "function") instance.dispose = result.dispose as () => void;

  instances.set(plugin.id, instance);

  const styles = await hooks.core.pluginStyle(plugin.id).catch(() => null);
  if (styles) {
    const tag = document.createElement("style");
    tag.dataset.plugin = plugin.id;
    tag.textContent = styles;
    document.head.appendChild(tag);
  }

  for (const decl of instance.mounts) await mountOne(plugin, instance, decl);
}

let loading: Promise<void> | null = null;

/** 扫一遍、把所有启用的插件装进来；重入时复用上一次的结果 */
export async function startPluginRuntime(): Promise<void> {
  if (!hooks) return;
  if (loading) return loading;
  loading = (async () => {
    disposePlugins();
    let scene: Scene;
    try {
      scene = await hooks!.core.scan();
    } catch {
      return;
    }
    for (const plugin of scene.plugins) {
      if (!plugin.enabled) continue;
      await loadPlugin(plugin);
    }
    watchMountPoints();
    await dispatchHook("app.startup", { startedAt: Date.now() });
  })();
  try {
    await loading;
  } finally {
    loading = null;
  }
}

/** 责任链：任何一环抛错都算这个插件出错，上报后跳过它剩下的钩子，继续下一个插件 */
export async function dispatchHook(name: string, payload: HookPayload): Promise<HookPayload> {
  for (const inst of instances.values()) {
    const list = inst.hooks.get(name);
    if (!list || !list.length) continue;
    try {
      payload = await runHookChain(list, payload);
    } catch (e) {
      await fail(inst.id, "hook", e);
    }
  }
  // 界面上的锚点可能刚被换掉，顺手重挂一次
  return payload;
}

/** 占位容器等到自己的锚点了：把里面的节点原样搬进锚点 */
function adoptPendingAnchors(): void {
  for (const [holder, name] of [...pendingAnchors]) {
    const target = document.querySelector<HTMLElement>(`[data-mount="${name}"]`);
    if (!target) continue;
    while (holder.firstChild) target.appendChild(holder.firstChild);
    target.classList.add("plug-mounted");
    target.dataset.plugMounted = "1";
    pendingAnchors.delete(holder);
  }
}

/** 界面换了（换页、切分区），锚点容器是新的：把每处挂载重新摆一遍 */
export async function remountPlugins(): Promise<void> {
  adoptPendingAnchors();
  const plugins = new Map<string, PluginView>();
  for (const inst of instances.values()) {
    plugins.set(inst.id, { id: inst.id } as PluginView);
  }
  for (const [id, inst] of instances) {
    const view = plugins.get(id);
    if (!view) continue;
    for (const decl of inst.mounts) {
      if (decl.point === "*") continue;
      const el = document.querySelector<HTMLElement>(`[data-mount="${decl.point}"]`);
      if (!el) continue;
      if (el.dataset.plugMounted === "1") continue;
      await mountOne(view, inst, decl);
      el.dataset.plugMounted = "1";
    }
    for (const decl of inst.mounts) {
      if (decl.point !== "*") continue;
      if (inst.loose) continue;
      try {
        await decl.render(document.body, inst.host);
        inst.loose = true;
      } catch (e) {
        await fail(id, "mount", e);
      }
    }
  }
}

let watching = false;

/** 面板会整块换掉，锚点跟着消失：看住 DOM，出现新锚点就补挂一次 */
function watchMountPoints(): void {
  if (watching || typeof MutationObserver === "undefined") return;
  watching = true;
  let timer = 0;
  const observer = new MutationObserver(() => {
    if (timer) return;
    timer = window.setTimeout(() => {
      timer = 0;
      adoptPendingAnchors();
      const stale = document.querySelector('[data-mount]:not([data-plug-mounted="1"])');
      if (stale) void remountPlugins();
    }, 60);
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

export function pluginInstances(): string[] {
  return [...instances.keys()];
}
