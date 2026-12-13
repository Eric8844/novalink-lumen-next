const fs = require("fs");
const read = (p) => fs.readFileSync(p, "utf8");
const write = (p, s) => fs.writeFileSync(p, s, "utf8");

let views = read("src/views.ts");
if (!/^  musicPlaying: boolean;/m.test(views)) {
  views = views.replace("  musicBusy: boolean;", "  musicBusy: boolean;\n  /** 背景音乐在不在放（底栏那个按钮用） */\n  musicPlaying: boolean;");
  console.log("views.ts: Store.musicPlaying");
}

// panel() 里给更新日志一个分支
if (!views.includes('s.view === "changelog"')) {
  views = views.replace(
    /(const body =\n)(\s+)s\.view === "home"/,
    (m, head, ws) => `${head}${ws}s.view === "changelog"\n${ws}  ? changelogPanel(s)\n${ws}  : s.view === "home"`,
  );
  console.log("views.ts: panel 分支");
}
write("src/views.ts", views);
