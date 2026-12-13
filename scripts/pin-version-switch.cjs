const fs = require("fs");

/* ---------- 1) res.ts：推荐版本顶到版本列表最上面 ---------- */
let res = fs.readFileSync("src/res.ts", "utf8");

res = res.replace(
  "function vrow(v: ResVersion, s: ResDetail): string {",
  "function vrow(v: ResVersion, s: ResDetail, hideRec = false): string {",
);
res = res.replace(
  '${rec ? `<span class="vrec" title="${esc(recWhy)}">推荐</span>` : ""}</span>',
  '${rec && !hideRec ? `<span class="vrec" title="${esc(recWhy)}">推荐</span>` : ""}</span>',
);

// 组里不再铺被钉在顶部的那一行
res = res.replace(
  "  // 收起的组先不铺行：一个模组上千个版本时全铺进 DOM 会卡\n  const body = open ? g.rows.map((v) => vrow(v, s)).join(\"\") : \"\";",
  "  // 收起的组先不铺行：一个模组上千个版本时全铺进 DOM 会卡\n  const body = open ? g.rows.filter((v) => v.id !== s.recommendedId).map((v) => vrow(v, s)).join(\"\") : \"\";",
);

// 分组数量按刨掉推荐行之后算，免得「6 个版本」展开展出 5 行
res = res.replace(
  "  const groups = versionGroups(s);\n  const sources = [...new Set(groups.map((g) => g.source))];\n  const singleGroup = groups.length === 1;",
  `  const groups = versionGroups(s);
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
    ? \`<div class="vpin">
        <div class="vpin-head">\${icon("star", 12)}按你当前在玩的版本挑的一版</div>
        \${vrow(pin, s, true)}
      </div>\`
    : "";`,
);

res = res.replace(
  "            const mine = groups.filter((g) => g.source === src);",
  "            const mine = shown.filter((g) => g.source === src);",
);
res = res.replace(
  '              <div class="vsrc-head"><span class="rsrc rsrc-${esc(src)}">${esc(blame(src))}</span><span class="vsrc-n">${mine.reduce((n, g) => n + g.rows.length, 0)} 个版本</span></div>',
  '              <div class="vsrc-head"><span class="rsrc rsrc-${esc(src)}">${esc(blame(src))}</span><span class="vsrc-n">${mine.reduce((n, g) => n + (counts.get(g.key) ?? 0), 0)} 个版本</span></div>',
);
res = res.replace(
  "      : groups.map((g) => groupHtml(s, g, singleGroup)).join(\"\");",
  "      : shown.map((g) => groupHtml(s, g, singleGroup)).join(\"\");",
);
res = res.replace(
  "  // 前置放在版本清单上面：先看清这份文件要哪些前置，再决定装哪一版\n  return `${depsBlock(s)}${body}`;",
  "  // 前置放在版本清单上面，推荐的那一版紧跟其后：先看清要哪些前置，再决定装哪一版\n  return `${depsBlock(s)}${pinHtml}${body}`;",
);

// 展开分组时也要把顶上那份排除掉，否则会重复出现
res = res.replace(
  '  return s.versions\n    .filter((v) => `${v.source ?? "modrinth"}::${v.gameVersions[0] ?? "—"}` === key)',
  '  return s.versions\n    .filter((v) => v.id !== s.recommendedId)\n    .filter((v) => `${v.source ?? "modrinth"}::${v.gameVersions[0] ?? "—"}` === key)',
);

// 组头数量用刨掉推荐行后的数量
res = res.replace(
  '        <span class="vgroup-n">${g.rows.length} 个版本</span>',
  '        <span class="vgroup-n">${g.rows.length} 个版本</span>',
);

fs.writeFileSync("src/res.ts", res, "utf8");
console.log("res.ts: 推荐版本置顶");

/* ---------- 2) appearance.ts：自动播放换成胶囊开关 ---------- */
let ap = fs.readFileSync("src/appearance.ts", "utf8");
ap = ap.replace(
  '<label class="switch"><input type="checkbox" data-act="music-autoplay" ${s.musicAutoplay ? "checked" : ""} /><span class="knob"></span></label>',
  '<button class="switch${s.musicAutoplay ? " is-on" : ""}" role="switch" aria-checked="${s.musicAutoplay}" data-act="music-autoplay" title="启动时自动放背景音乐"><span class="switch-knob"></span></button>',
);
fs.writeFileSync("src/appearance.ts", ap, "utf8");
console.log("appearance.ts: 自动播放改胶囊开关");

/* ---------- 3) main.ts：开关从 change 挪到 click ---------- */
let main = fs.readFileSync("src/main.ts", "utf8");
main = main.replace(
  `  if (el.dataset.act === "music-autoplay") {
    void saveMusicAutoplay((el as unknown as HTMLInputElement).checked);
    return;
  }
`,
  "",
);
main = main.replace(
  `    case "download-ask":
      void toggleDownloadAsk();
      break;`,
  `    case "download-ask":
      void toggleDownloadAsk();
      break;
    case "music-autoplay":
      void saveMusicAutoplay(store.env?.musicAutoplay !== true);
      break;`,
);
fs.writeFileSync("src/main.ts", main, "utf8");
console.log("main.ts: 自动播放走 click");

/* ---------- 4) styles.css：置顶块的样式 ---------- */
fs.appendFileSync(
  "src/styles.css",
  `
/* 版本列表顶上的「推荐」：一整行，跟下面的分组用发丝线隔开 */
.vpin {
  grid-column: 1 / -1;
  padding: 9px 11px 10px;
  margin-bottom: 8px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface-2);
}

.vpin-head {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-bottom: 4px;
  font-size: var(--fs-xs);
  color: var(--fg-3);
}

.vpin .vrow:hover {
  background: var(--surface);
}
`,
  "utf8",
);
console.log("styles.css: .vpin");
