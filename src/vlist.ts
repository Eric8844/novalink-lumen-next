/**
 * 长列表虚拟滚动。
 *
 * 九百多个版本整段铺进 DOM 会卡；这里只让「视口 + 上下少量缓冲」的行存在，
 * 并且**按卡片的身份复用节点**：滚一行就只加一个新节点、丢一个旧节点，
 * 其余节点原样留在 DOM 里。节点不动，就不会有整段重画带来的闪烁。
 *
 * 行进来不播任何入场动画 —— 加载中的等待交给骨架（见 styles.css 的骨架扫光），
 * 列表本身只管「到了就画出来」。
 */

export type VListSpec = {
  /** 总行数 */
  total: number;
  /** 量不到首行时先用这个值估高 */
  rowH?: number;
  /** 卡片身份（同一条数据在不同窗口里必须给出同一个值） */
  keyOf: (index: number) => string;
  /** 第 index 行的 html，必须只有一个根元素 */
  row: (index: number) => string;
  /** 行内容可能变了才换这个值；不变就不重写已有行的内容 */
  revision?: string | number;
};

type Mount = {
  host: HTMLElement;
  body: HTMLElement;
  top: HTMLElement;
  bottom: HTMLElement;
  scroll: HTMLElement;
  spec: VListSpec;
  from: number;
  to: number;
  rowH: number;
  /** 当前窗口里的节点，顺序与 from..to 对应 */
  nodes: HTMLElement[];
  /** 上一次滚动位置，用来看这次是往下还是往上 */
  lastTop: number;
  /** 1 = 往下滚，-1 = 往上滚，0 = 没动 */
  dir: 0 | 1 | -1;
  revision: string | number | undefined;
  first: boolean;
};

const mounts = new Map<HTMLElement, Mount>();
const scrolled = new WeakSet<HTMLElement>();
const lastFrom = new Map<string, number>();
const lastDir = new Map<string, number>();

const MIN_ROWS = 20;
/** 视口上方多留几行：往回滚时不用等重画 */
const BUFFER_ABOVE = 4;
/** 视口下方多留几行：滚一行就有新行在最底边出现 */
const EXTRA_BELOW = 4;
/** 行高量不出来时先按普通行估：行高 56 + 间距 2 */
const FALLBACK_ROW_H = 58;

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function measureRowH(mount: Mount): number {
  const kids = mount.body.children;
  if (kids.length >= 2) {
    const step = (kids[1] as HTMLElement).offsetTop - (kids[0] as HTMLElement).offsetTop;
    if (step > 0) return step;
  }
  const one = kids[0] as HTMLElement | undefined;
  if (one) {
    const h = one.getBoundingClientRect().height;
    if (h > 0) return h + 2;
  }
  return mount.spec.rowH ?? FALLBACK_ROW_H;
}

/** 从 html 里取出那一个根元素 */
function nodeFrom(html: string): HTMLElement | null {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  return tpl.content.firstElementChild as HTMLElement | null;
}

function clear(mount: Mount): void {
  mount.body.innerHTML = "";
  mount.nodes = [];
  mount.top.style.height = "0px";
  mount.bottom.style.height = "0px";
  mount.from = 0;
  mount.to = 0;
}

function paint(mount: Mount, opts: { force?: boolean; first?: boolean } = {}): void {
  const { spec, host, body, top, bottom } = mount;
  const total = Math.max(0, spec.total);
  if (total === 0) {
    clear(mount);
    return;
  }

  const rowH = mount.rowH > 0 ? mount.rowH : (spec.rowH ?? FALLBACK_ROW_H);
  const viewH = mount.scroll.clientHeight || 600;
  const viewRows = Math.ceil(viewH / rowH);
  const need = Math.min(total, Math.max(MIN_ROWS, viewRows + BUFFER_ABOVE + EXTRA_BELOW));

  // 列表顶部在滚动内容里的位置：分栏的 chips 会把整块往下推
  const hostTop = host.getBoundingClientRect().top - mount.scroll.getBoundingClientRect().top + mount.scroll.scrollTop;
  const delta = mount.scroll.scrollTop - hostTop;
  const want = delta <= 0 ? 0 : Math.floor(delta / rowH) - BUFFER_ABOVE;
  const from = clamp(want, 0, Math.max(0, total - need));
  const to = Math.min(total, from + need);

  const sameRange = from === mount.from && to === mount.to;
  const sameRev = spec.revision === undefined || spec.revision === mount.revision;
  if (!opts.force && sameRange && sameRev && mount.nodes.length === to - from) return;

  // 先把旧节点按身份收好：还在新窗口里的那些原样留着，不重建
  const keep = new Map<string, HTMLElement>();
  for (let i = 0; i < mount.nodes.length; i += 1) {
    const key = mount.nodes[i].dataset.key;
    if (key) keep.set(key, mount.nodes[i]);
  }

  const next: HTMLElement[] = [];
  for (let pos = 0; pos < to - from; pos += 1) {
    const index = from + pos;
    const key = spec.keyOf(index);
    let el = keep.get(key);
    if (el) {
      keep.delete(key);
      // 同一条数据换了位置（筛选变化）或内容变了时，整行换掉；行本身不能当容器重写
      if (el.dataset.index !== String(index) || !sameRev) {
        const made = nodeFrom(spec.row(index));
        if (made) {
          made.dataset.key = key;
          made.dataset.index = String(index);
          if (el.parentNode) el.parentNode.replaceChild(made, el);
          el = made;
        }
      }
    } else {
      const made = nodeFrom(spec.row(index));
      if (!made) continue;
      el = made;
      el.dataset.key = key;
      el.dataset.index = String(index);
    }
    next.push(el);
  }

  // 顺序对不上就挪一下（滚一行时通常只动一两次）
  next.forEach((el, pos) => {
    const cur = body.children[pos];
    if (cur !== el) body.insertBefore(el, cur ?? null);
  });
  while (body.children.length > next.length) body.lastElementChild?.remove();

  mount.nodes = next;
  mount.from = from;
  mount.to = to;
  mount.rowH = measureRowH(mount);
  mount.revision = spec.revision;

  const listKey = host.dataset.vlist ?? "";
  lastFrom.set(listKey, from);
  lastDir.set(listKey, mount.dir);
  top.style.height = `${from * mount.rowH}px`;
  bottom.style.height = `${(total - to) * mount.rowH}px`;
}

function onScroll(mount: Mount): void {
  if (!mount.host.isConnected) {
    mounts.delete(mount.host);
    return;
  }
  const top = mount.scroll.scrollTop;
  const dy = top - mount.lastTop;
  if (dy !== 0) {
    mount.dir = dy > 0 ? 1 : -1;
    mount.lastTop = top;
  }
  paint(mount);
}

/**
 * 把一个空壳列表接上滚动窗口。视图那边只需要产出
 * `<div data-vlist><div data-vtop></div><div data-vbody></div><div data-vbot></div></div>`，
 * 行内容交给 `spec.row`。同一个空壳重复挂载会直接换 spec 复用，不会叠监听。
 */
export function mountVList(host: HTMLElement, scroll: HTMLElement, spec: VListSpec): void {
  const body = host.querySelector<HTMLElement>("[data-vbody]");
  const top = host.querySelector<HTMLElement>("[data-vtop]");
  const bottom = host.querySelector<HTMLElement>("[data-vbot]");
  if (!body || !top || !bottom) return;

  const existing = mounts.get(host);
  if (existing) {
    const wasFirst = existing.first;
    existing.spec = spec;
    existing.first = false;
    paint(existing, { force: wasFirst, first: wasFirst });
    return;
  }

  const mount: Mount = {
    host,
    body,
    top,
    bottom,
    scroll,
    spec,
    from: -1,
    to: -1,
    rowH: spec.rowH ?? 0,
    nodes: [],
    lastTop: scroll.scrollTop,
    dir: 1,
    revision: undefined,
    first: true,
  };
  mounts.set(host, mount);

  if (!scrolled.has(scroll)) {
    scrolled.add(scroll);
    let raf = 0;
    scroll.addEventListener(
      "scroll",
      () => {
        if (raf) return;
        raf = window.requestAnimationFrame(() => {
          raf = 0;
          for (const m of mounts.values()) {
            if (m.scroll === scroll) onScroll(m);
          }
        });
      },
      { passive: true },
    );
  }

  // 先用估值铺满一屏（此时首行已存在），再量出真行高把占位补齐
  paint(mount, { force: true, first: true });
  const guess = mount.rowH;
  mount.rowH = measureRowH(mount);
  if (mount.rowH !== guess) {
    top.style.height = `${mount.from * mount.rowH}px`;
    bottom.style.height = `${(spec.total - mount.to) * mount.rowH}px`;
  }
  mount.first = false;
}

/** 某个列表当前窗口的起始行（自检用） */
export function vlistStart(key: string): number | null {
  return lastFrom.get(key) ?? null;
}

/** 最近一次滚动方向：1 往下，-1 往上（自检用） */
export function vlistDirection(key: string): number {
  return lastDir.get(key) ?? 0;
}
