/**
 * 简介翻译的结构化搬运：把 Markdown 拆成「行首记号 + 文字」和「原样保留的块」，
 * 只把文字送去翻译，回来照原样拼回 Markdown。
 * 之所以不整段脱壳再翻：译文会退化成纯文本，标题、列表、截图全丢（用户 m11015 反馈的正是这个）。
 *
 * 行内的代码与链接不放进译文请求里，而是换成它们自己的文字（如 `Fabric Loader`）——
 * 私有区占位符会被翻译服务悄悄吃掉，换成可读文字后，回来还能按这个词把链接装回去。
 */

export interface DescUnit {
  /** 行首记号（`## `、`- `、`> ` 等），拼回去时原样放回，排版才不会散 */
  lead: string;
  /** 这一行的文字（行内代码与链接已换成它们的文字标签） */
  text: string;
  /** 不翻译、原样保留的整块（代码块、截图行、表格、分隔线、空行） */
  frozen?: string;
  /** 这一行要不要送翻译：只有够长、且没超出总字数预算的才算 */
  translate?: boolean;
  /** 这一行里行内内容的编号（指向 plan.inline），拼回时按它把链接装回去 */
  refs?: number[];
}

export interface DescPlan {
  units: DescUnit[];
  /** 真正要送翻译的文本，与 units 里 translate 为真的项一一对应 */
  texts: string[];
  /** 行内内容原文（代码、链接、裸地址），拼回时用 */
  inline: string[];
}

/** 一次最多翻这么多字：再多就不像“看简介”了，也没必要把请求拖长 */
const TRANSLATE_LIMIT = 16000;
/** 少于这个数量的字母就不值得送翻译（分隔线、编号之类） */
const MIN_LETTERS = 2;

const FENCE = /^\s{0,3}(```|~~~)/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*)$/;
const BULLET = /^(\s*[-*+]\s+)(.*)$/;
const NUMBERED = /^(\s*\d+[.)]\s+)(.*)$/;
const QUOTE = /^(\s{0,3}>\s?)(.*)$/;
const LONE_IMAGE = /^\s*!\[[^\]]*\]\([^)]*\)\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const TABLE = /^\s*\|/;
/** 行内不许被翻译动到的东西：代码、图片、链接、裸地址 */
const INLINE_KEEP = /(`[^`]*`)|(!\[[^\]]*\]\([^)]*\))|(\[[^\]]*\]\([^)]*\))|(https?:\/\/[^\s)）]+)/g;
/** 文字标签太短（如「这里」「x」）时，仍然用占位符，回来靠编号还原 */
const SHORT_TOKEN = /\[\[\s*NLINK\s*-?\s*(\d+)\s*\]\]/gi;

const LETTERS = /[A-Za-z\u4e00-\u9fa5]/g;

const letters = (text: string): number => (text.match(LETTERS) ?? []).length;

/** 链接/代码在译文里的标签：翻译服务通常会把专有名词原样留下，靠它把原文找回来 */
function labelOf(raw: string): string {
  const image = /^!\[([^\]]*)\]/.exec(raw);
  if (image) return image[1].trim();
  const link = /^\[([^\]]*)\]/.exec(raw);
  if (link) return link[1].trim();
  if (raw.startsWith("`")) return raw.replace(/^`+|`+$/g, "").trim();
  return raw.trim();
}

/** 把一段 Markdown 切成待译单元；units 保持原文顺序，texts 只含需要翻译的文字 */
export function planDesc(md: string): DescPlan {
  const source = (md || "").replace(/\r\n?/g, "\n");
  const units: DescUnit[] = [];
  const texts: string[] = [];
  const inline: string[] = [];
  let budget = TRANSLATE_LIMIT;

  let paragraph: string[] = [];
  let code: string[] | null = null;

  const protect = (text: string): { text: string; refs: number[] } => {
    const refs: number[] = [];
    const body = text.replace(INLINE_KEEP, (hit) => {
      inline.push(hit);
      const index = inline.length - 1;
      refs.push(index);
      const label = labelOf(hit);
      return label.length >= 2 ? label : `[[NLINK${index}]]`;
    });
    return { text: body, refs };
  };

  const pushText = (lead: string, raw: string): void => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    // 逐行结算预算：一旦超了，后面的行只保留原文，不再把整篇压上来
    const worth = letters(trimmed) >= MIN_LETTERS && budget > 0;
    if (worth) budget -= trimmed.length;
    const { text, refs } = protect(trimmed);
    units.push({ lead, text, translate: worth, refs });
    if (worth) texts.push(text);
  };

  const flushParagraph = (): void => {
    // 段落里的多行在渲染时是 <br>，所以按行各成一个单元，换行结构不会丢
    for (const line of paragraph) pushText("", line);
    paragraph = [];
  };

  for (const line of source.split("\n")) {
    if (code) {
      if (FENCE.test(line)) {
        units.push({ lead: "", text: "", frozen: [...code, line].join("\n") });
        code = null;
      } else {
        code.push(line);
      }
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      units.push({ lead: "", text: "", frozen: "" });
      continue;
    }

    if (FENCE.test(line)) {
      flushParagraph();
      code = [line];
      continue;
    }

    if (LONE_IMAGE.test(line) || RULE.test(line) || TABLE.test(line)) {
      flushParagraph();
      units.push({ lead: "", text: "", frozen: line });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      flushParagraph();
      pushText(`${heading[1]} `, heading[2]);
      continue;
    }

    const marker = BULLET.exec(line) ?? NUMBERED.exec(line);
    if (marker) {
      flushParagraph();
      pushText(marker[1], marker[2]);
      continue;
    }

    const quote = QUOTE.exec(line);
    if (quote) {
      flushParagraph();
      pushText(quote[1], quote[2]);
      continue;
    }

    paragraph.push(line);
  }

  flushParagraph();
  if (code) units.push({ lead: "", text: "", frozen: code.join("\n") });

  return { units, texts, inline };
}

/**
 * 把译文按原结构拼回 Markdown。
 * 链接/代码的文字标签如果没被翻译动过，就装回成原文；被翻掉了就只留译文句子，
 * 不再为了塞链接把整行退回英文（那样会半中半英，比丢一个链接更难看）。
 */
export function joinDesc(plan: DescPlan, translated: string[]): string {
  const inline = plan.inline;
  const restoreTokens = (text: string): string =>
    text.replace(SHORT_TOKEN, (hit, index: string) => inline[Number(index)] ?? hit);

  const mergeInline = (zh: string, refs: number[]): string => {
    let out = restoreTokens(zh);
    for (const index of refs) {
      const raw = inline[index] ?? "";
      if (!raw || out.includes(raw)) continue;
      const label = labelOf(raw);
      if (label.length < 2) continue;
      const at = out.toLowerCase().indexOf(label.toLowerCase());
      if (at < 0) continue;
      out = `${out.slice(0, at)}${raw}${out.slice(at + label.length)}`;
    }
    return out;
  };

  const out: string[] = [];
  let cursor = 0;
  for (const unit of plan.units) {
    if (unit.frozen !== undefined) {
      out.push(unit.frozen);
      continue;
    }
    let body = unit.text;
    if (unit.translate) {
      const zh = (translated[cursor] ?? "").trim();
      cursor += 1;
      if (zh) body = mergeInline(zh, unit.refs ?? []);
      else body = restoreTokens(unit.text);
    } else {
      body = restoreTokens(unit.text);
    }
    out.push(`${unit.lead}${body}`);
  }
  return out.join("\n");
}
