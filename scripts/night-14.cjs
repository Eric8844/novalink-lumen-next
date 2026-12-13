const fs = require("fs");

/* ---------------- 1. 图标 ---------------- */
let icons = fs.readFileSync("src/icons.ts", "utf8");
const newIcons = {
  pause: '<path d="M9 5.5v13M15 5.5v13"/>',
  music: '<path d="M9 18V6.2l9-1.8V16"/><circle cx="6.6" cy="18" r="2.4"/><circle cx="15.6" cy="16" r="2.4"/>',
  spark:
    '<path d="M12 3.6l1.8 5 5 1.8-5 1.8-1.8 5-1.8-5-5-1.8 5-1.8z"/><path d="M18.4 15.4l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z"/>',
  xCircle: '<circle cx="12" cy="12" r="8.4"/><path d="m9.3 9.3 5.4 5.4M14.7 9.3l-5.4 5.4"/>',
  skipBack: '<path d="M7 5.6v12.8"/><path d="m18 6.4-8.2 5.6L18 17.6z"/>',
  skipForward: '<path d="M17 5.6v12.8"/><path d="m6 6.4 8.2 5.6L6 17.6z"/>',
};
for (const [name, d] of Object.entries(newIcons)) {
  if (new RegExp(`\\n  ${name}:`).test(icons)) continue;
  icons = icons.replace(
    "const PATHS: Record<string, string> = {",
    `const PATHS: Record<string, string> = {\n  ${name}: '${d}',`,
  );
}
fs.writeFileSync("src/icons.ts", icons, "utf8");
console.log("icons:", Object.keys(newIcons).length, "checked");

/* ---------------- 2. 媒体地址 ---------------- */
let appearance = fs.readFileSync("src/appearance.ts", "utf8");
appearance = appearance.replace(
  `function isTauri(): boolean {
  const w = window as unknown as { __TAURI__?: { core?: { convertFileSrc?: (p: string) => string } } };
  return typeof w.__TAURI__?.core?.convertFileSrc === "function";
}`,
  `type AssetHost = {
  __TAURI__?: { core?: { convertFileSrc?: (p: string) => string } };
  __TAURI_INTERNALS__?: { convertFileSrc?: (p: string) => string };
};

/** Tauri 2 把 convertFileSrc 挂在 __TAURI_INTERNALS__ 上；只有开了全局开关才有 __TAURI__ */
function convertFileSrc(path: string): string | null {
  const w = window as unknown as AssetHost;
  const fn = w.__TAURI_INTERNALS__?.convertFileSrc ?? w.__TAURI__?.core?.convertFileSrc;
  return typeof fn === "function" ? fn(path) : null;
}

function isTauri(): boolean {
  const w = window as unknown as AssetHost;
  return typeof (w.__TAURI_INTERNALS__?.convertFileSrc ?? w.__TAURI__?.core?.convertFileSrc) === "function";
}`,
);
appearance = appearance.replace(
  `  const w = window as unknown as { __TAURI__?: { core?: { convertFileSrc?: (p: string) => string } } };
  const convert = w.__TAURI__?.core?.convertFileSrc;
  return typeof convert === "function" ? convert(path) : path;`,
  `  return convertFileSrc(path) ?? path;`,
);
fs.writeFileSync("src/appearance.ts", appearance, "utf8");
console.log("appearance: mediaSrc");

/* ---------------- 3. views ---------------- */
let views = fs.readFileSync("src/views.ts", "utf8");

// 3.1 侧栏加「设置」
views = views.replace(
  '  { id: "changelog", label: "更新日志", glyph: "spark" },',
  '  { id: "changelog", label: "更新日志", glyph: "spark" },\n  { id: "settings", label: "设置", glyph: "settings" },',
);

// 3.2 侧栏底部音乐条
views = views.replace(
  '  <div class="plug-mount" data-mount="nav.footer"></div>',
  `  <div class="plug-mount" data-mount="nav.footer"></div>
  <div class="rail-bottom" id="rail-bottom">\${railMusic(s)}</div>`,
);

// 3.3 删掉底栏，换成侧栏里的音乐条
views = views.replace(
  /\/\*\* 底边栏：[\s\S]*?\n}\n\nconst SHOT_POOL/,
  `/** 侧栏最下方那条音乐：没曲子时点它去设置里加 */
export function railMusic(s: Store): string {
  const track = player.current();
  if (!track) {
    return \`<button class="rail-music is-idle" data-act="nav" data-view="settings" data-hint="去设置里加一首背景音乐">
      <span class="rm-ico">\${icon("music", 15)}</span>
      <span class="rm-name">加音乐</span>
    </button>\`;
  }
  return \`<button class="rail-music\${s.musicPlaying ? " is-playing" : ""}" data-act="music-toggle" data-hint="\${s.musicPlaying ? "暂停" : "播放"} \${esc(track.name)}">
    <span class="rm-ico">\${icon(s.musicPlaying ? "pause" : "play", 15)}</span>
    <span class="rm-name">\${esc(track.name)}</span>
    <span class="rm-wave" aria-hidden="true"><i></i><i></i><i></i></span>
  </button>\`;
}

const SHOT_POOL`,
);

// 3.4 更新日志只留 0.1.3 及以前
views = views.replace(
  "  const rows = VERSION_NOTES.map((note, i) => {",
  `  const rows = VERSION_NOTES.filter((note) => versionAtMost(note.version, "0.1.3")).map((note, i) => {`,
);
views = views.replace(
  "function homeMore(s: Store): string {",
  `/** 一串版本号按段比较：0.1.10 > 0.1.3，不能按字符串比 */
function versionAtMost(a: string, b: string): boolean {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x < y;
  }
  return true;
}

function homeMore(s: Store): string {`,
);

// 3.5 主页问候：标题就是「早上好，用户名」，下面一行是诗句
views = views.replace(
  `      <div class="home-copy">
        <p class="home-hi" data-block="hello">\${greeting(account?.name ?? env?.username ?? "玩家")}</p>
        <h1>今天想玩哪一版？</h1>
        <p class="home-sub">选好版本按一下就开始，进度条会一路跟着。</p>
      </div>`,
  `      <div class="home-copy">
        <h1 class="home-greet" data-block="hello">\${greetingHello(account?.name ?? env?.username ?? "玩家")}</h1>
        <p class="home-poem home-sub" data-block="poem">\${greetingPoem()}</p>
      </div>`,
);

views = views.replace(
  `function greeting(name = "玩家"): string {
  const hour = new Date().getHours();
  const slot = POEMS.find((p) => hour < p.until) ?? POEMS[POEMS.length - 1];
  // 同一天同一时段固定一句，跨天换一句：用日期做种子，读起来是「今天的诗」
  const day = Math.floor(Date.now() / 86_400_000);
  return \`<span class="hi-row"><b class="hi-hello">\${slot.hello}</b><span class="hi-name">，\${esc(name)}</span></span><span class="home-poem">\${esc(slot.lines[day % slot.lines.length])}</span>\`;
}`,
  `function poemSlot() {
  const hour = new Date().getHours();
  return POEMS.find((p) => hour < p.until) ?? POEMS[POEMS.length - 1];
}

/** 标题行：早上好，小明 */
function greetingHello(name = "玩家"): string {
  return \`<span class="hi-hello">\${poemSlot().hello}</span><span class="hi-name">，\${esc(name)}</span>\`;
}

/** 标题下面那行诗：同一天同一时段固定一句，跨天换一句 */
function greetingPoem(): string {
  const slot = poemSlot();
  const day = Math.floor(Date.now() / 86_400_000);
  return esc(slot.lines[day % slot.lines.length]);
}

function greeting(name = "玩家"): string {
  return \`\${greetingHello(name)}<span class="home-poem">\${greetingPoem()}</span>\`;
}`,
);

fs.writeFileSync("src/views.ts", views, "utf8");
console.log("views: rail music / hero / changelog filter / settings nav");

/* ---------------- 4. main.ts ---------------- */
let main = fs.readFileSync("src/main.ts", "utf8");
main = main.replace("  footbar,\n", "");
main = main.replace(
  `function paintFoot(): void {
  store.musicPlaying = player.playing;
  footEl.innerHTML = footbar(store);
}`,
  `function paintFoot(): void {
  store.musicPlaying = player.playing;
  const box = railEl.querySelector<HTMLElement>("#rail-bottom");
  if (box) box.innerHTML = railMusic(store);
}`,
);
main = main.replace('  <footer class="footbar" id="footbar"></footer>\n', "");
main = main.replace('const footEl = document.getElementById("footbar")!;\n', "");
main = main.replace("  rail,", "  rail,\n  railMusic,");
fs.writeFileSync("src/main.ts", main, "utf8");
console.log("main: footbar removed, rail music wired");
