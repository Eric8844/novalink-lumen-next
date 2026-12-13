const fs = require("fs");

const css = `
/* ---- 插件商店：卡片一列到底，装着的东西看得见 ---- */
.mcards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(clamp(280px, 30vw, 380px), 1fr));
  gap: 12px;
}
.mcard {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--surface);
  transition: border-color 160ms ease, transform 160ms var(--ease, ease), box-shadow 160ms ease;
}
.mcard:hover {
  border-color: var(--line-strong);
  box-shadow: var(--shadow-sm);
  transform: translateY(-1px);
}
.mcard.is-in {
  border-color: color-mix(in srgb, var(--accent) 34%, var(--line));
}
.mcard-top {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
.mcard-name {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mcard-ver {
  font-size: 11.5px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}
.mcard-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.62;
  color: var(--ink-2);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 42px;
}
.mcard-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: auto;
}
.mcard-repo {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  color: var(--ink-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mcard-stars {
  font-size: 11.5px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}
.mcard.is-skel {
  min-height: 116px;
  gap: 10px;
}
.mcard-line {
  height: 11px;
  border-radius: 999px;
  background-image: linear-gradient(
    90deg,
    var(--surface-2) 0%,
    var(--surface-3) 40%,
    var(--surface-2) 80%
  );
  background-size: 220% 100%;
  animation: skel 1.4s linear infinite;
}
.mcard-line.w60 { width: 60%; }
.mcard-line.w90 { width: 90%; }
.mcard-line.w40 { width: 40%; }
`;

const path = "src/styles.css";
let text = fs.readFileSync(path, "utf8");
if (text.includes(".mcard-top")) {
  console.log("已有商店样式，跳过");
} else {
  text = text.replace(/\s*$/, "\n") + css;
  fs.writeFileSync(path, text, "utf8");
  console.log("styles.css: 插件商店卡片样式 +" + css.length);
}
