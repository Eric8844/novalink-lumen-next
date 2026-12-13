const fs = require("fs");
let m = fs.readFileSync("src/main.ts", "utf8");
if (!m.includes("function startMusicWhenAllowed")) {
  const helper = [
    "/**",
    " * 自动播放：先直接试一次，被浏览器拦下就等用户第一次按下再放。",
    " * 不静默重试——无声重试更容易被判定成自动播放，反而放不出来。",
    " */",
    "function startMusicWhenAllowed(): void {",
    "  try {",
    "    player.playAt(0);",
    "  } catch {",
    "    /* playAt 失败会走 onError，这里不重复报 */",
    "  }",
    "  if (player.playing) return;",
    '  window.addEventListener("pointerdown", function once() {',
    '    window.removeEventListener("pointerdown", once);',
    "    if (!player.playing) player.playAt(0);",
    "  }, { once: true });",
    "}",
    "",
    "",
  ].join("\n");
  m = m.replace("function paintMusic(): void {", helper + "function paintMusic(): void {");
  fs.writeFileSync("src/main.ts", m, "utf8");
  console.log("helper 已插");
} else {
  console.log("helper 已存在");
}
