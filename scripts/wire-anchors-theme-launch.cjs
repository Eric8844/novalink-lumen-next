const fs = require("fs");

const read = (f) => fs.readFileSync(f, "utf8");
const write = (f, t) => fs.writeFileSync(f, t, "utf8");
const must = (text, needle, label) => {
  if (!text.includes(needle)) throw new Error("缺少锚点：" + label);
  return text;
};

/* ---------------- 1. data.ts：LaunchPatch ---------------- */
let data = read("src/data.ts");
if (!data.includes("interface LaunchPatch")) {
  data = must(data, "export interface Env {", "Env").replace(
    "export interface Env {",
    `/** 插件通过 kernel.launchArgs 交回来的改法：jvm 插到最前、game 追加到最后、env 并进进程环境 */
export interface LaunchPatch {
  jvm?: string[];
  game?: string[];
  env?: Record<string, string>;
}

export interface Env {`,
  );
  write("src/data.ts", data);
  console.log("data.ts: LaunchPatch");
}

/* ---------------- 2. core.ts：launch 带 patch ---------------- */
let core = read("src/core.ts");
if (!core.includes("patch?: LaunchPatch")) {
  core = must(core, "export interface LumenCore {", "LumenCore");
  core = core.replace("launch(id: string): Promise<void>;", "launch(id: string, patch?: LaunchPatch | null): Promise<void>;");
  core = core.replace(
    "  async launch(id: string): Promise<void> {",
    "  async launch(id: string, _patch?: LaunchPatch | null): Promise<void> {",
  );
  core = core.replace(/this\.invoke\("lumen_launch", \{ id \}\)/, 'this.invoke("lumen_launch", { id, patch: patch ?? null })');
  core = core.replace(
    "  async launch(id: string): Promise<void> {\n    await this.invoke",
    "  async launch(id: string, patch?: LaunchPatch | null): Promise<void> {\n    await this.invoke",
  );
  if (!core.includes("LaunchPatch")) throw new Error("core.ts 没有引入 LaunchPatch");
  write("src/core.ts", core);
  console.log("core.ts: launch patch");
}

/* import 类型 */
let core2 = read("src/core.ts");
if (!/import type \{[^}]*LaunchPatch/.test(core2)) {
  core2 = core2.replace(/import type \{([^}]*)\} from "\.\/data";/, (all, names) => `import type {${names}, LaunchPatch } from "./data";`);
  write("src/core.ts", core2);
  console.log("core.ts: import LaunchPatch");
}

/* ---------------- 3. views.ts：锚点 ---------------- */
let views = read("src/views.ts");
if (!views.includes('data-mount="nav.footer"')) {
  views = must(views, '  <div class="rail-foot">', "rail-foot").replace(
    '  <div class="rail-foot">',
    '  <div class="plug-mount" data-mount="nav.footer"></div>\n  <div class="rail-foot">',
  );
  console.log("views.ts: nav.footer");
}
if (!views.includes('data-mount="versions.afterList"')) {
  views = must(views, ": versionsPanel(s);", "panel versions").replace(
    ": versionsPanel(s);",
    `: versionsPanel(s) + '<div class="plug-mount" data-mount="versions.afterList"></div>';`,
  );
  console.log("views.ts: versions.afterList");
}
if (!views.includes('data-mount="downloads.afterTabs"')) {
  views = must(views, '<div data-block="dltabs">${dlTabs(s)}</div>', "dltabs").replace(
    '<div data-block="dltabs">${dlTabs(s)}</div>',
    '<div data-block="dltabs">${dlTabs(s)}</div>\n  <div class="plug-mount" data-mount="downloads.afterTabs"></div>',
  );
  console.log("views.ts: downloads.afterTabs");
}
if (!views.includes("settings.after")) {
  const at = views.indexOf('<div class="set-body" data-block="setbody">');
  if (at < 0) throw new Error("缺少 set-body");
  const end = views.indexOf("</div>", views.indexOf("${settingsBody(s)}", at));
  const insertAt = views.indexOf("</div>", end + 6);
  const label = '${s.setTab === "game" ? "Game" : s.setTab === "look" ? "Look" : s.setTab === "account" ? "Account" : "General"}';
  views = views.slice(0, insertAt) + `\n      <div class="plug-mount" data-mount="settings.after${label}"></div>` + views.slice(insertAt);
  console.log("views.ts: settings.after*");
}
write("src/views.ts", views);

/* ---------------- 4. main.ts：重挂 + 主题 + 启动钩子 ---------------- */
let main = read("src/main.ts");
if (!main.includes("remountPlugins")) {
  main = must(main, 'import { configurePluginRuntime, dispatchHook, startPluginRuntime } from "./pluginRuntime";', "runtime import").replace(
    'import { configurePluginRuntime, dispatchHook, startPluginRuntime } from "./pluginRuntime";',
    'import { configurePluginRuntime, dispatchHook, remountPlugins, startPluginRuntime } from "./pluginRuntime";',
  );
  console.log("main.ts: import remountPlugins");
}
if (!main.includes("void remountPlugins();")) {
  main = must(main, "  syncVLists();\n}", "paintPanel tail").replace(
    "  syncVLists();\n}",
    "  syncVLists();\n  // 换页会把锚点容器整块换掉，插件得重新摆一次\n  void remountPlugins();\n}",
  );
  console.log("main.ts: paintPanel remount");
}
if (!main.includes('dispatchHook("kernel.launchArgs"')) {
  main = must(main, "async function launchGame(id: string): Promise<void> {", "launchGame").replace(
    `  try {
    await core.launch(id);
    toast(\`正在启动 \${id}\`, "ok");`,
    `  try {
    // 插件可以在这条链上改启动参数：加 JVM 参数、加游戏参数、加环境变量
    const carried = await dispatchHook("kernel.launchArgs", { versionId: id, patch: { jvm: [], game: [], env: {} } });
    const patch = carried.patch as LaunchPatch | undefined;
    await core.launch(id, patch ?? null);
    toast(\`正在启动 \${id}\`, "ok");
    void dispatchHook("kernel.afterLaunch", { versionId: id });`,
  );
  console.log("main.ts: kernel.launchArgs");
}
write("src/main.ts", main);
console.log("完成");
