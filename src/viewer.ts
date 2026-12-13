/**
 * 图片查看器 + 极简 Markdown 渲染。
 *
 * 这里刻意只做「产出 HTML / 绑定已插入的 DOM」两件事：
 * 调用方决定何时重画，模块自己不持有状态，也不改别人的节点。
 */

export interface ViewerImage {
  url: string;
  title?: string;
}

/* ------------------------------------------------------------------ */
/* 小工具                                                              */
/* ------------------------------------------------------------------ */

const CLOSE_ICON = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;

const PREV_ICON = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M11.2 3.8L5.9 9l5.3 5.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const NEXT_ICON = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M6.8 3.8L12.1 9l-5.3 5.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const MARKDOWN_LIMIT = 20000;
const MARKDOWN_NOTICE = `<p class="md-more">内容较长，已省略一部分。</p>`;
/** 极端大文本先砍一刀，避免为根本显示不完的内容做全量解析 */
const MARKDOWN_SOURCE_LIMIT = 400000;

/**
 * 资源站的简介常把 HTML 与 Markdown 混着写（`<center><img …></center>`、注释、`<br>`）。
 * 直接当纯文本输出就会露出标签名。这里只把那点 HTML 折成等价的 Markdown，
 * 真正渲染时仍然先做转义，不会让任何标签跑进页面。
 */
function cleanHtmlMarkdown(md: string): string {
  let text = md.replace(/<!--[\s\S]*?-->/g, "");
  // CurseForge 那边的正文是把一整段 HTML 再转义一遍存下来的（&lt;center&gt;…），
  // 不先还原就会把标签当文字露出来 —— 判断依据是「转义尖括号很多、真标签几乎没有」
  const escapedTags = (text.match(/&lt;\/?[a-z]/gi) ?? []).length;
  const realTags = (text.match(/<[a-z][a-z0-9]*[\s/>]/gi) ?? []).length;
  if (escapedTags >= 3 && escapedTags > realTags) {
    text = text
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#0?39;/g, "'")
      .replace(/&nbsp;/gi, " ")
      .replace(/&#0?160;/g, " ")
      .replace(/&amp;/gi, "&");
  }
  text = text.replace(/<img\b[^>]*>/gi, (tag: string) => {
    const src = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(tag);
    const url = (src?.[1] ?? src?.[2] ?? src?.[3] ?? "").trim();
    // 只放行 http(s) 与图片 data URL：预览用的是本地生成的 data 图，正文里出现的其它协议一律丢弃
    if (!/^https?:\/\//i.test(url) && !/^data:image\//i.test(url)) return "";
    const alt = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(tag);
    const label = (alt?.[1] ?? alt?.[2] ?? alt?.[3] ?? "").trim();
    return `\n![${label}](${url})\n`;
  });
  text = text.replace(
    /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))[^>]*>([\s\S]*?)<\/a>/gi,
    (_all: string, a?: string, b?: string, c?: string, inner?: string) => {
      const url = (a ?? b ?? c ?? "").trim();
      const label = String(inner ?? "").replace(/<[^>]*>/g, "").trim();
      return /^https?:\/\//i.test(url) ? `[${label || url}](${url})` : label;
    },
  );
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<(\/?)(?:b|strong)\s*>/gi, "**");
  text = text.replace(/<(\/?)(?:i|em)\s*>/gi, "*");
  // 版面类标签本身没有意义，去掉标签、留下里面的文字
  text = text.replace(
    /<\/?(?:center|p|div|span|small|big|u|s|sub|sup|h[1-6]|details|summary|table|thead|tbody|tr|td|th|ul|ol|li|hr|font)(?:\s[^>]*)?>/gi,
    "\n",
  );
  // 剩下的零星标签整段丢掉，绝不留在正文里
  text = text.replace(/<[^>]{1,200}>/g, "");
  text = text
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#0?160;/g, " ")
    .replace(/&amp;/gi, "&");
  return text.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n");
}


function escapeHtml(raw: string): string {
  return raw.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

/** 图片地址：拒绝脚本类协议，只给 img 用，不带任何 HTML */
function safeImageUrl(raw: string): string {
  const url = raw.trim();
  if (!url) return "";
  if (/^(?:javascript:|vbscript:|data:(?!image\/))/i.test(url)) return "";
  return escapeHtml(url);
}

/** 正文链接只放行 http/https，其他协议由调用处整段丢弃 */
function safeLinkUrl(raw: string): string | null {
  const url = raw.trim();
  return /^https?:\/\//i.test(url) ? url : null;
}

function clampIndex(value: number, total: number): number {
  if (total <= 0) return 0;
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(total - 1, Math.floor(value)));
}

function titleOf(item: ViewerImage | null | undefined): string {
  return item && typeof item.title === "string" ? item.title.trim() : "";
}

function urlOf(item: ViewerImage | null | undefined): string {
  return item && typeof item.url === "string" ? item.url : "";
}

/* ------------------------------------------------------------------ */
/* 查看器 HTML                                                         */
/* ------------------------------------------------------------------ */

/** 全屏图片查看器的 HTML（外层会由调用方塞进已有浮层容器里） */
export function viewerHtml(images: ViewerImage[], index: number): string {
  const list = Array.isArray(images) ? images : [];
  const total = list.length;
  const current = clampIndex(index, total);
  const solo = total <= 1;
  const count = `${total ? current + 1 : 0} / ${total}`;

  let stage: string;
  if (!total) {
    stage = `<div class="viewer-empty" role="status">没有可查看的图片</div>`;
  } else {
    const title = titleOf(list[current]);
    const src = safeImageUrl(urlOf(list[current]));
    const alt = title || `图片 ${current + 1}`;
    const media = src
      ? `<img src="${src}" alt="${escapeHtml(alt)}" draggable="false" />`
      : `<div class="viewer-missing" role="status">图片暂时无法显示</div>`;
    stage = `<figure class="viewer-stage">${media}<figcaption${
      title ? "" : " hidden"
    }>${escapeHtml(title)}</figcaption></figure>`;
  }

  const thumbs = list
    .map((item, i) => {
      const title = titleOf(item);
      const src = safeImageUrl(urlOf(item));
      const label = title ? `第 ${i + 1} 张：${title}` : `第 ${i + 1} 张`;
      const on = i === current;
      const inner = src
        ? `<img src="${src}" alt="" loading="lazy" draggable="false" />`
        : `<span class="viewer-thumb-blank" aria-hidden="true"></span>`;
      return `<button type="button" class="viewer-thumb${on ? " is-on" : ""}" data-viewer="go" data-index="${i}" aria-label="${escapeHtml(label)}"${
        on ? ' aria-current="true"' : ""
      }>${inner}</button>`;
    })
    .join("");

  const prev = `<button type="button" class="viewer-nav prev" data-viewer="prev" aria-label="上一张">${PREV_ICON}</button>`;
  const next = `<button type="button" class="viewer-nav next" data-viewer="next" aria-label="下一张">${NEXT_ICON}</button>`;

  return `<div class="viewer${solo ? " is-solo" : ""}" role="dialog" aria-modal="true" aria-label="图片查看器" data-index="${current}" data-total="${total}">
  <div class="viewer-bar">
    <span class="viewer-count">${count}</span>
    <button type="button" class="viewer-x" data-viewer="close" aria-label="关闭">${CLOSE_ICON}</button>
  </div>
  ${total > 1 ? prev : ""}
  ${stage}
  ${total > 1 ? next : ""}
  ${total > 1 ? `<div class="viewer-thumbs" aria-label="缩略图">${thumbs}</div>` : ""}
</div>`;
}

/* ------------------------------------------------------------------ */
/* 查看器交互                                                          */
/* ------------------------------------------------------------------ */

/**
 * 已经在屏幕上的查看器换一张：只换图与高亮，不重建 DOM。
 * 整块重画会让 <img> 重新从网络取一次，中间那一下空白就是用户看到的「闪」。
 */
export function patchViewer(root: HTMLElement, images: ViewerImage[], index: number): boolean {
  const list = Array.isArray(images) ? images : [];
  const view = root.classList.contains("viewer") ? root : root.querySelector<HTMLElement>(".viewer");
  if (!view) return false;
  const total = list.length;
  const current = clampIndex(index, total);
  const stage = view.querySelector<HTMLElement>(".viewer-stage");
  if (!stage || total === 0) return false;

  view.dataset.index = String(current);
  const count = view.querySelector<HTMLElement>(".viewer-count");
  if (count) count.textContent = `${current + 1} / ${total}`;

  const title = titleOf(list[current]);
  const src = safeImageUrl(urlOf(list[current]));
  const alt = title || `图片 ${current + 1}`;
  const img = stage.querySelector<HTMLImageElement>("img");
  const missing = stage.querySelector<HTMLElement>(".viewer-missing");

  if (!src) {
    img?.remove();
    if (!missing) stage.insertAdjacentHTML("afterbegin", `<div class="viewer-missing" role="status">图片暂时无法显示</div>`);
  } else if (img) {
    // 先把新图取到内存里，拿到了再换 src：换的那一刻就是完整的一帧
    const next = new Image();
    const apply = (): void => {
      if (img.getAttribute("src") === src) return;
      img.src = src;
      img.alt = alt;
      img.classList.remove("is-swapping");
      void img.offsetWidth;
      img.classList.add("is-swapping");
      window.setTimeout(() => img.classList.remove("is-swapping"), 240);
    };
    if (img.getAttribute("src") === src) apply();
    else {
      next.onload = apply;
      // 取不到也不至于卡在原地：直接换上，让浏览器自己报缺图
      next.onerror = apply;
      next.src = src;
      // 命中缓存的图 onload 可能同步触发，兜一层
      if (next.complete) apply();
    }
    missing?.remove();
  } else {
    stage.insertAdjacentHTML("afterbegin", `<img src="${src}" alt="${escapeHtml(alt)}" draggable="false" />`);
    missing?.remove();
  }

  const caption = stage.querySelector<HTMLElement>("figcaption");
  if (caption) {
    caption.textContent = title;
    caption.hidden = !title;
  }

  for (const thumb of view.querySelectorAll<HTMLElement>(".viewer-thumb")) {
    const on = Number(thumb.dataset.index) === current;
    thumb.classList.toggle("is-on", on);
    if (on) thumb.setAttribute("aria-current", "true");
    else thumb.removeAttribute("aria-current");
  }
  return true;
}

/** 给刚插入 DOM 的查看器挂上交互；返回卸载函数 */
export function bindViewer(
  root: HTMLElement,
  images: ViewerImage[],
  onChange: (index: number) => void,
): () => void {
  if (!root) return () => {};
  const list = Array.isArray(images) ? images : [];
  const view = root.classList.contains("viewer") ? root : root.querySelector<HTMLElement>(".viewer");
  if (!view) return () => {};

  let disposed = false;

  // 回调可能被调用方用来同步重画，异常不能让事件链断掉
  const notify = (next: number): void => {
    if (disposed) return;
    try {
      onChange(next);
    } catch (error) {
      console.error("viewer: onChange 回调执行失败", error);
    }
  };

  const readIndex = (): number => {
    const stored = Number(view.dataset.index);
    if (Number.isInteger(stored) && stored >= 0 && stored < list.length) return stored;
    const active = view.querySelector<HTMLElement>(".viewer-thumb.is-on");
    const activeIndex = active ? Number(active.dataset.index) : Number.NaN;
    return Number.isInteger(activeIndex) && activeIndex >= 0 && activeIndex < list.length
      ? activeIndex
      : 0;
  };

  const step = (delta: number): void => {
    if (list.length <= 1) return;
    const current = readIndex();
    notify((current + delta + list.length) % list.length);
  };

  const onClick = (event: MouseEvent): void => {
    // 查看器是模态层：任何点击都不往下层漏
    event.stopPropagation();
    const target = event.target;
    if (!(target instanceof Element)) return;
    const action = target.closest<HTMLElement>("[data-viewer]");
    if (action && view.contains(action)) {
      switch (action.dataset.viewer) {
        case "close":
          notify(-1);
          return;
        case "prev":
          step(-1);
          return;
        case "next":
          step(1);
          return;
        case "go": {
          const targetIndex = Number(action.dataset.index);
          if (Number.isInteger(targetIndex) && targetIndex >= 0 && targetIndex < list.length) {
            notify(targetIndex);
          }
          return;
        }
        default:
          return;
      }
    }
    // 只有点真正的空白（.viewer 自身）才关闭
    if (event.target === view) notify(-1);
  };

  const onKey = (event: KeyboardEvent): void => {
    if (disposed || !view.isConnected) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      notify(-1);
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      step(-1);
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      step(1);
    }
  };

  view.addEventListener("click", onClick);
  document.addEventListener("keydown", onKey, true);

  return () => {
    if (disposed) return;
    disposed = true;
    view.removeEventListener("click", onClick);
    document.removeEventListener("keydown", onKey, true);
  };
}

/* ------------------------------------------------------------------ */
/* Markdown                                                            */
/* ------------------------------------------------------------------ */

interface MarkdownToken {
  html: string;
}

/**
 * 行内格式：先整体转义，再处理 `代码` / 图片 / 链接 / 粗体 / 斜体。
 * 代码与链接先换成占位符，避免强调符号误伤 href 或代码内容。
 */
function inlineMarkdown(escaped: string): string {
  const tokens: MarkdownToken[] = [];
  const stash = (html: string): string => {
    const id = tokens.length;
    tokens.push({ html });
    return `\u0000${id}\u0000`;
  };

  let out = escaped.replace(/`([^`\n]+)`/g, (_match, code: string) => {
    return stash(`<code>${code}</code>`);
  });

  // 图片语法：正文里的截图直接显示出来（点一下进查看器），协议不对就整段丢掉
  // URL 允许一对平衡括号（如 .../Foo_(bar)），这样 javascript:alert(1) 才会被整段吃掉
  out = out.replace(
    /!\[([^\]]*)\]\(\s*((?:[^()\s]|\([^()\s]*\))+)\s*\)/g,
    (_match, alt: string, url: string) => {
      // 正文里的图来自资源站 CDN（http/https）；预览里用的是内联 data:image，也一并放行
      const href = safeLinkUrl(url) ?? (/^data:image\//i.test(url.trim()) ? safeImageUrl(url) : null);
      if (!href) return "";
      const label = alt.trim();
      return stash(
        `<img class="md-img" src="${escapeHtml(href)}" alt="${escapeHtml(label)}" loading="lazy" referrerpolicy="no-referrer" data-act="open-md-image">`,
      );
    },
  );

  out = out.replace(
    /\[([^\]]*)\]\(\s*((?:[^()\s]|\([^()\s]*\))+)\s*\)/g,
    (_match, text: string, url: string) => {
      const href = safeLinkUrl(url);
      if (!href) return "";
      return stash(`<a href="${href}" target="_blank" rel="noreferrer">${text}</a>`);
    },
  );

  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");

  return out.replace(/\u0000(\d+)\u0000/g, (_match, id: string) => tokens[Number(id)]?.html ?? "");
}

/** 按预算截断 HTML：不切断标签、实体或代理对，宁可少显示也不输出残缺内容 */
function truncateHtml(html: string, room: number): string {
  let cut = html.slice(0, Math.max(0, room));
  const tail = cut.charCodeAt(cut.length - 1);
  if (tail >= 0xd800 && tail <= 0xdbff) cut = cut.slice(0, -1);
  const lastLt = cut.lastIndexOf("<");
  if (lastLt > cut.lastIndexOf(">")) cut = cut.slice(0, lastLt);
  const lastAmp = cut.lastIndexOf("&");
  if (lastAmp > cut.lastIndexOf(";")) cut = cut.slice(0, lastAmp);
  return cut;
}

function codeBlock(lines: string[]): string {
  return `<pre><code>${lines.join("\n")}</code></pre>`;
}

/** 「|---|---|」这种分隔行：只要每格都是冒号包围的短横线 */
function tableDivider(line: string): boolean {
  const cells = line.trim().replace(/^\||\|$/g, "").split("|");
  return cells.length > 0 && cells.every((cell) => /^\s*:?-{2,}:?\s*$/.test(cell));
}

function tableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());
}

/**
 * 极简 Markdown → HTML（段落/标题/列表/代码块/引用/表格/链接与图片语法，全部走转义）。
 * 资源简介与内置文档共用这一份，别各自再写一个解析器。
 */
export function renderMarkdown(md: string): string {
  const source = (typeof md === "string" ? md : "")
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n");
  let truncated = false;
  // 资源站的正文里夹着 HTML，先折成等价 Markdown，免得 `<img src=…>` 当文字露出来
  let body = cleanHtmlMarkdown(source);
  if (body.length > MARKDOWN_SOURCE_LIMIT) {
    body = body.slice(0, MARKDOWN_SOURCE_LIMIT);
    truncated = true;
  }

  // 先整体转义：后续所有解析都建立在「没有可执行标签」的文本上
  const lines = escapeHtml(body).split("\n");
  const blocks: string[] = [];

  let paragraph: string[] = [];
  let list: { kind: "ul" | "ol"; items: string[] } | null = null;
  let quote: string[] = [];
  let code: string[] | null = null;

  const flushParagraph = (): void => {
    if (!paragraph.length) return;
    const inner = paragraph.map(inlineMarkdown).join("<br>");
    if (inner.trim()) blocks.push(`<p>${inner}</p>`);
    paragraph = [];
  };
  const flushList = (): void => {
    if (!list) return;
    const items = list.items.map((item) => `<li>${inlineMarkdown(item)}</li>`).join("");
    blocks.push(`<${list.kind}>${items}</${list.kind}>`);
    list = null;
  };
  const flushQuote = (): void => {
    if (!quote.length) return;
    const inner = quote.map((line) => `<p>${inlineMarkdown(line)}</p>`).join("");
    blocks.push(`<blockquote>${inner}</blockquote>`);
    quote = [];
  };
  const flushAll = (): void => {
    flushParagraph();
    flushList();
    flushQuote();
  };

  for (let at = 0; at < lines.length; at += 1) {
    const raw = lines[at];
    if (code) {
      if (/^[ \t]*```\s*$/.test(raw)) {
        blocks.push(codeBlock(code));
        code = null;
      } else {
        code.push(raw);
      }
      continue;
    }

    const line = raw.trimEnd();
    if (!line.trim()) {
      flushAll();
      continue;
    }

    if (/^[ \t]*```/.test(line)) {
      flushAll();
      code = [];
      continue;
    }

    const heading = /^[ \t]{0,3}(#{1,3})[ \t]+(.+?)\s*$/.exec(line);
    if (heading) {
      flushAll();
      const level = heading[1].length;
      blocks.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }

    // 表格：这一行用竖线分格、下一行是「|---|---|」这种分隔行。
    // 文档里的字段表、参数表靠它才排得整齐，资源简介里偶尔也会出现。
    if (line.includes("|") && at + 1 < lines.length && tableDivider(lines[at + 1])) {
      flushAll();
      const head = tableCells(line);
      const rows: string[][] = [];
      at += 2;
      while (at < lines.length && lines[at].includes("|") && lines[at].trim()) {
        rows.push(tableCells(lines[at]));
        at += 1;
      }
      at -= 1;
      const thead = head.map((cell) => `<th>${inlineMarkdown(cell)}</th>`).join("");
      const tbody = rows
        .map((row) => `<tr>${row.map((cell) => `<td>${inlineMarkdown(cell)}</td>`).join("")}</tr>`)
        .join("");
      blocks.push(`<div class="md-table"><table><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table></div>`);
      continue;
    }

    const loneImage = /^!\[([^\]]*)\]\(\s*((?:[^()\s]|\([^()\s]*\))+)\s*\)$/.exec(line);
    if (loneImage) {
      flushAll();
      const raw = loneImage[2].trim();
      const href = safeLinkUrl(raw) ?? (/^data:image\//i.test(raw) ? safeImageUrl(raw) : null);
      if (href) {
        const label = loneImage[1].trim() || "截图";
        blocks.push(
          `<img class="md-img" src="${escapeHtml(href)}" alt="${escapeHtml(label)}" loading="lazy" referrerpolicy="no-referrer" data-act="open-md-image">`,
        );
      }
      continue;
    }

    const quoted = /^[ \t]{0,3}&gt;[ \t]?(.*)$/.exec(line);
    if (quoted) {
      flushParagraph();
      flushList();
      quote.push(quoted[1]);
      continue;
    }

    const bullet = /^[ \t]*[-*][ \t]+(.+)$/.exec(line);
    const numbered = /^[ \t]*\d+\.[ \t]+(.+)$/.exec(line);
    const item = bullet ?? numbered;
    if (item) {
      flushParagraph();
      flushQuote();
      const kind: "ul" | "ol" = bullet ? "ul" : "ol";
      if (list && list.kind === kind) list.items.push(item[1]);
      else {
        flushList();
        list = { kind, items: [item[1]] };
      }
      continue;
    }

    flushList();
    flushQuote();
    paragraph.push(line.trim());
  }

  if (code) blocks.push(codeBlock(code));
  flushAll();

  let html = blocks.join("");
  if (truncated || html.length > MARKDOWN_LIMIT) {
    if (html.length > MARKDOWN_LIMIT) {
      html = truncateHtml(html, MARKDOWN_LIMIT - MARKDOWN_NOTICE.length);
    }
    html += MARKDOWN_NOTICE;
  }
  return html;
}