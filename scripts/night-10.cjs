const fs = require("fs");
const read = (p) => fs.readFileSync(p, "utf8");
const write = (p, s) => fs.writeFileSync(p, s, "utf8");

/* ---------- Store: musicPlaying ---------- */
let data = read("src/data.ts");
if (!/musicPlaying/.test(data)) {
  data = data.replace("  musicBusy: boolean;", "  musicBusy: boolean;\n  /** 背景音乐是否在放（底栏图标要用） */\n  musicPlaying: boolean;");
  write("src/data.ts", data);
  console.log("data.ts: musicPlaying");
}

/* ---------- views: 角色用 pickedProfile、Track 用 name ---------- */
let views = read("src/views.ts");
views = views.replace(
  `const account = s.accounts?.find((a) => a.picked) ?? s.accounts?.[0] ?? null;`,
  `const account = s.accounts?.[0] ?? null;
  const activeProfile = account?.profiles?.find((p) => p.uuid === account.pickedProfile) ?? null;`,
);
views = views.replace(/\$\{esc\(track\.title\)\}/g, "${esc(track.name)}");
views = views.replace(/播放 \$\{track\.title\}/g, "播放 ${track.name}");
views = views.replace(
  `<span>\${esc(account ? account.name : "登录")}</span>`,
  `<span>\${esc(account ? activeProfile?.name ?? account.name : "登录")}</span>`,
);
write("src/views.ts", views);
console.log("views.ts: 角色与曲名字段修正");

/* ---------- main.ts: 真正把 paintFoot 定义出来 ---------- */
let main = read("src/main.ts");
if (!/function paintFoot\(/.test(main)) {
  main = main.replace(
    "function paintRail(): void {",
    `function paintFoot(): void {
  store.musicPlaying = player.playing;
  footEl.innerHTML = footbar(store);
}

function paintRail(): void {`,
  );
  console.log("main.ts: paintFoot 定义");
}
if (!main.includes(", footbar,") && !main.includes("  footbar,")) {
  main = main.replace("  rail,\n", "  rail,\n  footbar,\n");
}
write("src/main.ts", main);

/* ---------- 更新日志视图：先给个空壳，内容下一步补 ---------- */
let v2 = read("src/views.ts");
if (!v2.includes("changelogPanel")) {
  v2 = v2.replace(
    "export function panel(s: Store): string {",
    `export function changelogPanel(_s: Store): string {
  return \`<div class="head">
    <div>
      <h1 class="head-title">更新日志</h1>
      <p class="head-sub">每一版改了什么都在这里，按时间从新到旧。</p>
    </div>
  </div>
  <div class="chlog" id="chlog"></div>\`;
}

export function panel(s: Store): string {`,
  );
  write("src/views.ts", v2);
  console.log("views.ts: changelogPanel 空壳");
}
