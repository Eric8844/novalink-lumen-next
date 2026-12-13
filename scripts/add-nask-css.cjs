const fs = require("fs");

/* 1) 宽屏：别把内容锁在 1180，窗口越大就该多放一点 */
let css = fs.readFileSync("src/styles.css", "utf8");
css = css.replace(
  "@media (min-width: 1340px) {\n  .panel > * {\n    max-width: 1180px;\n  }",
  "@media (min-width: 1340px) {\n  .panel > * {\n    max-width: min(1520px, 92vw);\n  }",
);

/* 2) 自己的小对话框 */
if (!css.includes(".nask-root")) {
  css += `
/* ---------- 自己的小对话框（改名 / 删除这类问一句） ---------- */
body.nask-open { overflow: hidden; }

.nask-root {
  position: fixed;
  inset: 0;
  z-index: 95;
  display: grid;
  place-items: center;
}

.nask-scrim {
  position: absolute;
  inset: 0;
  background: rgba(22, 23, 25, 0.36);
  backdrop-filter: blur(6px);
  animation: naskFade 160ms var(--ease) both;
}

.nask {
  position: relative;
  width: min(430px, calc(100vw - 48px));
  padding: 18px 20px 16px;
  border-radius: var(--r-lg);
  background: var(--surface);
  border: 1px solid var(--line);
  box-shadow: 0 40px 80px -40px rgba(0, 0, 0, 0.55);
  animation: naskIn 200ms var(--ease) both;
}

.nask-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.nask-head h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--ink);
}

.nask-x {
  margin: -4px -6px 0 0;
}

.nask-label {
  display: block;
  font-size: 12px;
  color: var(--ink-3);
  margin-bottom: 6px;
}

.nask-input {
  width: 100%;
  height: 36px;
  padding: 0 11px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--ink);
  font-size: 13px;
  outline: none;
  transition: border-color 160ms var(--ease), box-shadow 160ms var(--ease);
}

.nask-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
}

.nask-hint {
  margin: 8px 0 0;
  font-size: 11.5px;
  color: var(--ink-3);
}

.nask-msg {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  color: var(--ink-2);
}

.nask-acts {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}

.nask .btn-danger {
  color: var(--warn-ink);
  background: var(--warn-soft);
  border-color: transparent;
}

.nask .btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

@keyframes naskFade {
  from { opacity: 0; }
}

@keyframes naskIn {
  from {
    opacity: 0;
    transform: translateY(6px) scale(0.985);
  }
}

@media (prefers-reduced-motion: reduce) {
  .nask,
  .nask-scrim {
    animation: none;
  }
}
`;
}

fs.writeFileSync("src/styles.css", css, "utf8");
console.log("nask css:", css.includes(".nask-root"), "wide:", css.includes("min(1520px, 92vw)"));
