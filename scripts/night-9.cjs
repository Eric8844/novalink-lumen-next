const fs = require("fs");
const read = (p) => fs.readFileSync(p, "utf8");
const write = (p, s) => fs.writeFileSync(p, s, "utf8");

/* ---------- icons：缺的三个 ---------- */
let icons = read("src/icons.ts");
const add = [];
if (!icons.includes("  pause:")) add.push(`  pause: '<path d="M8.6 5.4v13.2M15.4 5.4v13.2"/>',`);
if (!icons.includes("  music:")) add.push(`  music: '<path d="M9 18V6.4l9-1.6v11.4"/><circle cx="6.6" cy="18" r="2.4"/><circle cx="15.6" cy="16.2" r="2.4"/>',`);
if (!icons.includes("  spark:")) add.push(`  spark: '<path d="M12 3.4 13.7 9l5.6 1.7-5.6 1.7L12 18l-1.7-5.6L4.7 10.7 10.3 9z"/>',`);
if (add.length) {
  icons = icons.replace("const ICONS: Record<string, string> = {", "const ICONS: Record<string, string> = {\n" + add.join("\n"));
  write("src/icons.ts", icons);
  console.log("icons.ts:", add.length, "个新图标");
}

/* ---------- data.ts：新视图与音乐状态 ---------- */
let data = read("src/data.ts");
if (!data.includes('"changelog"')) {
  data = data.replace(/(export type View =\s*)([^;]+);/, (m, head, body) => `${head}${body.trim()} | "changelog";`);
  data = data.replace(
    /export const VIEW_TITLE[^=]*= \{/,
    (m) => `${m}\n  changelog: "更新日志",`,
  );
  write("src/data.ts", data);
  console.log("data.ts: changelog 视图");
}

let views = read("src/views.ts");
if (!views.includes('from "./appearance"')) {
  views = views.replace('import { icon, novaMark } from "./icons";', 'import { icon, novaMark } from "./icons";\nimport { player } from "./appearance";');
  write("src/views.ts", views);
  console.log("views.ts: import player");
}

/* ---------- main.ts：渲染底栏、切换后刷新 ---------- */
let main = read("src/main.ts");
if (!main.includes("function paintFoot")) {
  main = main.replace(
    "function paintPanel()",
    `/** 底栏跟着账号、音乐、视图一起变；中间那行提示跟着悬停的按钮说话 */
function paintFoot(): void {
  store.musicPlaying = player.playing;
  footEl.innerHTML = footbar(store);
}

function paintPanel()`,
  );
  console.log("main.ts: paintFoot");
}
if (!main.includes("paintFoot();")) {
  main = main.replace("  paintRail();\n", "  paintRail();\n  paintFoot();\n");
}
if (!main.includes('case "music-toggle":')) {
  console.log("（music-toggle 分支不在，稍后单独补）");
} else {
  main = main.replace(
    `    case "music-toggle":\n      player.toggle();\n      paintMusic();`,
    `    case "music-toggle":\n      player.toggle();\n      paintMusic();\n      paintFoot();`,
  );
}
// 账号变化后底栏也要跟着换
main = main.replace(/  paintRail\(\);\n  paintFoot\(\);\n/, "  paintRail();\n  paintFoot();\n");
if (!main.includes("foot-hint")) {
  main = main.replace(
    'const footEl = document.getElementById("footbar")!;',
    `const footEl = document.getElementById("footbar")!;
// 底栏提示：鼠标移到哪个按钮，中间那行字就说它能干什么
document.addEventListener("pointerover", (ev) => {
  const btn = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-hint]");
  const hint = document.getElementById("foot-hint");
  if (!hint) return;
  const text = btn?.getAttribute("data-hint");
  hint.textContent = text ?? "左边是音乐，右边是设置与账号";
});`,
  );
  console.log("main.ts: 底栏提示");
}
write("src/main.ts", main);

/* ---------- store 初值 ---------- */
let m2 = read("src/main.ts");
if (!m2.includes("musicPlaying:")) {
  m2 = m2.replace("  musicBusy: false,", "  musicBusy: false,\n  musicPlaying: false,");
  write("src/main.ts", m2);
  console.log("main.ts: store.musicPlaying");
}
let d2 = read("src/data.ts");
console.log("Store 里有没有 musicPlaying：", /musicPlaying/.test(d2));
