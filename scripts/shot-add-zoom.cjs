const fs = require("fs");
let p = fs.readFileSync("scripts/shot-ui-025.mjs", "utf8");
p = p.replace('await shot("1-download-page");', 'await shot("1-download-page");\nconst cardBox = await ev(`(() => { const b = document.querySelector(".rcards .rcard").getBoundingClientRect(); return { x: b.x - 4, y: b.y - 4, width: b.width + 8, height: b.height + 8 }; })()`);\nif (cardBox) await shot("1b-card-zoom", cardBox);');
fs.writeFileSync("scripts/shot-ui-025.mjs", p, "utf8");
console.log("ok");
