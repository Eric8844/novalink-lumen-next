const fs = require("fs");

let m = fs.readFileSync("src/main.ts", "utf8");

/* 1) 撤回误插在别处的分支 */
const block = [
  '  if (el.dataset.act === "memory-auto") {',
  '    void savePerf({ memoryAuto: (el as unknown as HTMLInputElement).checked });',
  '    return;',
  '  }',
  '  if (el.dataset.act === "memory-mb") {',
  '    void savePerf({ memoryMb: Number(el.value) });',
  '    return;',
  '  }',
  '  if (el.dataset.act === "download-threads") {',
  '    void savePerf({ threads: Number(el.value) });',
  '    return;',
  '  }',
  '  if (el.dataset.act === "music-autoplay") {',
  '    void saveMusicAutoplay((el as unknown as HTMLInputElement).checked);',
  '    return;',
  '  }',
].join("\n");

if (!m.includes('root.addEventListener("change"')) {
  throw new Error("找不到 change 监听");
}
// 先把所有已插入的副本删掉
m = m.split(block + "\n").join("");

/* 2) 插到真正的 change 处理器开头 */
const anchor = 'root.addEventListener("change", (e) => {\n  const el = e.target as HTMLSelectElement;\n';
if (!m.includes(anchor)) throw new Error("change 处理器锚点没了");
m = m.replace(anchor, anchor + block + "\n");

/* 3) 音乐自动播放函数放到 player.onChange 旁边 */
if (!m.includes("function startMusicWhenAllowed")) {
  m = m.replace(
    "  player.onChange = () => paintMusic();",
    [
      "  player.onChange = () => paintMusic();",
      "",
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
    ].join("\n"),
  );
}

fs.writeFileSync("src/main.ts", m, "utf8");
console.log("main.ts 修好");
