const fs = require("fs");

const css = `
/* ---------- 插件：脚手架一行 / 页脚 / 自愈日志 ---------- */
.plug-new {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin: 0 0 12px;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
}
.plug-new-input {
  flex: 0 1 260px;
  min-width: 160px;
  height: 32px;
  padding: 0 10px;
  font: inherit;
  font-size: 13px;
  color: var(--ink);
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 9px;
  transition: border-color 200ms ease, background-color 200ms ease;
}
.plug-new-input::placeholder { color: var(--ink-3); }
.plug-new-input:focus {
  outline: none;
  border-color: var(--accent);
  background: var(--surface);
}
.plug-new-hint { font-size: 12px; color: var(--ink-3); }
.plug-foot {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
  font-size: 12px;
  color: var(--ink-3);
}
.plug-foot code { font-size: 11.5px; color: var(--ink-2); }
.plug-log-rows { display: flex; flex-direction: column; }
.plug-log-row {
  display: grid;
  grid-template-columns: 96px 62px minmax(0, 1fr);
  gap: 10px;
  align-items: baseline;
  padding: 9px 16px;
  border-top: 1px solid var(--line);
  font-size: 12.5px;
}
.plug-log-row:first-child { border-top: 0; }
.plug-log-at { color: var(--ink-3); font-variant-numeric: tabular-nums; }
.plug-log-id { color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; }
.plug-log-kind { color: var(--danger, #c0392b); font-size: 12px; }
.plug-log-msg { color: var(--ink); overflow-wrap: anywhere; }
.plug-log-none { margin: 0; padding: 14px 16px; font-size: 12.5px; color: var(--ink-3); }
`;

let css2 = fs.readFileSync("src/styles.css", "utf8");
if (css2.includes(".plug-new {")) {
  console.log("已经补过，跳过");
} else {
  fs.appendFileSync("src/styles.css", css, "utf8");
  console.log("appended", css.length);
}
