import { icon, novaMark } from "./icons";
import { ddSelect, type DdItem } from "./dropdown";
import { renderMarkdown } from "./viewer";
import {
  fmtAgo,
  fmtBytes,
  RES_FOLDER,
  RES_LABEL,
  type ResBrowser,
  type ResDetail,
  type ResKind,
  type ResVersion,
  type SearchItem,
} from "./data";

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const KINDS: ResKind[] = ["mod", "resourcepack", "shader"];

/** 卡片上标来源平台用；同时出现在两个平台就并排两个 */
export const PLATFORM_LABEL: Record<string, string> = {
  modrinth: "Modrinth",
  curseforge: "CurseForge",
};

const LOADERS: { id: string; label: string }[] = [
  { id: "all", label: "全部加载器" },
  { id: "fabric", label: "Fabric" },
  { id: "quilt", label: "Quilt" },
  { id: "forge", label: "Forge" },
  { id: "neoforge", label: "NeoForge" },
];

/** 版本筛选里给的常用项；主页选中的版本会排在最前 */
const VERSIONS = ["1.21.4", "1.21.1", "1.20.6", "1.20.1", "1.19.2", "1.18.2"];

/** 分类 slug → 中文名（资源站返回英文，界面上用中文） */
/** 加载器那几家的名字要写成正经的样子，其余分类照表翻 */
const LOADER_LABEL: Record<string, string> = {
  fabric: "Fabric",
  forge: "Forge",
  neoforge: "NeoForge",
  quilt: "Quilt",
  bukkit: "Bukkit",
  paper: "Paper",
  purpur: "Purpur",
  spigot: "Spigot",
  datapack: "数据包",
};

function labelOf(tag: string): string {
  // 资源站给的分类是英文小写或整句（map and information），翻不出来的就返回空串、界面上直接不显示
  return LOADER_LABEL[tag] ?? TAG_LABEL[tag] ?? PHRASE_LABEL[tag.toLowerCase()] ?? "";
}
export const TAG_LABEL: Record<string, string> = {
  optimization: "优化",
  technology: "科技",
  adventure: "冒险",
  decoration: "装饰",
  utility: "辅助",
  rendering: "渲染",
  worldgen: "地形",
  library: "前置",
  storage: "存储",
  equipment: "装备",
  food: "食物",
  magic: "魔法",
  management: "管理",
  mobs: "生物",
  transportation: "交通",
  economy: "经济",
  "game-mechanics": "机制",
  social: "社交",
  minigame: "小游戏",
  "16x": "16x",
  "32x": "32x",
  "64x": "64x",
  "128x": "128x",
  "256x": "256x",
  realistic: "写实",
  cartoon: "卡通",
  fantasy: "幻想",
  performance: "性能",
  screenshot: "截图",
  ui: "界面",
  shaders: "光影",
  atmosphere: "氛围",
  bloom: "泛光",
  "colored-lighting": "彩色光照",
  foliage: "植被",
  "low-end": "低配",
  "path-tracing": "光追",
  pbr: "PBR",
  reflections: "反射",
  semiclassic: "半写实",
  shadows: "阴影",
  simplistic: "简约",
  themed: "主题",
  tweaks: "微调",
  vanilla: "原版风",
  "vanilla-like": "原版风",
  fonts: "字体",
  models: "模型",
};

/** CurseForge 的分类是整句，这里把常见的几句对上中文 */
const PHRASE_LABEL: Record<string, string> = {
  "map and information": "地图信息",
  "api and library": "前置库",
  miscellaneous: "杂项",
  "armor, tools, and weapons": "装备",
  "world gen": "地形",
  "adventure and rpg": "冒险",
  "server utility": "服务器",
  "cosmetic, decorative": "装饰",
  "magic and tech": "魔法科技",
  "player transport": "交通",
  "food and drink": "食物",
  "mobs and creatures": "生物",
  "technology and machinery": "科技",
  "energy and fluid": "能源",
  "storage and item": "存储",
  "game mechanics": "机制",
  "space and gravity": "重力",
};

/** 类型标签：按资源种类给几组常见的分类 */
const TAGS: Record<ResKind, { id: string; label: string }[]> = {
  mod: [
    { id: "all", label: "全部类型" },
    { id: "optimization", label: "优化" },
    { id: "technology", label: "科技" },
    { id: "adventure", label: "冒险" },
    { id: "decoration", label: "装饰" },
    { id: "utility", label: "辅助" },
  ],
  resourcepack: [
    { id: "all", label: "全部类型" },
    { id: "16x", label: "16x" },
    { id: "32x", label: "32x" },
    { id: "64x", label: "64x" },
    { id: "realistic", label: "写实" },
    { id: "cartoon", label: "卡通" },
  ],
  shader: [
    { id: "all", label: "全部类型" },
    { id: "realistic", label: "写实" },
    { id: "fantasy", label: "幻想" },
    { id: "cartoon", label: "卡通" },
    { id: "performance", label: "性能" },
  ],
  modpack: [
    { id: "all", label: "全部类型" },
    { id: "adventure", label: "冒险" },
    { id: "combat", label: "战斗" },
    { id: "magic", label: "魔法" },
    { id: "technology", label: "科技" },
    { id: "optimization", label: "优化" },
    { id: "quests", label: "任务" },
    { id: "lightweight", label: "轻量" },
    { id: "multiplayer", label: "多人" },
  ],
};

const KIND_SUB: Record<ResKind, string> = {
  mod: "模组 · 选好版本和加载器，下载后会落到游戏目录的 mods 里",
  resourcepack: "材质包 · 下载后放进资源包文件夹，进游戏就能选",
  shader: "光影 · 需要游戏里装好光影前置，再放到 shaderpacks 里",
  modpack: "整合包 · 装好就是一个能直接玩的版本，模组、配置和地图都在里面",
};

function versionItems(s: ResBrowser): DdItem[] {
  const home = s.homeVersion;
  const known = s.gameVersions ?? [];
  const releases = known.filter((v) => v.type === "release").map((v) => v.id);
  const snaps = known.filter((v) => v.type !== "release").map((v) => v.id);
  const base = releases.length ? releases : VERSIONS;
  const inBase = new Set(base);
  const releaseList = [...new Set([home, ...base].filter(Boolean))];
  const snapList = [...new Set([...snaps, home].filter((v) => v && !inBase.has(v)))];
  const one = (v: string): DdItem => ({ kind: "opt", value: v, label: v === home ? `${v} · 当前版本` : v });
  const head: DdItem = { kind: "opt", value: "", label: "全部版本" };
  if (!snapList.length) return [head, ...releaseList.map(one)];
  // 正式版和预览版分组：老玩家想翻某个快照时不用在几百条里找
  return [
    head,
    { kind: "group", label: "正式版" },
    ...releaseList.map(one),
    { kind: "group", label: "预览版" },
    ...snapList.map(one),
  ];
}

/* ---------------- 页面：下载 ---------------- */

export function dlTabs(s: { dlTab: ResKind | "game" }): string {
  const one = (id: ResKind | "game", label: string) =>
    `<button class="mtab${s.dlTab === id ? " is-on" : ""}" data-act="dl-tab" data-tab="${id}">${label}</button>`;
  return `<div class="mtabs">${one("game", "游戏版本")}${one("mod", "模组")}${one("resourcepack", "材质包")}${one("shader", "光影")}${one("modpack", "整合包")}</div>`;
}

export function resFilters(s: ResBrowser): string {
  const tags = TAGS[s.kind]
    .map((t) => `<button class="chip${s.category === t.id ? " is-on" : ""}" data-act="res-tag" data-tag="${t.id}">${t.label}</button>`)
    .join("");
  // 整合包不按游戏版本分类：一个包自己就绑着版本，再拿版本去筛只剩几条，
  // 这里干脆不渲染那两个下拉，只留类型，让人按「想玩什么样的包」挑。
  const pack = s.kind === "modpack";
  const versionSel = pack
    ? ""
    : ddSelect({ act: "res-game", items: versionItems(s), value: s.gameVersion ?? "" });
  const loaderSel =
    s.kind !== "mod"
      ? ""
      : ddSelect({
          act: "res-loader",
          items: LOADERS.map((l) => ({ kind: "opt", value: l.id, label: l.label })),
          value: s.loader,
        });
  return `
  <div class="res-filters">
    ${versionSel}
    ${loaderSel}
    <div class="chips res-tags${pack ? " is-lead" : ""}">${tags}</div>
  </div>
  ${s.fallback ? `<p class="res-note">${esc(s.homeVersion)} 这个版本还没有人传资源，先给你看全部版本。</p>` : ""}`;
}

export function resGrid(s: ResBrowser): string {
  if (s.error) {
    return `<div class="empty empty-sm" data-block="res-grid">${icon("alert", 22)}<h2>资源没有拿到</h2><p>${esc(s.error)}</p>
      <div class="empty-acts"><button class="btn" data-act="res-reload">再试一次</button></div></div>`;
  }
  if (!s.items) {
    return `<div class="rcards" data-block="res-grid">${skelCards(6)}</div>`;
  }
  if (s.items.length === 0) {
    return `<div class="empty empty-sm" data-block="res-grid">${novaMark(38)}<h2>这里没有符合条件的资源</h2><p>把版本或类型放宽一点再找找。</p></div>`;
  }
  const more = s.loadingMore ? 2 : 0;
  // 列表就是一条干净的列表：推荐只是排在前面，不再单独开一段
  const cards = s.items.map((it) => resCard(it)).join("");
  const foot = s.loadingMore
    ? `<div class="res-more"><span class="res-more-note">正在加载下一批…</span></div>`
    : s.done
      ? `<div class="res-more"><span class="res-more-note" data-slot="done">已经到底了，没有更多了</span></div>`
      : `<div class="res-more"><button class="btn" data-act="res-more">${icon("chevronDown", 15)}加载更多</button></div>`;
  return `<div class="rcards" data-block="res-grid">${cards}${skelCards(more)}</div>${foot}`;
}

/** 卡片骨架：取下一批时先占位，别让列表「空一下再跳」 */
function skelCards(n: number): string {
  return Array.from({ length: n }, () => `<div class="rcard rcard-skel"><span class="rcard-ic"></span><span class="rcard-lines"><i></i><i></i><i></i></span></div>`).join("");
}

/** 平台标识：一个来源只写一个，两个都有就连着写两个 */
export function sourceTags(sources: string[] | undefined): string {
  const list = sources ?? [];
  if (list.length === 0) return "";
  return list
    .map((s) => `<span class="rsrc rsrc-${esc(s)}" title="${s === "curseforge" ? "CurseForge" : "Modrinth"}">${esc(PLATFORM_LABEL[s] ?? s)}</span>`)
    .join("");
}

function resCard(item: SearchItem): string {
  const { id, title, description: desc, iconUrl, downloads, categories, author } = item;
  const letter = title.trim().charAt(0).toUpperCase() || "?";
  const art = iconUrl
    ? `<img src="${esc(iconUrl)}" alt="" loading="lazy" onerror="this.replaceWith(document.createTextNode('${esc(letter)}'))" />`
    : `<span>${esc(letter)}</span>`;
  // 来源标已经占位，类型标签就让一个，免得一行挤成两行
  const tags = categories
    .slice(0, item.sources && item.sources.length > 1 ? 1 : 2)
    .map((c) => labelOf(c)).filter(Boolean).map((c) => `<span class="rtag">${esc(c)}</span>`)
    .join("");
  const platforms = sourceTags(item.sources);
  return `
  <article class="rcard" data-act="open-res" data-id="${esc(id)}" tabindex="0" role="button">
    <div class="rcard-ic">${art}</div>
    <div class="rcard-main">
      <h3 class="rcard-title">${esc(title)}${item.titleZh ? `<small class="rcard-zh" data-slot="zh">${esc(item.titleZh)}</small>` : `<small class="rcard-zh" data-slot="zh" hidden></small>`}</h3>
      <p class="rcard-desc">${esc(brief(desc))}</p>
      <div class="rcard-meta">
        <span class="rmeta-n">${icon("download", 12)}${fmtCount(downloads)}</span>
        ${platforms}
        ${tags}
        ${author ? `<span class="rmeta-by">${esc(author)}</span>` : ""}
      </div>
      <span class="rcard-more">${icon("chevronDown", 12)}展开详细</span>
    </div>
  </article>`;
}

/** 卡片上只放一句：全文和图片都在点开之后才取，列表才不会越滚越慢 */
function brief(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "点开看详细说明";
  return flat.length > 84 ? flat.slice(0, 84).trim() + "…" : flat;
}

function fmtCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

/* ---------------- 资源详情浮层 ---------------- */

export function resSheetShell(s: ResDetail | null): string {
  if (!s) return "";
  return `<div class="res-scrim" data-act="close-res"></div>
  <aside class="res-sheet" data-res-id="${esc(s.id)}">
    ${resSheetInner(s)}
  </aside>`;
}

/** 每个块函数只产出内部内容：data-block 的外层由这里提供，patchBlocks 才不会一层套一层 */
function resSheetInner(s: ResDetail): string {
  return `<div class="res-head-in" data-block="head">${resHead(s)}</div>
  <div class="res-middle">
    <div class="res-gallery" data-block="gallery">${resGallery(s)}</div>
    <div class="res-desc" data-block="desc">${resDesc(s)}</div>
  </div>
  <div class="res-vers" data-block="versions">${resVersions(s)}</div>
  <div class="res-foot-in" data-block="foot">${resFoot(s)}</div>`;
}

export function resSheetBlocks(s: ResDetail | null): Record<"head" | "gallery" | "desc" | "versions" | "foot", string> | null {
  if (!s) return null;
  return {
    head: resHead(s),
    gallery: resGallery(s),
    desc: resDesc(s),
    versions: resVersions(s),
    foot: resFoot(s),
  };
}

function resHead(s: ResDetail): string {
  const d = s.detail;
  const title = d?.title ?? s.item?.title ?? s.id;
  const by = d?.author ?? s.item?.author ?? "";
  const dl = d?.downloads ?? s.item?.downloads ?? 0;
  const letter = title.trim().charAt(0).toUpperCase() || "?";
  const art = d?.iconUrl
    ? `<img src="${esc(d.iconUrl)}" alt="" />`
    : `<span>${esc(letter)}</span>`;
  return `<div class="res-ic">${art}</div>
    <div class="res-head-text">
      <h2>${esc(title)}</h2>
      <p>${by ? `by ${esc(by)} · ` : ""}${fmtCount(dl)} 次下载${s.detail ? ` · ${esc(RES_LABEL[kindOf(s)])}` : ""}</p>
      <div class="res-plats">${sourceTags(d?.sources ?? s.item?.sources)}</div>
    </div>
    <button class="icon-btn" data-act="close-res" title="关闭">${icon("close", 16)}</button>`;
}

function kindOf(s: ResDetail): ResKind {
  return s.kind;
}

function resGallery(s: ResDetail): string {
  const shots = s.detail?.gallery ?? [];
  if (!s.detail) {
    return `<div class="gshot is-skel"></div><div class="gshot is-skel"></div>`;
  }
  if (shots.length === 0) {
    return `<div class="gshot is-empty">${novaMark(28)}</div>`;
  }
  return `${shots
    .slice(0, 4)
    .map(
      (g, i) =>
        `<button class="gshot${i === 0 ? " is-main" : ""}" data-act="open-shot" data-index="${i}" title="${esc(g.title || "看看大图")}">
          <img src="${esc(g.url)}" alt="${esc(g.title)}" loading="lazy" />
        </button>`,
    )
    .join("")}`;
}

/** 把 Markdown 压成一段「最基础的介绍」：去掉标记、只留开头，展开后再给全文 */
function introOf(md: string): string {
  const plain = md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/[*_>`~]/g, "")
    .replace(/^\s*[-+]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= 180) return plain;
  const cut = plain.slice(0, 180);
  const stop = Math.max(cut.lastIndexOf("。"), cut.lastIndexOf(". "), cut.lastIndexOf("！"), cut.lastIndexOf("？"));
  return `${stop > 60 ? cut.slice(0, stop + 1) : cut}…`;
}

function resDesc(s: ResDetail): string {
  // 详情都没拿到、还带着错：别一直摆骨架，把原因说出来
  if (!s.detail) {
    if (s.error && s.versions) return `<div class="res-none"><p>${esc(s.error)}</p></div>`;
    return `<p class="skel-line"></p><p class="skel-line"></p>`;
  }
  const label = s.translating ? "正在翻译…" : s.descZh ? "看原文" : "翻译成中文";
  const act = s.translating ? "" : ` data-act="translate-desc"`;
  const md = s.descZh ?? s.detailMd;
  const head = `<div class="res-desc-head"><span>简介</span><button class="btn btn-xs"${act}${s.translating ? " disabled" : ""}>${icon("globe", 13)}${label}</button></div>`;
  // 默认只给一句最基础的介绍；要看全文得点「展开全部」，那时才把整篇 Markdown 渲染出来
  if (!s.descOpen) {
    const intro = introOf(md);
    return `${head}
    <div class="res-desc-body is-intro"><p>${esc(intro)}</p>
      <button class="btn btn-xs res-desc-more" data-act="desc-open">${icon("chevronDown", 13)}展开全部</button>
    </div>`;
  }
  const body = s.descZh ? renderMarkdown(s.descZh) : s.detailHtml;
  return `${head}
    <div class="res-desc-body">${body}
      <button class="btn btn-xs res-desc-more" data-act="desc-close">${icon("chevronUp", 13)}收起</button>
    </div>`;
}

const blame = (source: string): string => (source === "curseforge" ? "CurseForge" : "Modrinth");

/** 版本按「来源 + 游戏版本」归并：同一版本号不再因为条目顺序不同裂成好几组 */
function versionGroups(s: ResDetail): { source: string; key: string; label: string; rows: ResVersion[] }[] {
  const map = new Map<string, { source: string; key: string; label: string; rows: ResVersion[] }>();
  for (const v of s.versions ?? []) {
    const source = v.source ?? "modrinth";
    const label = v.gameVersions[0] ?? "—";
    const key = `${source}::${label}`;
    const hit = map.get(key);
    if (hit) hit.rows.push(v);
    else map.set(key, { source, key, label, rows: [v] });
  }
  return [...map.values()];
}

function groupHtml(s: ResDetail, g: { key: string; label: string; rows: ResVersion[] }, single: boolean): string {
  const open = single || s.openGroups.includes(g.key);
  // 推荐那一行已经被钉到列表顶上，组里只数剩下的
  const rest = g.rows.filter((v) => v.id !== s.recommendedId);
  const rec = g.rows.some((v) => v.id === s.recommendedId);
  const head = single
    ? ""
    : `<button class="vgroup${open ? " is-open" : ""}" data-act="toggle-vgroup" data-group="${esc(g.key)}">
        <span class="vgroup-ic">${icon("chevronDown", 13)}</span>
        <span class="vgroup-name">${esc(g.label)}</span>
        <span class="vgroup-n">${rest.length} 个版本</span>
        ${rec ? `<span class="vrec">推荐</span>` : ""}
      </button>`;
  // 收起的组先不铺行：一个模组上千个版本时全铺进 DOM 会卡
  const body = open ? rest.map((v) => vrow(v, s)).join("") : "";
  return `<div class="vgroup-wrap${open ? " is-open" : ""}">${head}<div class="vgroup-body" data-group="${esc(g.key)}">${body}</div></div>`;
}

function resVersions(s: ResDetail): string {
  // 详情都没拿到：原因已经写在上面的简介块里了，这里别再空转
  if (!s.detail) return "";
  if (s.versionError) {
    return `<div class="res-none"><p>${esc(s.versionError)}</p>
      <button class="btn btn-sm" data-act="load-all-versions">${icon("refresh", 14)}再试一次</button></div>`;
  }
  if (!s.versions) {
    return Array.from({ length: 3 }, () => `<div class="vrow vrow-skel"></div>`).join("");
  }
  if (s.versions.length === 0) {
    // 只有真的按某个版本筛过，才谈得上「没有 26.2 的文件」；
    // 「全部版本」下面一份都没取到，说明这个资源自己就没有文件，
    // 这时候还报一个版本号只会让人以为筛错了。
    const label = RES_LABEL[s.kind] ?? "资源";
    if (!s.versionHint) {
      return `<div class="res-none"><p>这个${esc(label)}还没有放出任何文件。</p>
        <button class="btn btn-sm" data-act="load-all-versions">${icon("refresh", 14)}再问一次</button></div>`;
    }
    return `<div class="res-none"><p>这个${esc(label)}还没有 ${esc(s.versionHint)} 的文件。</p>
      <button class="btn btn-sm" data-act="load-all-versions">${icon("refresh", 14)}看看全部版本</button></div>`;
  }
  const groups = versionGroups(s);
  // 推荐的那一版单独顶在最上面：剩下的分组只数它自己有的行
  const pin = s.versions.find((v) => v.id === s.recommendedId) ?? null;
  const restRows = (rows: ResVersion[]): ResVersion[] =>
    pin ? rows.filter((v) => v.id !== pin.id) : rows;
  const counts = new Map<string, number>();
  for (const g of groups) {
    const n = restRows(g.rows).length;
    counts.set(g.key, n);
    // 一个组里只剩推荐那一行的话，组本身就不该再出现
    if (n === 0) g.rows = [];
  }
  const shown = groups.filter((g) => g.rows.length > 0);
  const sources = [...new Set(shown.map((g) => g.source))];
  const singleGroup = shown.length === 1;
  const pinHtml = pin
    ? `<div class="vpin">
        <div class="vpin-head">${icon("pin", 12)}按你当前在玩的版本挑的一版</div>
        ${vrow(pin, s, true)}
      </div>`
    : "";
  // 两个源都有时，下载列表按来源分成两段，各自折叠；只有一个源就照旧平铺
  const body =
    sources.length > 1
      ? sources
          .map((src) => {
            const mine = shown.filter((g) => g.source === src);
            return `<section class="vsrc-sec">
              <div class="vsrc-head"><span class="rsrc rsrc-${esc(src)}">${esc(blame(src))}</span><span class="vsrc-n">${mine.reduce((n, g) => n + (counts.get(g.key) ?? 0), 0)} 个版本</span></div>
              ${mine.map((g) => groupHtml(s, g, mine.length === 1)).join("")}
            </section>`;
          })
          .join("")
      : shown.map((g) => groupHtml(s, g, singleGroup)).join("");
  // 前置放在版本清单上面，推荐的那一版紧跟其后：先看清要哪些前置，再决定装哪一版
  return `${depsBlock(s)}${pinHtml}${body}`;
}

/** 选中（或推荐）的那份文件需要哪些前置：能解析出名字的才列，点一下跳到那个模组 */
function depsBlock(s: ResDetail): string {
  const sel = s.versions?.find((v) => v.id === s.selectedVersion) ?? s.versions?.find((v) => v.id === s.recommendedId) ?? null;
  const deps = (sel?.deps ?? []).filter((d) => d.title || d.id);
  if (deps.length === 0) return "";
  // 整合包里的这些依赖是包自己带的组件，不是要去别处补的前置：说法得跟着变
  const pack = s.kind === "modpack";
  const cards = deps
    .map((d) => {
      const letter = (d.title || "?").trim().charAt(0).toUpperCase();
      const art = d.iconUrl
        ? `<img src="${esc(d.iconUrl)}" alt="" loading="lazy" />`
        : `<span>${esc(letter)}</span>`;
      const kind =
        d.kind === "optional" ? "可选" : d.kind === "incompatible" ? "冲突" : pack ? "包含" : "必需";
      return `<button class="dep" data-act="open-dep" data-id="${esc(d.id)}">
        <span class="dep-ic">${art}</span>
        <span class="dep-name">${esc(d.title || d.id)}</span>
        <span class="dep-kind dep-${esc(d.kind || "required")}">${kind}</span>
      </button>`;
    })
    .join("");
  const head = pack ? "这个整合包里带的组件" : "这份文件需要的前置";
  return `<div class="deps"><p class="deps-head">${icon("layers", 13)}${head}</p><div class="dep-list">${cards}</div></div>`;
}

/** 展开某个分组时才生成它的行内容（懒加载，避免一次铺上千行） */
export function groupRowsHtml(s: ResDetail, key: string): string {
  if (!s.versions) return "";
  return s.versions
    .filter((v) => v.id !== s.recommendedId)
    .filter((v) => `${v.source ?? "modrinth"}::${v.gameVersions[0] ?? "—"}` === key)
    .map((v) => vrow(v, s))
    .join("");
}
function vrow(v: ResVersion, s: ResDetail, hideRec = false): string {
  const loader = v.loaders[0] ?? "通用";
  const size = v.file ? fmtBytes(v.file.size) : "—";
  const when = v.datePublished ? fmtAgo(Date.parse(v.datePublished)) : "";
  const rec = s.recommendedId === v.id;
  const recWhy = `按你当前在玩的版本挑的：${loader}`;
  const on = s.selectedVersion === v.id;
  // 整合包装成一份新版本，普通的模组/材质包才是"下载到目录"
  const action =
    s.kind === "modpack"
      ? `<button class="btn btn-xs btn-primary" data-act="pack-install" data-version="${esc(v.id)}" data-project="${esc(
          s.id,
        )}">装成版本</button>`
      : `<button class="btn btn-xs btn-primary" data-act="download-res" data-version="${esc(v.id)}">下载</button>`;
  return `<div class="vrow${on ? " is-on" : ""}${rec ? " is-rec" : ""}" data-act="pick-res-version" data-version="${esc(v.id)}">
    <span class="vrow-name">${esc(v.versionNumber)}<span class="vrow-tag">${esc(loader)}</span>${rec && !hideRec ? `<span class="vrec" title="${esc(recWhy)}">推荐</span>` : ""}</span>
    <span class="vrow-meta">${size} · ${when}</span>
    ${action}
  </div>`;
}

function resFoot(s: ResDetail): string {
  const sel = s.versions?.find((v) => v.id === s.selectedVersion) ?? s.versions?.find((v) => v.id === s.recommendedId) ?? null;
  const folder = RES_FOLDER[s.kind];
  const label = sel ? `${sel.file?.filename ?? sel.versionNumber}` : "";
  if (s.kind === "modpack") {
    return `<p class="res-note">会把这个包装成一份能直接玩的版本：游戏、加载器、里面的模组和配置一起备好。</p>
      <button class="btn btn-primary" data-act="pack-install" data-version="${esc(sel?.id ?? "")}" data-project="${esc(s.id)}"${
      sel ? "" : " disabled"
    }>${icon("package", 15)}${sel ? "装成一份新版本" : "先选一个版本"}</button>`;
  }
  return `<p class="res-note">下载会问你要放哪儿，默认落在游戏目录的 <code>${folder}</code> 里。</p>
    <button class="btn btn-primary" data-act="download-res"${sel ? "" : " disabled"}>${icon("download", 15)}${sel ? `下载 ${esc(label)}` : "先选一个版本"}</button>`;
}

/** 询问框：下载前的提醒，样式跟启动器其它地方一致 */
export function askHtml(ask: { title: string; lines: string[]; confirm: string; cancel?: string } | null): string {
  if (!ask) return "";
  return `<div class="ask-scrim" data-act="ask-cancel"></div>
  <div class="ask" role="dialog" aria-modal="true">
    <div class="ask-ic">${icon("alert", 20)}</div>
    <h2>${esc(ask.title)}</h2>
    ${ask.lines.map((l) => `<p>${esc(l)}</p>`).join("")}
    <div class="ask-acts">
      <button class="btn" data-act="ask-cancel">${esc(ask.cancel ?? "先不下载")}</button>
      <button class="btn btn-primary" data-act="ask-ok">${esc(ask.confirm)}</button>
    </div>
  </div>`;
}