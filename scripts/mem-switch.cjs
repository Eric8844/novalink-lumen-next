const fs = require("fs");
let v = fs.readFileSync("src/views.ts", "utf8");
const before = v;
v = v.replace(
  `<label class="set-mini"><input type="checkbox" data-act="memory-auto" \${env?.memoryAuto !== false ? "checked" : ""} /><span class="set-unit">自动</span></label>`,
  `<span class="set-mini"><button class="switch\${env?.memoryAuto !== false ? " is-on" : ""}" role="switch" aria-checked="\${env?.memoryAuto !== false}" aria-label="自动决定内存" data-act="memory-auto"></button><span class="set-unit">自动</span></span>`,
);
if (v === before) throw new Error("内存开关没换掉");
fs.writeFileSync("src/views.ts", v, "utf8");
console.log("views.ts: 内存自动开关换胶囊");

let m = fs.readFileSync("src/main.ts", "utf8");
const b2 = m;
m = m.replace(
  `  if (el.dataset.act === "memory-auto") {
    void savePerf({ memoryAuto: (el as unknown as HTMLInputElement).checked });
    return;
  }
`,
  "",
);
m = m.replace(
  '    case "music-autoplay":',
  `    case "memory-auto": {
      const on = !store.env?.memoryAuto;
      void savePerf({ memoryAuto: on });
      break;
    }
    case "music-autoplay":`,
);
if (m === b2) throw new Error("main 内存开关没改上");
fs.writeFileSync("src/main.ts", m, "utf8");
console.log("main.ts: 内存开关走 click");
