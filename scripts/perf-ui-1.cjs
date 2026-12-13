const fs = require("fs");

/* ---------- data.ts: 推荐置顶 + SearchItem.recommended ---------- */
let d = fs.readFileSync("src/data.ts", "utf8");
if (!d.includes("recommended?: boolean")) {
  d = d.replace(
    "  /** 界面上显示的社区中文名（按需翻译后填进来） */\n  titleZh?: string | null;\n}",
    "  /** 界面上显示的社区中文名（按需翻译后填进来） */\n  titleZh?: string | null;\n  /** 推荐条目：列表里永远排在最前面 */\n  recommended?: boolean;\n}",
  );
}
if (!d.includes("export function pinRecommended")) {
  d = d.replace(
    "/** 当前走的是哪个镜像入口（测速之后选出来的） */",
    [
      "/**",
      " * 推荐条目排在最前面。顺序改动只影响展示，不动分页游标——",
      " * 下一页还是从原来的 offset 接着取，不会重复或漏项。",
      " */",
      "export function pinRecommended(items: SearchItem[]): SearchItem[] {",
      "  return items",
      "    .map((item, index) => ({ item, index }))",
      "    .sort((a, b) => {",
      "      const pin = Number(Boolean(b.item.recommended)) - Number(Boolean(a.item.recommended));",
      "      return pin !== 0 ? pin : a.index - b.index;",
      "    })",
      "    .map((row) => row.item);",
      "}",
      "",
      "/** 当前走的是哪个镜像入口（测速之后选出来的） */",
    ].join("\n"),
  );
}
fs.writeFileSync("src/data.ts", d, "utf8");

/* ---------- res.ts: 卡片只给一句简介，想要全文再展开 ---------- */
let r = fs.readFileSync("src/res.ts", "utf8");
if (!r.includes("rcard-more")) {
  r = r.replace('      <p class="rcard-desc">${esc(desc)}</p>', '      <p class="rcard-desc">${esc(brief(desc))}</p>');
  r = r.replace(
    '        ${author ? `<span class="rmeta-by">${esc(author)}</span>` : ""}\n      </div>',
    '        ${author ? `<span class="rmeta-by">${esc(author)}</span>` : ""}\n      </div>\n      <span class="rcard-more">${icon("chevronDown", 12)}展开详细</span>',
  );
  r = r.replace(
    "function fmtCount(n: number): string {",
    [
      "/** 卡片上只放一句：全文和图片都在点开之后才取，列表才不会越滚越慢 */",
      "function brief(text: string): string {",
      "  const flat = text.replace(/\\s+/g, \" \").trim();",
      '  if (!flat) return "点开看详细说明";',
      '  return flat.length > 84 ? flat.slice(0, 84).trim() + "…" : flat;',
      "}",
      "",
      "function fmtCount(n: number): string {",
    ].join("\n"),
  );
  console.log("res.ts: 卡片简介");
}
fs.writeFileSync("src/res.ts", r, "utf8");

/* ---------- views.ts: 版本号取真的、内存、下载线程 ---------- */
let v = fs.readFileSync("src/views.ts", "utf8");

v = v.replace(
  '${settingRow("info", "版本", "Lumen Next 0.1.0 · 本地核心引擎", "")}',
  '${settingRow("info", "版本", `Lumen Next ${esc(env?.version ?? "0.0.0")} · 本地核心引擎`, "")}',
);

if (!v.includes('data-act="memory-mb"')) {
  const rows = [
    '    ${settingRow(',
    '      "cpu",',
    '      "内存",',
    '      "自动按版本决定；也可以自己指定一个上限，改完下一局生效",',
    '      `<label class="set-mini"><input type="checkbox" data-act="memory-auto" ${env?.memoryAuto !== false ? "checked" : ""} /><span>自动</span></label>',
    '       <label class="set-mini"><input class="num" type="number" min="512" max="65536" step="512" value="${env?.memoryMb ?? 4096}" data-act="memory-mb" ${env?.memoryAuto !== false ? "disabled" : ""} /><span>MB</span></label>`,',
    '    )}',
    '    ${settingRow(',
    '      "download",',
    '      "同时下载的连接数",',
    '      "0 = 自动按文件大小切片；家里网不稳时调小一点",',
    '      `<label class="set-mini"><input class="num" type="number" min="0" max="64" step="1" value="${env?.downloadThreads ?? 0}" data-act="download-threads" /><span>路</span></label>`,',
    '    )}',
    '    ${settingRow("info", "版本"',
  ].join("\n");
  v = v.replace('    ${settingRow("info", "版本"', rows);
  console.log("views.ts: 内存/线程");
}
fs.writeFileSync("src/views.ts", v, "utf8");
