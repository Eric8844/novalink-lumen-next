const fs = require("fs");
let v = fs.readFileSync("src/views.ts", "utf8");

/* 1) 拿更新说明与四张截图 */
if (!v.includes("VERSION_NOTES")) {
  v = v.replace(
    'import { updateCard, type UpdateState, type WelcomeState } from "./update";',
    'import { updateCard, VERSION_NOTES, type UpdateState, type WelcomeState } from "./update";\n' +
      'import shotHome from "./assets/shots/preview-home.png";\n' +
      'import shotDark from "./assets/shots/preview-dark-download.png";\n' +
      'import shotPlugins from "./assets/shots/preview-plugins.png";\n' +
      'import shotLook from "./assets/shots/preview-appearance.png";',
  );
  console.log("views: 导入更新说明与截图");
}

/* 2) 更新日志页：一条一版，左文右图 */
const stub = `export function changelogPanel(_s: Store): string {
  return \`<div class="head">
    <div>
      <h1 class="head-title">更新日志</h1>
      <p class="head-sub">每一版改了什么都在这里，按时间从新到旧。</p>
    </div>
  </div>
  <div class="chlog" id="chlog"></div>\`;
}`;
const real = `const SHOT_POOL = [shotHome, shotDark, shotPlugins, shotLook];
const KIND_WORD: Record<string, { text: string; cls: string }> = {
  new: { text: "新增", cls: "is-new" },
  fix: { text: "修好", cls: "is-fix" },
  better: { text: "更好用", cls: "is-better" },
};

export function changelogPanel(_s: Store): string {
  const rows = VERSION_NOTES.map((note, i) => {
    const items = note.items
      .map((item) => {
        const word = KIND_WORD[item.kind] ?? KIND_WORD.better;
        return \`<li class="cl-item"><span class="cl-tag \${word.cls}">\${word.text}</span><span>\${esc(item.text)}</span></li>\`;
      })
      .join("");
    return \`<section class="cl-row">
      <div class="cl-text">
        <div class="cl-head"><span class="cl-ver">\${esc(note.version)}</span><span class="cl-date">\${esc(note.date)}</span><span class="cl-date">\${esc(note.title)}</span></div>
        <ul class="cl-items">\${items}</ul>
      </div>
      <div class="cl-shot"><img src="\${SHOT_POOL[i % SHOT_POOL.length]}" alt="这一版的界面" loading="lazy" /></div>
    </section>\`;
  }).join("");
  return \`<div class="head">
    <div>
      <h1 class="head-title">更新日志</h1>
      <p class="head-sub">每一版改了什么都在这里，按时间从新到旧。</p>
    </div>
  </div>
  <div class="chlog">\${rows}</div>\`;
}

/** 主页右下角：这一版改了什么（三条）+ 入口卡 */
function homeMore(s: Store): string {
  const note = VERSION_NOTES[0];
  const lines = note.items.slice(0, 3).map((item) => {
    const word = KIND_WORD[item.kind] ?? KIND_WORD.better;
    return \`<span class="latest-line"><span class="cl-tag \${word.cls}">\${word.text}</span><span>\${esc(item.text)}</span></span>\`;
  }).join("");
  const entries = [
    { act: 'data-act="nav" data-view="plugins"', ico: "plug", name: "插件商店", sub: "装上会用的小工具" },
    { act: 'data-act="plugin-log-open"', ico: "list", name: "插件日志", sub: "被停用、出了什么事" },
    { act: 'data-act="plugin-docs"', ico: "book", name: "开发文档", sub: "自己写一个插件" },
  ]
    .map(
      (e) => \`<button class="entry" \${e.act}>
        <span class="entry-ico">\${icon(e.ico, 16)}</span>
        <b class="entry-name">\${e.name}</b>
        <span class="entry-sub">\${e.sub}</span>
      </button>\`,
    )
    .join("");
  return \`<div class="home-more">
    <div class="home-entries">
      <div class="home-more-title"><span>还能去哪儿</span><span>插件相关都搬到主页了</span></div>
      <div class="entry-grid">\${entries}</div>
    </div>
    <button class="latest-card" data-act="nav" data-view="changelog">
      <div class="latest-body">
        <span class="latest-ver"><span class="latest-dot"></span>\${esc(note.version)} · \${esc(note.updateTitle)}</span>
        \${lines}
      </div>
      <div class="latest-shot"><img src="\${SHOT_POOL[0]}" alt="这一版的界面" loading="lazy" /></div>
    </button>
  </div>\`;
}`;
if (!v.includes("function homeMore(")) {
  v = v.replace(stub, real);
  if (!v.includes("function homeMore(")) throw new Error("changelogPanel stub 没匹配上");
  console.log("views: 更新日志页 + 主页入口");
}

/* 3) 主页挂上这块 */
v = v.replace(
  `    <div class="plug-mount" data-mount="home.afterCards"></div>
  </div>\`;
}`,
  `    \${homeMore(s)}
    <div class="plug-mount" data-mount="home.afterCards"></div>
  </div>\`;
}`,
);

fs.writeFileSync("src/views.ts", v, "utf8");
