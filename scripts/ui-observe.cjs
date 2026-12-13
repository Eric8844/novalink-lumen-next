const fs = require("fs");
let main = fs.readFileSync("src/main.ts", "utf8");
if (!main.includes("new MutationObserver")) {
  main = main.replace(
    "window.addEventListener(\"resize\", () => syncTabInk(panelEl));",
    `// 面板里随时会有异步内容补进来（骨架 → 真卡片），每一帧都重新对齐一次就够了
let uiSyncQueued = false;
new MutationObserver(() => {
  if (uiSyncQueued) return;
  uiSyncQueued = true;
  requestAnimationFrame(() => {
    uiSyncQueued = false;
    syncDropdowns(panelEl);
    syncTabInk(panelEl);
  });
}).observe(panelEl, { childList: true, subtree: true });

window.addEventListener("resize", () => syncTabInk(panelEl));`,
  );
  fs.writeFileSync("src/main.ts", main, "utf8");
  console.log("MutationObserver 已接上");
} else {
  console.log("已经有了");
}
