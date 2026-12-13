const fs = require("fs");
let v = fs.readFileSync("src/views.ts", "utf8");

v = v.replace(
  'function greeting(): string {',
  'function greeting(name: string): string {',
);
v = v.replace(
  "  return `${slot.hello}<span class=\"home-poem\">${esc(slot.lines[day % slot.lines.length])}</span>`;",
  "  return `<span class=\"hi-row\"><b class=\"hi-hello\">${slot.hello}</b><span class=\"hi-name\">，${esc(name)}</span></span><span class=\"home-poem\">${esc(slot.lines[day % slot.lines.length])}</span>`;",
);
v = v.replace(
  '<p class="home-hi" data-block="hello">${greeting()}，${esc(account?.name ?? env?.username ?? "玩家")}</p>',
  '<p class="home-hi" data-block="hello">${greeting(account?.name ?? env?.username ?? "玩家")}</p>',
);
fs.writeFileSync("src/views.ts", v, "utf8");
console.log("views: greeting 姓名并入首行");

let css = fs.readFileSync("src/styles.css", "utf8");
css += `
.hi-row { display: inline-flex; align-items: baseline; gap: 2px; }
.hi-hello { font-size: 15px; font-weight: 650; color: var(--text-2); letter-spacing: 0.02em; }
.hi-name { font-size: 15px; color: var(--text-3); }
`;
fs.writeFileSync("src/styles.css", css, "utf8");
console.log("styles: hi-row");
