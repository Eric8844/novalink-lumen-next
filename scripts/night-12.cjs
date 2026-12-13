import fs from "node:fs";

const file = "src/views.ts";
let s = fs.readFileSync(file, "utf8");

/* 1) 图片 import */
if (!s.includes("shots/preview-home.png")) {
  s = s.replace(
    'import { player } from "./appearance";',
    [
      'import { player } from "./appearance";',
      'import shotHome from "./assets/shots/preview-home.png";',
      'import shotDownload from "./assets/shots/preview-dark-download.png";',
      'import shotPlugins from "./assets/shots/preview-plugins.png";',
      'import shotLook from "./assets/shots/preview-appearance.png";',
      'import { VERSION_NOTES } from "./update";',
    ].join("\n"),
  );
  console.log("views: 截图与版本说明 import");
}

/* 2) 更新日志页：PMC 那种「左文右图」的一条一条 */
const empty = `export function changelogPanel(_s: Store): string {
  return \`<div class="head">
    <div>
      <h1 class="head-title">更新日志</h1>
      <p class="head-sub">每一版改了什么都在这里，按时间从新到旧。</p>
    </div>
  </div>
  <div class="chlog" id="chlog"></div>\`;
}`;
const real = `const SHOT_POOL = [shotHome, shotDownload, shotPlugins, shotLook];

export function changelogPanel(_s: Store): string {
  const entries = VERSION_NOTES.map((note, i) => {
    const shot = SHOT_POOL[i % SHOT_POOL.length];
    const items = note.items
      .map(
        (it) =>
          \`<li class="cl-item"><span class="cl-tag is-\${it.kind}">\${it.kind === "new" ? "新增" : it.kind === "fix" ? "修复" : "变好"}</span><span>\${esc(it.text)}</span></li>\`,
      )
      .join("");
    return \`<article class="cl-row">
      <div class="cl-text">
        <div class="cl-head"><b>\${esc(note.title)}</b><span>\${esc(note.date)}</span><span class="cl-ver">\${esc(note.version)}</span></div>
        <ul class="cl-items">\${items}</ul>
      </div>
      <img class="cl-shot" src="\${shot}" alt="" loading="lazy" />
    </article>\`;
  }).join("");
  return \`<div class="head">
    <div>
      <h1 class="head-title">更新日志</h1>
      <p class="head-sub">每一版改了什么都在这里，按时间从新到旧。</p>
    </div>
  </div>
  <div class="chlog">\${entries || '<div class="plug-empty">还没有记录。</div>'}</div>\`;
}`;
if (s.includes(empty)) {
  s = s.replace(empty, real);
  console.log("views: changelogPanel 真内容");
}

/* 3) 主页：更新日志卡 + 入口卡（放在相册下面那一片） */
if (!s.includes('class="home-more"')) {
  s = s.replace(
    `    <div class="plug-mount" data-mount="home.afterCards"></div>
  </div>\`;`,
    `    <div class="home-more">
      <div class="home-entries">
        <h2>还能去哪儿</h2>
        <div class="entry-grid">
          <button class="entry" data-act="nav" data-view="plugins">
            \${icon("plug", 18)}<b>插件商店</b><span>装张小卡，主页就多一块</span>
          </button>
          <button class="entry" data-act="plugin-log-open">
            \${icon("list", 18)}<b>插件日志</b><span>出问题时先看这里</span>
          </button>
          <button class="entry" data-act="plugin-docs">
            \${icon("book", 18)}<b>开发文档</b><span>自己写一个插件</span>
          </button>
        </div>
      </div>
      <div class="home-latest">
        <h2>这一版改了什么</h2>
        \${latestNoteCard()}
      </div>
    </div>
    <div class="plug-mount" data-mount="home.afterCards"></div>
  </div>\`;`,
  );
  console.log("views: 主页入口与更新卡");
}

/* 4) latestNoteCard 小函数（放在 greeting 前面） */
if (!s.includes("function latestNoteCard")) {
  s = s.replace(
    "/** 一天分六段",
    `function latestNoteCard(): string {
  const note = VERSION_NOTES[0];
  if (!note) return "";
  const items = note.items
    .slice(0, 3)
    .map((it) => \`<li><span class="cl-tag is-\${it.kind}">\${it.kind === "new" ? "新增" : it.kind === "fix" ? "修复" : "变好"}</span><span>\${esc(it.text)}</span></li>\`)
    .join("");
  return \`<button class="latest-card" data-act="nav" data-view="changelog">
    <span class="latest-text">
      <b>\${esc(note.title)}</b>
      <ul>\${items}</ul>
      <em>看全部 \${VERSION_NOTES.length} 版 →</em>
    </span>
    <img src="\${shotHome}" alt="" loading="lazy" />
  </button>\`;
}

/** 一天分六段`,
  );
  console.log("views: latestNoteCard");
}

fs.writeFileSync(file, s, "utf8");
