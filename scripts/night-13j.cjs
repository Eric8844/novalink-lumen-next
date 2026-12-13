const fs = require("fs");
let m = fs.readFileSync("src/main.ts", "utf8");
m = m.replace(
  `      switchPluginsTab(
        actEl.dataset.tab === "manage" ? "manage" : actEl.dataset.tab === "log" ? "log" : "market",
      );`,
  `      switchPluginsTab(
        actEl.dataset.tab === "manage"
          ? "manage"
          : actEl.dataset.tab === "log"
            ? "log"
            : actEl.dataset.tab === "docs"
              ? "docs"
              : "market",
      );`,
);
fs.writeFileSync("src/main.ts", m, "utf8");
console.log("main.ts: docs 分栏映射");

/* 侧栏按用户说的「加粗、缩小、上移」收一收 */
let css = fs.readFileSync("src/styles.css", "utf8");
css += `
/* ===== 侧栏收窄：加粗一点、字号小一点、整体上移一点 ===== */
.rail { width: 176px; padding-top: 10px; }
.rail .nav { height: 34px; font-size: 13px; font-weight: 600; letter-spacing: 0.01em; }
.rail .nav .nav-ico { width: 17px; height: 17px; }
.rail .brand { padding: 6px 10px 8px; }
.footbar { height: 44px; }
`;
fs.writeFileSync("src/styles.css", css, "utf8");
console.log("styles: rail 收窄");
