const fs = require("fs");
let css = fs.readFileSync("src/styles.css", "utf8");
if (!css.includes("/* ===== 0.1.3：侧栏音乐、主页标题 ===== */")) {
  css += `
/* ===== 0.1.3：侧栏音乐、主页标题 ===== */
.rail-bottom { margin-top: auto; padding-top: 12px; display: flex; flex-direction: column; gap: 8px; min-width: 0; }

.rail-music {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--r-pill);
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 11.5px;
  text-align: left;
  min-width: 0;
  transition: border-color 0.2s ease, background 0.2s ease, color 0.2s ease;
}
.rail-music:hover { border-color: var(--accent-line); background: var(--surface); color: var(--text); }
.rail-music .rm-ico { display: inline-flex; flex: 0 0 auto; color: var(--accent); }
.rail-music .rm-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rail-music.is-idle { color: var(--text-3); }
.rail-music.is-idle .rm-ico { color: var(--text-3); }
.rail-music.is-playing { border-color: var(--accent-line); color: var(--text); }

.rail-music .rm-wave { display: none; margin-left: auto; gap: 2px; align-items: flex-end; height: 11px; flex: 0 0 auto; }
.rail-music.is-playing .rm-wave { display: inline-flex; }
.rm-wave i {
  width: 2px;
  height: 100%;
  border-radius: 1px;
  background: var(--accent);
  animation: rmWave 900ms ease-in-out infinite;
  transform-origin: bottom;
}
.rm-wave i:nth-child(2) { height: 62%; animation-delay: 140ms; }
.rm-wave i:nth-child(3) { height: 82%; animation-delay: 280ms; }
@keyframes rmWave {
  0%, 100% { transform: scaleY(0.45); opacity: 0.7; }
  50% { transform: scaleY(1); opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .rm-wave i { animation: none; }
}
@media (max-width: 1080px) {
  .rail-music { justify-content: center; padding: 0; }
  .rail-music .rm-name, .rail-music .rm-wave { display: none; }
}

.home-greet { display: flex; align-items: baseline; justify-content: center; gap: 2px; }
.home-greet .hi-hello { font-weight: 650; }
.home-greet .hi-name { font-weight: 500; font-size: 0.74em; color: var(--text-3); }
.home-poem.home-sub { margin-top: 9px; font-size: 13px; color: var(--text-3); }
`;
  fs.writeFileSync("src/styles.css", css, "utf8");
  console.log("styles: rail music + greet");
} else {
  console.log("styles: already added");
}
