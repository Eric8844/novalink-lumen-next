const fs = require("fs");
let m = fs.readFileSync("src/main.ts", "utf8");

/* store 里加一条「刚结束」的任务，进度页能看见刚刚跑完的那一次 */
if (!m.includes("recentTasks:")) {
  m = m.replace("  tasks: [],\n", "  tasks: [],\n  recentTasks: [],\n");
  console.log("main.ts: recentTasks 初值");
}

m = m.replace(
  `      // 这一条装完（或不装了），骨架行就该撤掉
      if (store.installing) {`,
  `      // 跑完的先在「刚结束」里留一会儿：用户往往是回来才看进度页的
      store.recentTasks = [Object.assign({}, t), ...store.recentTasks.filter((r) => r.id !== t.id)].slice(0, 4);
      // 这一条装完（或不装了），骨架行就该撤掉
      if (store.installing) {`,
);

fs.writeFileSync("src/main.ts", m, "utf8");

/* views：进度页加「刚结束」一栏 */
let v = fs.readFileSync("src/views.ts", "utf8");
if (!v.includes("function histRecent")) {
  v = v.replace(
    "function histLive(s: Store): string {",
    `/** 刚结束的几件：成功/失败/停下都留着，点了能看它当时卡在哪一步 */
function histRecent(s: Store): string {
  const rows = (s.recentTasks ?? []).filter((t) => t.state !== "running");
  if (!rows.length) return "";
  return \`<div class="hist-recent">
    <div class="hist-sec-h">刚结束</div>
    \${rows
      .map(
        (t) => \`<div class="hist-recent-row is-\${esc(t.state)}">
      <span class="hist-recent-ic">\${icon(t.state === "done" ? "check" : t.state === "cancelled" ? "xCircle" : "warn", 14)}</span>
      <div class="hist-recent-main">
        <span class="ellip">\${esc(t.label)}</span>
        <span class="hist-recent-phase ellip">\${esc(t.error || t.phase) || "—"}</span>
      </div>
      <span class="hist-recent-pct">\${t.state === "done" ? "完成" : t.state === "cancelled" ? "停下" : "没成功"}</span>
    </div>\`,
      )
      .join("")}
  </div>\`;
}

function histLive(s: Store): string {`,
  );
  v = v.replace("  return `${histLive(s)}", "  return `${histLive(s)}${histRecent(s)}");
  console.log("views.ts: histRecent");
}
fs.writeFileSync("src/views.ts", v, "utf8");
