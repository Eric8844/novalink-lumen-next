import { icon } from "./icons";

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export type DdItem =
  | { kind: "opt"; value: string; label: string }
  | { kind: "group"; label: string };

export interface DdConfig {
  /** 挂在隐藏原生 select 上的 data-act：旧逻辑照旧读它的值、听它的 change */
  act: string;
  items: DdItem[];
  value: string;
  id?: string;
  disabled?: boolean;
  hidden?: boolean;
  /** 额外类名，拼在 .sel 后面 */
  cls?: string;
  /** 收起状态下的文案，默认取选中项的 label */
  label?: string;
}

const isOpt = (i: DdItem): i is { kind: "opt"; value: string; label: string } => i.kind === "opt";

function popHtml(items: DdItem[], value: string): string {
  return items
    .map((i) => {
      if (i.kind === "group") return `<div class="dd-grp">${esc(i.label)}</div>`;
      const on = i.value === value;
      return `<button type="button" class="dd-opt${on ? " is-on" : ""}" role="option" aria-selected="${on}" data-act="dd-pick" data-value="${esc(i.value)}">${esc(i.label)}</button>`;
    })
    .join("");
}

function nativeHtml(items: DdItem[], value: string): string {
  let out = "";
  let open = false;
  for (const i of items) {
    if (i.kind === "group") {
      if (open) out += "</optgroup>";
      out += `<optgroup label="${esc(i.label)}">`;
      open = true;
      continue;
    }
    out += `<option value="${esc(i.value)}"${i.value === value ? " selected" : ""}>${esc(i.label)}</option>`;
  }
  if (open) out += "</optgroup>";
  return out;
}

/**
 * 自定义下拉：原生 select 藏起来继续当「值仓库」，看得见的是能带动画的按钮 + 浮层。
 * 这样数据处理一行不用改，视觉和动画跟全站一套。
 */
export function ddSelect(cfg: DdConfig): string {
  const first = cfg.items.find(isOpt);
  const current = cfg.items.find((i) => isOpt(i) && i.value === cfg.value) ?? first;
  const label = cfg.label ?? (current && isOpt(current) ? current.label : "");
  return `<div class="sel dd${cfg.cls ? ` ${cfg.cls}` : ""}" data-dd="${esc(cfg.act)}"${cfg.hidden ? " hidden" : ""}>
    <button type="button" class="dd-btn" data-act="dd-toggle" aria-haspopup="listbox" aria-expanded="false"${
      cfg.disabled ? " disabled" : ""
    }><span class="dd-label">${esc(label)}</span>${icon("chevronDown", 13)}</button>
    <div class="dd-pop" role="listbox">${popHtml(cfg.items, cfg.value)}</div>
    <select class="dd-src"${cfg.id ? ` id="${esc(cfg.id)}"` : ""} data-act="${esc(cfg.act)}"${
      cfg.disabled ? " disabled" : ""
    } hidden>${nativeHtml(cfg.items, cfg.value)}</select>
  </div>`;
}

/** 关掉所有（或某个 .dd 里的）浮层 */
export function closeDropdowns(scope: ParentNode = document): void {
  scope.querySelectorAll<HTMLElement>(".dd.is-open").forEach((dd) => {
    dd.classList.remove("is-open");
    dd.querySelector<HTMLElement>(".dd-btn")?.setAttribute("aria-expanded", "false");
  });
}

/** 让看得见的按钮跟隐藏 select 的值保持一致（重绘后、程序改值后都要调） */
export function syncDropdowns(scope: ParentNode = document): void {
  scope.querySelectorAll<HTMLElement>(".dd").forEach((dd) => {
    const src = dd.querySelector<HTMLSelectElement>("select.dd-src");
    const label = dd.querySelector<HTMLElement>(".dd-label");
    if (!src || !label) return;
    const opt = src.options[src.selectedIndex];
    const next = opt?.textContent ?? "";
    // 只在真的变了才写，写 DOM 会再触发一次观察者，别让它自己喂自己
    if (label.textContent !== next) label.textContent = next;
    dd.querySelectorAll<HTMLElement>(".dd-opt").forEach((b) => {
      const on = b.dataset.value === src.value;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", String(on));
    });
  });
}

/**
 * 记一下每条横向菜单的底板最后停在哪。
 * 切换分栏会整块重绘，新画出来的底板没有「上一次的位置」，不记这一笔就只能从静态位置滑进来。
 */
const inkMemo = new Map<string, { x: number; y: number; w: number; h: number }>();

function inkKey(box: HTMLElement): string {
  const labels = Array.from(box.children)
    .filter((c) => !c.classList.contains("tabs-ind"))
    .map((c) => c.textContent?.trim() ?? "")
    .join("|");
  return `${box.className.split(" ")[0]}#${labels}`;
}

/**
 * 横向菜单的滑块：跟左侧主菜单一样，切换时是「一块底板滑过去」而不是闪一下。
 * 每次重绘/切页后调一次，坐标从实际布局量。
 */
export function syncTabInk(scope: ParentNode = document): void {
  scope.querySelectorAll<HTMLElement>(".mtabs, .set-tabs, .plug-tabs").forEach((box) => {
    const on = Array.from(box.children).find((c) => c.classList.contains("is-on")) as HTMLElement | undefined;
    let ink = Array.from(box.children).find((c) => c.classList.contains("tabs-ind")) as HTMLElement | undefined;
    if (!on) {
      ink?.remove();
      return;
    }
    const b = box.getBoundingClientRect();
    const t = on.getBoundingClientRect();
    if (!b.width || !t.width) return; // 还没排到版，下一次观察器再对齐
    const target = { x: t.left - b.left, y: t.top - b.top, w: t.width, h: t.height };
    const key = inkKey(box);

    if (!ink) {
      ink = document.createElement("span");
      ink.className = "tabs-ind";
      // 刚建出来的底板先停在「上一块菜单停过的地方」，再滑到这次的目标：切换才有方向，而不是凭空从边上冒出来
      const from = inkMemo.get(key) ?? target;
      ink.style.transition = "none";
      ink.style.width = `${from.w}px`;
      ink.style.height = `${from.h}px`;
      ink.style.transform = `translate(${from.x}px, ${from.y}px)`;
      box.prepend(ink);
      // 让上一步的「旧位置」先落进一次排版，再打开过渡改到目标位置——同一帧里连着改是会被合并掉的
      void ink.offsetWidth;
      ink.style.transition = "";
    }
    ink.style.width = `${target.w}px`;
    ink.style.height = `${target.h}px`;
    ink.style.transform = `translate(${target.x}px, ${target.y}px)`;
    inkMemo.set(key, target);
  });
}

