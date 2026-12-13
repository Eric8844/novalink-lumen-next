const fs = require("fs");

let views = fs.readFileSync("src/views.ts", "utf8");

if (!views.includes('from "./dropdown"')) {
  views = views.replace('import specRaw from "../PLUGIN_SPEC.md?raw";', 'import specRaw from "../PLUGIN_SPEC.md?raw";\nimport { ddSelect } from "./dropdown";');
}

// 主页版本下拉
views = views.replace(
  `  const options = ready.length
    ? ready
        .map(
          (v) =>
            \`<option value="\${esc(v.id)}"\${v.id === picked ? " selected" : ""}>\${esc(v.id)}\${v.loader ? \` · \${esc(v.loader)}\` : ""}</option>\`,
        )
        .join("")
    : \`<option value="">还没有装好的版本</option>\`;`,
  `  const versionItems = ready.length
    ? ready.map((v) => ({ kind: "opt" as const, value: v.id, label: \`\${v.id}\${v.loader ? \` · \${v.loader}\` : ""}\` }))
    : [{ kind: "opt" as const, value: "", label: "还没有装好的版本" }];`,
);
if (!views.includes("versionItems")) throw new Error("主页版本 options 没换掉");

views = views.replace(
  `        <div class="select-wrap home-version">
          <select id="home-version" data-act="home-version"\${ready.length ? "" : " disabled"}>\${options}</select>
          \${icon("chevronDown", 15)}
        </div>`,
  `        <div class="home-version">
          \${ddSelect({
            act: "home-version",
            id: "home-version",
            items: versionItems,
            value: picked,
            disabled: !ready.length,
            cls: "dd-lg",
          })}
        </div>`,
);
if (views.includes('id="home-version" data-act="home-version"')) throw new Error("主页版本下拉没换掉");

// 加载器版本
views = views.replace(
  `              <div class="select-wrap">
                <select id="loader-ver" data-act="loader-version">
                  \${loader.versions
                    .map(
                      (v) =>
                        \`<option value="\${esc(v)}"\${(sheet.loaderVersion || loader.recommended) === v ? " selected" : ""}>\${esc(v)}\${v === loader.recommended ? "（推荐）" : ""}</option>\`,
                    )
                    .join("")}
                </select>
                \${icon("chevronDown", 14)}
              </div>`,
  `              \${ddSelect({
                act: "loader-version",
                id: "loader-ver",
                items: loader.versions.map((v) => ({
                  kind: "opt" as const,
                  value: v,
                  label: v === loader.recommended ? \`\${v}（推荐）\` : v,
                })),
                value: sheet.loaderVersion || loader.recommended || loader.versions[0] || "",
              })}`,
);
if (views.includes('data-act="loader-version"')) throw new Error("加载器下拉没换掉");

// Fabric API
views = views.replace(
  `                ? \`<div class="select-wrap">
                    <select id="api-ver" data-act="api-version">
                      \${sheet.apiVersions
                        .map(
                          (a) =>
                            \`<option value="\${esc(a.version)}"\${(sheet.api || sheet.apiVersions![0].version) === a.version ? " selected" : ""}>\${esc(a.version)}</option>\`,
                        )
                        .join("")}
                    </select>
                    \${icon("chevronDown", 14)}
                  </div>\``,
  `                ? \`\${ddSelect({
                    act: "api-version",
                    id: "api-ver",
                    items: sheet.apiVersions.map((a) => ({ kind: "opt" as const, value: a.version, label: a.version })),
                    value: sheet.api || sheet.apiVersions![0].version,
                  })}\``,
);
if (views.includes('data-act="api-version"')) throw new Error("Fabric API 下拉没换掉");

// 小输入框：用上 CSS 里已经写好的类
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
if (!views.includes("set-num")) throw new Error("小输入框没换掉");

fs.writeFileSync("src/views.ts", views, "utf8");
console.log("views.ts: 三处下拉 + 小输入框");
