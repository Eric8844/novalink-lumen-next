const fs = require("fs");

let main = fs.readFileSync("src/main.ts", "utf8");

if (!main.includes('from "./dropdown"')) {
  main = main.replace('import { player } from "./audio";', 'import { player } from "./audio";\nimport { closeDropdowns, syncDropdowns, syncTabInk } from "./dropdown";');
  console.log("main.ts: import dropdown");
}

const anchor = "  syncVLists();\n  // 换页会把锚点容器整块换掉，插件得重新摆一次\n  void remountPlugins();";
if (!main.includes("syncDropdowns(panelEl)")) {
  main = main.replace(
    anchor,
    "  syncVLists();\n  syncDropdowns(panelEl);\n  syncTabInk(panelEl);\n  // 换页会把锚点容器整块换掉，插件得重新摆一次\n  void remountPlugins();",
  );
  console.log("main.ts: 重绘后对齐");
}

if (!main.includes('case "dd-toggle":')) {
  main = main.replace(
    '    case "dl-tab":',
    `    case "dd-toggle": {
      const dd = actEl.closest(".dd");
      const willOpen = !dd?.classList.contains("is-open");
      closeDropdowns();
      if (dd && willOpen) {
        dd.classList.add("is-open");
        dd.querySelector<HTMLElement>(".dd-btn")?.setAttribute("aria-expanded", "true");
        dd.querySelector<HTMLElement>(".dd-pop")?.scrollIntoView?.({ block: "nearest" });
      }
      break;
    }
    case "dd-pick": {
      const dd = actEl.closest(".dd");
      const src = dd?.querySelector<HTMLSelectElement>("select.dd-src");
      const value = actEl.dataset.value ?? "";
      if (!dd || !src) break;
      if (src.value !== value) {
        src.value = value;
        src.dispatchEvent(new Event("change", { bubbles: true }));
      }
      syncDropdowns(dd.parentElement ?? panelEl);
      closeDropdowns();
      break;
    }
    case "dl-tab":`,
  );
  console.log("main.ts: 下拉点击分支");
}

if (!main.includes("closest?.(\".dd\")")) {
  main = main.replace(
    'document.addEventListener("keydown", (e) => {',
    `// 下拉浮层：点别处、按 Esc 都收起
document.addEventListener("pointerdown", (e) => {
  const t = e.target as HTMLElement | null;
  if (!t?.closest?.(".dd")) closeDropdowns();
});
window.addEventListener("resize", () => syncTabInk(panelEl));

document.addEventListener("keydown", (e) => {`,
  );
  console.log("main.ts: 关闭手势");
}

fs.writeFileSync("src/main.ts", main, "utf8");
