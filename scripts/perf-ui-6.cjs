const fs = require("fs");

/* ---------------- appearance.ts: 自动播放开关 ---------------- */
let a = fs.readFileSync("src/appearance.ts", "utf8");
if (!a.includes('data-act="music-autoplay"')) {
  a = a.replace(
    "  musicBusy: boolean;",
    "  musicBusy: boolean;\n  /** 启动时自动播放背景音乐 */\n  musicAutoplay: boolean;",
  );
  a = a.replace(
    '      <h2 class="sect-title">背景音乐</h2>\n      <div class="music-box">\n        <div class="music-acts">',
    [
      '      <h2 class="sect-title">背景音乐</h2>',
      '      <div class="music-box">',
      '        <div class="set-row is-switch">',
      '          <div class="set-label">',
      '            <span class="set-ic">${iconFor("play")}</span>',
      '            <div><b>启动时自动播放</b><small>打开启动器就接着放上次那首</small></div>',
      '          </div>',
      '          <div class="set-ctrl">',
      '            <label class="switch"><input type="checkbox" data-act="music-autoplay" ${s.musicAutoplay ? "checked" : ""} /><span class="knob"></span></label>',
      '          </div>',
      '        </div>',
      '        <div class="music-acts">',
    ].join("\n"),
  );
  console.log("appearance.ts: 自动播放开关");
}
fs.writeFileSync("src/appearance.ts", a, "utf8");

/* ---------------- views.ts: 状态里带上 musicAutoplay ---------------- */
let v = fs.readFileSync("src/views.ts", "utf8");
if (!v.includes("musicAutoplay: s.env?.musicAutoplay")) {
  v = v.replace(
    "    musicBusy: s.musicBusy,\n  };",
    "    musicBusy: s.musicBusy,\n    musicAutoplay: s.env?.musicAutoplay !== false,\n  };",
  );
}
fs.writeFileSync("src/views.ts", v, "utf8");

/* ---------------- main.ts: 推荐置顶 + 插件市场失效 ---------------- */
let m = fs.readFileSync("src/main.ts", "utf8");
if (!m.includes("pinRecommended(")) {
  m = m.replace(
    'import { ',
    'import { pinRecommended, ',
  );
  // 搜索结果落地时把推荐条目提到最前
  m = m.replace(
    "      items: page.items,",
    "      items: pinRecommended(page.items),",
  );
  m = m.replace(
    "      if (append) browser.items.push(...page.items);",
    "      if (append) browser.items.push(...pinRecommended(page.items));",
  );
  console.log("main.ts: 推荐置顶");
}
if (!m.includes("store.pluginMarket = null;")) {
  m = m.replace(
    "    await core.pluginRemove(id);\n    await reloadPluginScene(false);",
    "    await core.pluginRemove(id);\n    // 商店卡片上的「已安装」是跟着目录算的，删完得重取一次\n    store.pluginMarket = null;\n    await reloadPluginScene(false);",
  );
  console.log("main.ts: 商店失效");
}
fs.writeFileSync("src/main.ts", m, "utf8");
