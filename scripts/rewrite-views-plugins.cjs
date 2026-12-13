const fs = require("fs");
const path = "src/views.ts";
let text = fs.readFileSync(path, "utf8");

/* 1) 去掉旧文档 import */
text = text.replace(/import \{ PLUGIN_DOC \} from "\.\/pluginDocs";\r?\n/, "");

/* 2) Store 的插件字段换成新规范的三个 */
const storeStart = text.indexOf("  /** 插件页的两个子页：市场 / 管理 */");
const storeEnd = text.indexOf("  /** 更新卡的状态（版本、通道、查到的结果） */");
if (storeStart < 0 || storeEnd < 0) throw new Error("store fields not found");
text =
  text.slice(0, storeStart) +
  [
    "  /** 扫描到的插件场景（null = 还没扫到） */",
    "  plugins: Scene | null;",
    "  /** 正在装 / 动的那一个插件 id，用来禁按钮 */",
    "  pluginBusy: string | null;",
    "  /** 插件自愈日志（倒序，最新的在前） */",
    "  pluginLog: PluginLogEntry[];",
    "",
  ].join("\n") +
  text.slice(storeEnd);

/* 3) 侧栏不再有插件页高亮判断 */
text = text.replace("const on = !s.pluginPage && s.view === n.id;", "const on = s.view === n.id;");

/* 4) panel() 不再有插件整页分支 */
text = text.replace("  if (s.pluginPage) return pluginPagePanel(s);\n", "");

/* 5) 删掉整段旧插件界面（pluginsPanel … frameHost），换成新管理面板 */
const oldStart = text.indexOf("export function pluginsPanel(s: Store): string {");
if (oldStart < 0) throw new Error("pluginsPanel not found");
const tailMarker = "\nexport function ";
let cursor = text.indexOf("function frameHost(", oldStart);
if (cursor < 0) throw new Error("frameHost not found");
// 找到 frameHost 之后的下一个顶层声明
cursor = text.indexOf(tailMarker, cursor);
if (cursor < 0) cursor = text.length;

const panelCode = `
export function pluginsPanel(s: Store): string {
  const scene = s.plugins;
  const count = scene ? scene.plugins.length : 0;
  const off = scene ? scene.plugins.filter((p) => !p.enabled).length : 0;
  return \`<div class="head">
    <div>
      <h1 class="head-title">插件</h1>
      <p class="head-sub">一个新的扩展点就能做一件事：挂界面、加逻辑、编排内核、加服务。出错了会自己退场，不会连累启动器。</p>
    </div>
    <div class="head-tools">
      <button class="btn" data-act="plugin-scan">重新扫描</button>
    </div>
  </div>
  \${scene && scene.heal.fused ? healNote(scene) : ""}
  \${scene && scene.restartRecommended ? restartNote() : ""}
  <div class="plug-body" data-block="plugbody">\${pluginBody(s)}</div>
  <div class="plug-foot">
    <span>共 \${count} 个\${off ? \` · \${off} 个已停用\` : ""}</span>
    <span class="plug-foot-hint">插件目录：\${scene ? "" : ""}<code>plugins/</code>　·　日志 <code>plugins/plugin.log</code></span>
  </div>\`;
}

function healNote(scene: Scene): string {
  return \`<div class="plug-note">
    <div class="plug-note-main">
      <b>熔断中：两分钟内同一个插件反复出错</b>
      <span>为了不让启动器一直重启，这次只记日志、不再自动重启。把事情修好之后点下面的按钮重新启用。</span>
    </div>
    <button class="btn" data-act="plugin-enable-all">全部重新启用</button>
  </div>\`;
}

function restartNote(): string {
  return \`<div class="plug-note is-warm">
    <div class="plug-note-main">
      <b>有插件没法加载，已经把它停用了</b>
      <span>启动器需要重启一次来完成隔离。重启后这些插件不会自动再加载。</span>
    </div>
    <button class="btn" data-act="plugin-restart">现在重启</button>
  </div>\`;
}

export function pluginBody(s: Store): string {
  const scene = s.plugins;
  if (!scene) return \`<div class="plug-empty">正在扫描插件目录…</div>\`;
  if (!scene.plugins.length) {
    return \`<div class="plug-empty">还没有装插件。<span class="plug-empty-sub">把插件文件夹放进启动器的 plugins 目录，点右上角「重新扫描」就能认出来。</span></div>\`;
  }
  return \`<div class="pcards">\${scene.plugins.map((p) => pluginCard(p, s)).join("")}</div>
  \${pluginLogBlock(s)}\`;
}

function pluginCard(p: PluginView, s: Store): string {
  const busy = s.pluginBusy === p.id;
  const meta = [
    \`v\${p.version}\`,
    p.hooks.length ? \`\${p.hooks.length} 个钩子\` : "",
    p.mounts.length ? \`\${p.mounts.length} 处界面\` : "",
    p.services.length ? \`替换 \${p.services.join(" / ")}\` : "",
  ]
    .filter(Boolean);
  return \`<article class="pcard\${p.enabled ? "" : " is-blocked"}" data-plugin="\${esc(p.id)}">
    <div class="pcard-ic">\${icon("plug", 20)}</div>
    <div class="pcard-main">
      <div class="pcard-t"><b>\${esc(p.name)}</b><span class="pcard-ver">\${esc(p.id)}</span></div>
      <div class="pcard-meta">\${meta.map((m) => \`<span class="ptag">\${esc(m)}</span>\`).join("")}</div>
      <div class="pcard-src">\${p.enabled ? "已启用" : \`已停用：\${esc(p.disabledReason || "上次加载出错了")}\`}</div>
      <div class="pcard-acts">
        <button class="btn sm" data-act="plugin-open-folder" data-id="\${esc(p.id)}">文件夹</button>
        \${p.enabled
          ? \`<button class="btn sm" data-act="plugin-disable" data-id="\${esc(p.id)}" \${busy ? "disabled" : ""}>停用</button>\`
          : \`<button class="btn sm primary" data-act="plugin-enable" data-id="\${esc(p.id)}" \${busy ? "disabled" : ""}>重新启用</button>\`}
        <button class="btn sm danger" data-act="plugin-remove" data-id="\${esc(p.id)}" \${busy ? "disabled" : ""}>删除</button>
      </div>
    </div>
  </article>\`;
}

function pluginLogBlock(s: Store): string {
  const rows = s.pluginLog.slice(0, 12);
  return \`<section class="set-card plug-log">
    <header class="set-card-h">
      <span class="set-card-t"><b>自愈日志</b><span>插件出错时记下来的东西，最新的在最上面。</span></span>
      <span class="head-tools">
        <button class="btn sm" data-act="plugin-log-clear">清空</button>
      </span>
    </header>
    \${rows.length
      ? \`<div class="plug-log-rows">\${rows
          .map(
            (row) => \`<div class="plug-log-row">
        <time>\${esc(row.at)}</time>
        <b>\${esc(row.plugin)}</b>
        <span class="plug-log-kind">\${esc(row.kind)}</span>
        <span class="plug-log-msg">\${esc(row.message)}</span>
        \${row.fused ? '<span class="ptag is-warn">熔断</span>' : ""}
      </div>\`,
          )
          .join("")}</div>\`
      : \`<p class="plug-log-none">还没有插件出过错。</p>\`}
  </section>\`;
}
`;

text = text.slice(0, oldStart) + panelCode.trimStart() + text.slice(cursor);
fs.writeFileSync(path, text);
console.log("views.ts plugin UI rewritten");
