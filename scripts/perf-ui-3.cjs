const fs = require("fs");

let m = fs.readFileSync("src/main.ts", "utf8");

/* 1) change 事件：内存、线程、自动播放 */
if (!m.includes('data-act === "memory-auto"')) {
  m = m.replace(
    '  const sheet = store.sheet;',
    [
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
      '  const sheet = store.sheet;',
    ].join("\n"),
  );
  console.log("main.ts: change 分支");
}

/* 2) 保存函数，放在 toggleDownloadAsk 之前 */
if (!m.includes("async function savePerf(")) {
  m = m.replace(
    "async function toggleDownloadAsk(): Promise<void> {",
    [
      "async function savePerf(patch: { memoryAuto?: boolean; memoryMb?: number; threads?: number }): Promise<void> {",
      "  try {",
      "    store.env = await core.perfPrefs(patch);",
      "    patchBlocks(panelEl, { general: settingsGeneral(store) });",
      "  } catch (e) {",
      '    toast(problemText(e, "这项设置先没存住，再试一次。"), "warn");',
      "  }",
      "}",
      "",
      "async function saveMusicAutoplay(on: boolean): Promise<void> {",
      "  try {",
      "    store.env = await core.musicAutoplay(on);",
      "    paintMusic();",
      '    toast(on ? "以后启动时会自动放背景音乐" : "启动时不再自动播放");',
      "  } catch (e) {",
      '    toast(problemText(e, "先没存住，再试一次。"), "warn");',
      "  }",
      "}",
      "",
      "async function toggleDownloadAsk(): Promise<void> {",
    ].join("\n"),
  );
  console.log("main.ts: savePerf");
}

/* 3) 启动时自动播放 */
if (!m.includes("function startMusicWhenAllowed")) {
  m = m.replace(
    '    player.setTracks(store.env.music ?? []);',
    [
      '    player.setTracks(store.env.music ?? []);',
      "    // 上次是开着音乐关掉的，这次进来接着放；浏览器不让自动出声就等第一次点按",
      "    if (store.env.musicAutoplay && (store.env.music ?? []).length) startMusicWhenAllowed();",
    ].join("\n"),
  );
  m = m.replace(
    "/* ---------------- 音乐 ---------------- */",
    [
      "/* ---------------- 音乐 ---------------- */",
      "",
      "/**",
      " * 自动播放：先直接试一次，被浏览器拦下就等用户第一次按下再放。",
      " * 不静默重试：无声重试会被当成自动播放，反而更容易被拦。",
      " */",
      "function startMusicWhenAllowed(): void {",
      "  try {",
      "    player.playAt(0);",
      "  } catch {",
      '    /* playAt 内部失败会走 onError，这里不用再说一遍 */',
      "  }",
      "  if (player.playing) return;",
      '  window.addEventListener("pointerdown", function once() {',
      '    window.removeEventListener("pointerdown", once);',
      "    if (!player.playing) player.playAt(0);",
      "  }, { once: true });",
      "}",
    ].join("\n"),
  );
  console.log("main.ts: startMusicWhenAllowed");
}

fs.writeFileSync("src/main.ts", m, "utf8");
