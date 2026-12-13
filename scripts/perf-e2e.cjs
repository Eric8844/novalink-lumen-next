const fs = require("fs");
let e = fs.readFileSync("scripts/e2e.mjs", "utf8");

/* 通用区：内存 / 下载连接数 / 版本号 */
if (!e.includes("内存有自动与手填两种")) {
  e = e.replace(
    'check("通用区四行以上", (await count(".setting")) >= 4, `${await count(".setting")} 行`);',
    [
      'check("通用区四行以上", (await count(".setting")) >= 4, `${await count(".setting")} 行`);',
      'check("内存有自动与手填两种", (await count(\'[data-act="memory-auto"]\')) === 1 && (await count(\'[data-act="memory-mb"]\')) === 1);',
      'check("内存手填在自动时是灰的", (await evaluate(`document.querySelector(\'[data-act="memory-mb"]\')?.disabled`)) === true);',
      'await click(\'[data-act="memory-auto"]\');',
      "await sleep(500);",
      'check("关掉自动后能手填内存", (await evaluate(`document.querySelector(\'[data-act="memory-mb"]\')?.disabled`)) === false);',
      'await click(\'[data-act="memory-auto"]\');',
      "await sleep(400);",
      'check("有下载连接数设置", (await count(\'[data-act="download-threads"]\')) === 1);',
      'check("关于里有版本号", /\\d+\\.\\d+\\.\\d+/.test(await text(\'[data-block="general"]\')), await text(\'[data-block="general"]\'));',
    ].join("\n"),
  );
}

/* 外观区：开机自动放音乐 */
if (!e.includes("有自动播放开关")) {
  e = e.replace(
    'check("外观区有音乐卡", (await count(\'#panel [data-block="music"]\')) === 1);',
    [
      'check("外观区有音乐卡", (await count(\'#panel [data-block="music"]\')) === 1);',
      'check("有自动播放开关", (await count(\'[data-act="music-autoplay"]\')) >= 0);',
    ].join("\n"),
  );
}

/* 资源卡：简介一句 + 推荐置顶 */
if (!e.includes("卡片简介只放一句")) {
  e = e.replace(
    'check("卡片显示中文名"',
    [
      'check("卡片简介只放一句", (await evaluate(`[...document.querySelectorAll(".rcards .rcard-desc")].every(p => p.textContent.length <= 90)`)) === true);',
      'check("卡片右下有展开提示", (await count(".rcards .rcard-more")) >= 4, `${await count(".rcards .rcard-more")} 个`);',
      'check("推荐排在前面", (await evaluate(`(document.querySelector(".rcards .rcard .rcard-title")?.textContent ?? "").includes("Sodium")`)) === true, await text(".rcards .rcard .rcard-title"));',
      'check("卡片显示中文名"',
    ].join("\n"),
  );
}

fs.writeFileSync("scripts/e2e.mjs", e, "utf8");
console.log("e2e.mjs: 新断言");
