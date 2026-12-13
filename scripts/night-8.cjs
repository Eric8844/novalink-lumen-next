const fs = require("fs");
const read = (p) => fs.readFileSync(p, "utf8");
const write = (p, s) => fs.writeFileSync(p, s, "utf8");

/* ============ 1) 外壳：多一条底边栏 ============ */
let main = read("src/main.ts");
if (!main.includes('id="footbar"')) {
  main = main.replace(
    `  <div class="bg" id="bg" aria-hidden="true"></div>`,
    `  <footer class="footbar" id="footbar"></footer>
  <div class="bg" id="bg" aria-hidden="true"></div>`,
  );
  main = main.replace(
    'const railEl = document.getElementById("rail")!;',
    'const railEl = document.getElementById("rail")!;\nconst footEl = document.getElementById("footbar")!;',
  );
  write("src/main.ts", main);
  console.log("main.ts: 底栏挂载点");
}

/* ============ 2) views：底栏 + 侧栏顺序 ============ */
let views = read("src/views.ts");
const oldNav = `const NAV: { id: View; label: string; glyph: string }[] = [
  { id: "home", label: "主页", glyph: "home" },
  { id: "versions", label: "版本", glyph: "layers" },
  { id: "install", label: "下载", glyph: "download" },
  { id: "progress", label: "进度", glyph: "history" },
  { id: "plugins", label: "插件", glyph: "plug" },
  { id: "settings", label: "设置", glyph: "settings" },
];`;
const newNav = `const NAV: { id: View; label: string; glyph: string }[] = [
  { id: "home", label: "主页", glyph: "home" },
  { id: "versions", label: "版本", glyph: "layers" },
  { id: "install", label: "下载", glyph: "download" },
  { id: "progress", label: "进度", glyph: "history" },
  { id: "plugins", label: "插件", glyph: "plug" },
  { id: "changelog", label: "更新日志", glyph: "spark" },
];`;
if (views.includes(oldNav)) {
  views = views.replace(oldNav, newNav);
  console.log("views.ts: 导航重排（设置去底栏，新增更新日志）");
}

/* 侧栏：底部的说明挪去底栏，品牌区收紧 */
views = views.replace(
  `  <div class="rail-foot">
    <p class="rail-note">\${`,
  `  <div class="rail-foot" hidden>
    <p class="rail-note">\${`,
);

/* 底栏：左边音乐、右边账号与设置 */
if (!views.includes("export function footbar")) {
  views = views.replace(
    "export function panel(s: Store): string {",
    `/** 底边栏：左边是音乐，右边是设置与账号；悬停时中间那行字跟着换 */
export function footbar(s: Store): string {
  const account = s.accounts?.find((a) => a.picked) ?? s.accounts?.[0] ?? null;
  const track = player.current();
  const music = track
    ? \`<button class="foot-music" data-act="music-toggle" data-hint="\${s.musicPlaying ? "暂停背景音乐" : \`播放 \${track.title}\`}">
        <span class="foot-music-icon">\${icon(s.musicPlaying ? "pause" : "play", 14)}</span>
        <span class="foot-music-name">\${esc(track.title)}</span>
      </button>\`
    : \`<span class="foot-music is-idle">\${icon("music", 14)}<span>还没有加音乐</span></span>\`;
  return \`\${music}
    <span class="foot-hint" id="foot-hint">左边是音乐，右边是设置与账号</span>
    <div class="foot-right">
      <button class="foot-btn" data-act="open-login" data-hint="\${account ? \`切账号（现在：\${account.name}）\` : "登录账号"}">
        \${icon(account?.kind === "microsoft" ? "key" : account?.kind === "littleskin" ? "globe" : "user", 15)}
        <span>\${esc(account ? account.name : "登录")}</span>
      </button>
      <button class="foot-btn" data-act="nav" data-view="settings" data-hint="设置：游戏、外观、账号">
        \${icon("settings", 15)}<span>设置</span>
      </button>
    </div>\`;
}

export function panel(s: Store): string {`,
  );
  console.log("views.ts: footbar");
}

write("src/views.ts", views);
