const fs = require("fs");

/* ---------- 1) 欢迎层居中：flex 在正式包里没对齐，改 grid 居中 ---------- */
let css = fs.readFileSync("src/styles.css", "utf8");
const oldRule = `.welcome-layer.is-on {
  display: flex;`;
if (css.includes(oldRule)) {
  css = css.replace(oldRule, `.welcome-layer.is-on {
  display: grid;
  place-items: center;`);
  console.log("css: welcome-layer → grid 居中");
}
if (!css.includes(".welcome-canvas")) {
  css += `
/* 欢迎层的内容块：自己再居中一次，避免外层对齐被别的规则打断 */
.welcome-layer > .welcome {
  display: flex;
  justify-content: center;
  width: 100%;
  max-height: 100%;
}
.welcome-layer .wn-card {
  margin-inline: auto;
}
`;
  console.log("css: .welcome 显式居中");
}

/* ---------- 2) 问候语：按时段配一句诗 ---------- */
let views = fs.readFileSync("src/views.ts", "utf8");
const oldGreeting = `function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return "夜深了";
  if (hour < 11) return "早上好";
  if (hour < 14) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}`;
const newGreeting = `/** 一天分六段，每段几句短诗；不用生僻字，读起来像人说的话 */
const POEMS: { until: number; hello: string; lines: string[] }[] = [
  {
    until: 5,
    hello: "夜深了",
    lines: ["灯还亮着，世界已经睡了。", "月亮知道你没睡，它也没走。", "把没做完的事留给明天，明天它还在。"],
  },
  {
    until: 11,
    hello: "早上好",
    lines: ["晨光落在窗沿上，慢慢来。", "今天很长，够你把想做的事做一半。", "先喝口水，再看屏幕。"],
  },
  {
    until: 14,
    hello: "中午好",
    lines: ["日头正高，别把自己也烤干。", "吃口热饭，模组不会跑。", "下午还长，不着急。"],
  },
  {
    until: 18,
    hello: "下午好",
    lines: ["光在慢慢变软，事情也在变顺。", "这一局打完，起来走两步。", "把想改的存档先存一下，再动手。"],
  },
  {
    until: 22,
    hello: "晚上好",
    lines: ["夜里适合做点自己的事。", "屏幕的光，刚好够照亮手边。", "今天能到这儿，已经不错了。"],
  },
  {
    until: 24,
    hello: "夜深了",
    lines: ["再玩一会儿就睡，真的。", "窗外很安静，正好想想明天。", "存档记得关，明天再开。"],
  },
];

function greeting(): string {
  const hour = new Date().getHours();
  const slot = POEMS.find((p) => hour < p.until) ?? POEMS[POEMS.length - 1];
  // 同一天同一时段固定一句，跨天换一句：用日期做种子，读起来是「今天的诗」
  const day = Math.floor(Date.now() / 86_400_000);
  return \`\${slot.hello}<span class="home-poem">\${esc(slot.lines[day % slot.lines.length])}</span>\`;
}`;
if (views.includes(oldGreeting)) {
  views = views.replace(oldGreeting, newGreeting);
  console.log("views.ts: 问候语换成诗句");
} else {
  console.log("views.ts: 没找到旧问候语（跳过）");
}

/* 诗句的样式与入场动画 */
if (!css.includes(".home-poem")) {
  css += `
.home-hi {
  display: flex;
  flex-direction: column;
  gap: 6px;
  animation: hiIn 520ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.home-poem {
  display: block;
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: var(--muted);
  animation: poemIn 900ms cubic-bezier(0.22, 1, 0.36, 1) 90ms both;
}
@keyframes hiIn {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: none; }
}
@keyframes poemIn {
  from { opacity: 0; transform: translateY(10px); filter: blur(1px); }
  to { opacity: 1; transform: none; filter: none; }
}
@media (prefers-reduced-motion: reduce) {
  .home-hi, .home-poem { animation: none; }
}
`;
  console.log("css: 诗句动画");
}

fs.writeFileSync("src/styles.css", css, "utf8");
fs.writeFileSync("src/views.ts", views, "utf8");
