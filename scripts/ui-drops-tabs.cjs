const fs = require("fs");

/* ================= res.ts ================= */
let res = fs.readFileSync("src/res.ts", "utf8");

// 1) 引入自定义下拉
if (!res.includes('from "./dropdown"')) {
  res = res.replace('import { icon, novaMark } from "./icons";', 'import { icon, novaMark } from "./icons";\nimport { ddSelect, type DdItem } from "./dropdown";');
}

// 2) 版本选项从 <option> 片段改成结构化条目
const oldVersionOptions = res.slice(res.indexOf("function versionOptions(s: ResBrowser): string {"), res.indexOf("/* ---------------- 页面：下载 ---------------- */"));
if (!oldVersionOptions.includes("function versionOptions")) throw new Error("versionOptions 没找到");
const newVersionItems = `function versionItems(s: ResBrowser): DdItem[] {
  const home = s.homeVersion;
  const known = s.gameVersions ?? [];
  const releases = known.filter((v) => v.type === "release").map((v) => v.id);
  const snaps = known.filter((v) => v.type !== "release").map((v) => v.id);
  const base = releases.length ? releases : VERSIONS;
  const inBase = new Set(base);
  const releaseList = [...new Set([home, ...base].filter(Boolean))];
  const snapList = [...new Set([...snaps, home].filter((v) => v && !inBase.has(v)))];
  const one = (v: string): DdItem => ({ kind: "opt", value: v, label: v === home ? \`\${v} · 当前版本\` : v });
  const head: DdItem = { kind: "opt", value: "", label: "全部版本" };
  if (!snapList.length) return [head, ...releaseList.map(one)];
  // 正式版和预览版分组：老玩家想翻某个快照时不用在几百条里找
  return [
    head,
    { kind: "group", label: "正式版" },
    ...releaseList.map(one),
    { kind: "group", label: "预览版" },
    ...snapList.map(one),
  ];
}

`;
res = res.replace(oldVersionOptions, newVersionItems);

// 3) 两个筛选下拉换成自定义下拉
const oldSels = res.slice(res.indexOf("  const versionSel = pack"), res.indexOf("  return `\n  <div class=\"res-filters\">"));
if (!oldSels.includes("versionSel")) throw new Error("筛选下拉段没找到");
const newSels = `  const versionSel = pack
    ? ""
    : ddSelect({ act: "res-game", items: versionItems(s), value: s.gameVersion ?? "" });
  const loaderSel =
    s.kind !== "mod"
      ? ""
      : ddSelect({
          act: "res-loader",
          items: LOADERS.map((l) => ({ kind: "opt", value: l.id, label: l.label })),
          value: s.loader,
        });
`;
res = res.replace(oldSels, newSels);

// 4) 列表回到平铺：不再分「推荐 / 全部」两段
const oldCards = `  // 「推荐」不是卡片上的一枚标，而是列表最上面单独一段：先给推荐，再给全部
  const recs = s.items.filter((it) => it.recommended);
  const rest = s.items.filter((it) => !it.recommended);
  const cards =
    recs.length > 0 && rest.length > 0
      ? \`<div class="rcards-sec"><span>推荐</span><i></i></div>\${recs.map((it) => resCard(it)).join("")}
         <div class="rcards-sec"><span>全部</span><i></i></div>\${rest.map((it) => resCard(it)).join("")}\`
      : \`\${recs.length > 0 ? \`<div class="rcards-sec"><span>推荐</span><i></i></div>\` : ""}\${s.items.map((it) => resCard(it)).join("")}\`;`;
const newCards = `  // 列表就是一条干净的列表：推荐只是排在前面，不再单独开一段
  const cards = s.items.map((it) => resCard(it)).join("");`;
if (!res.includes(oldCards)) throw new Error("推荐分段块没找到");
res = res.replace(oldCards, newCards);

fs.writeFileSync("src/res.ts", res, "utf8");
console.log("res.ts: 下拉 + 平铺列表");

/* ================= views.ts ================= */
let views = fs.readFileSync("src/views.ts", "utf8");
if (!views.includes('from "./dropdown"')) {
  views = views.replace('import specRaw from "../PLUGIN_SPEC.md?raw";', 'import specRaw from "../PLUGIN_SPEC.md?raw";\nimport { ddSelect } from "./dropdown";');
}

// 主页版本下拉
const oldHomeOptions = `  const options = ready.length
    ? ready
        .map(
          (v) =>
            \`<option value="\${esc(v.id)}"\${v.id === picked ? " selected" : ""}>\${esc(v.id)}\${v.loader ? \` · \${esc(v.loader)}\` : ""}</option>\`,
        )
        .join("")
    : \`<option value="">还没有装好的版本</option>\`;`;
const newHomeOptions = `  const versionItems = ready.length
    ? ready.map((v) => ({ kind: "opt" as const, value: v.id, label: \`\${v.id}\${v.loader ? \` · \${v.loader}\` : ""}\` }))
    : [{ kind: "opt" as const, value: "", label: "还没有装好的版本" }];`;
if (!views.includes(oldHomeOptions)) throw new Error("主页版本 options 没找到");
views = views.replace(oldHomeOptions, newHomeOptions);

const oldHomeSel = `        <div class="select-wrap home-version">
          <select id="home-version" data-act="home-version"\${ready.length ? "" : " disabled"}>\${options}</select>
          \${icon("chevronDown", 15)}
        </div>`;
const newHomeSel = `        <div class="home-version">
          \${ddSelect({
            act: "home-version",
            id: "home-version",
            items: versionItems,
            value: picked,
            disabled: !ready.length,
            cls: "dd-lg",
          })}
        </div>`;
if (!views.includes(oldHomeSel)) throw new Error("主页版本下拉没找到");
views = views.replace(oldHomeSel, newHomeSel);

// 安装抽屉里的加载器版本下拉
const oldLoaderSel = views.slice(views.indexOf('          ? `<div class="field">\n              <label for="loader-ver">'), views.indexOf('        </div>`;\n      }`;'));
if (!oldLoaderSel.includes("loader-ver")) throw new Error("加载器版本下拉没找到");
const newLoaderSel = `          ? \`<div class="field">
              <label for="loader-ver">\${esc(loader.name)} 版本</label>
              \${ddSelect({
                act: "loader-version",
                id: "loader-ver",
                items: loader.versions.map((v) => ({
                  kind: "opt" as const,
                  value: v,
                  label: v === loader.recommended ? \`\${v}（推荐）\` : v,
                })),
                value: sheet.loaderVersion || loader.recommended || loader.versions[0] || "",
              })}
            </div>\``;
views = views.replace(oldLoaderSel, newLoaderSel);

// Fabric API 版本下拉
const oldApiSel = views.slice(views.indexOf('                ? `<div class="select-wrap">\n                    <select id="api-ver"'), views.indexOf('                : `<p class="field-hint">这个版本号暂时没有对应的 Fabric API。</p>`'));
if (!oldApiSel.includes("api-ver")) throw new Error("Fabric API 下拉没找到");
const newApiSel = `                ? \`\${ddSelect({
                    act: "api-version",
                    id: "api-ver",
                    items: sheet.apiVersions.map((a) => ({ kind: "opt" as const, value: a.version, label: a.version })),
                    value: sheet.api || sheet.apiVersions[0].version,
                  })}\``;
views = views.replace(oldApiSel, newApiSel);

// 内存 / 线程的小输入框：用上 CSS 里已经写好的类
views = views.replace(
  '<input type="checkbox" data-act="memory-auto" ${env?.memoryAuto !== false ? "checked" : ""} /><span>自动</span>',
  '<input type="checkbox" data-act="memory-auto" ${env?.memoryAuto !== false ? "checked" : ""} /><span class="set-unit">自动</span>',
);
views = views.replace(
  '<input class="num" type="number" min="512" max="65536" step="512" value="${env?.memoryMb ?? 4096}" data-act="memory-mb" ${env?.memoryAuto !== false ? "disabled" : ""} /><span>MB</span>',
  '<input class="set-num" type="number" min="512" max="65536" step="512" value="${env?.memoryMb ?? 4096}" data-act="memory-mb" ${env?.memoryAuto !== false ? "disabled" : ""} /><span class="set-unit">MB</span>',
);
views = views.replace(
  '<input class="num" type="number" min="0" max="64" step="1" value="${env?.downloadThreads ?? 0}" data-act="download-threads" /><span>路</span>',
  '<input class="set-num" type="number" min="0" max="64" step="1" value="${env?.downloadThreads ?? 0}" data-act="download-threads" /><span class="set-unit">路</span>',
);

fs.writeFileSync("src/views.ts", views, "utf8");
console.log("views.ts: 三处下拉 + 小输入框");

/* ================= main.ts ================= */
let main = fs.readFileSync("src/main.ts", "utf8");
if (!main.includes('from "./dropdown"')) {
  main = main.replace('import { player } from "./audio";', 'import { player } from "./audio";\nimport { closeDropdowns, syncDropdowns, syncTabInk } from "./dropdown";');
}

// 重画之后把按钮文案和滑块重新对齐
main = main.replace(
  "  syncVLists();\n  // 换页会把锚点容器整块换掉，插件得重新摆一次\n  void remountPlugins();",
  "  syncVLists();\n  syncDropdowns(panelEl);\n  syncTabInk(panelEl);\n  // 换页会把锚点容器整块换掉，插件得重新摆一次\n  void remountPlugins();",
);

// 点击：开/关浮层、选中一项
main = main.replace(
  '    case "dl-tab":',
  `    case "dd-toggle": {
      const dd = actEl.closest(".dd");
      const open = !dd?.classList.contains("is-open");
      closeDropdowns();
      if (dd && open) {
        dd.classList.add("is-open");
        dd.querySelector<HTMLElement>(".dd-btn")?.setAttribute("aria-expanded", "true");
        // 个子高的浮层贴到按钮下面，必要时往上翻
        const pop = dd.querySelector<HTMLElement>(".dd-pop");
        if (pop) pop.scrollTop = pop.querySelector(".is-on")?.scrollIntoView ? 0 : 0;
      }
      break;
    }
    case "dd-pick": {
      const dd = actEl.closest(".dd");
      const src = dd?.querySelector<HTMLSelectElement>("select.dd-src");
      if (!dd || !src) break;
      const value = actEl.dataset.value ?? "";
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

// 点空白处 / 按 Esc 收起下拉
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

fs.writeFileSync("src/main.ts", main, "utf8");
console.log("main.ts: 下拉交互 + 重绘后对齐");
