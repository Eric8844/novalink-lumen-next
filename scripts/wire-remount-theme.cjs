const fs = require("fs");
const read = (f) => fs.readFileSync(f, "utf8");
const write = (f, t) => fs.writeFileSync(f, t, "utf8");
const must = (t, n, l) => {
  if (!t.includes(n)) throw new Error("缺少锚点：" + l);
  return t;
};

/* 1. runtime：remountPlugins */
let rt = read("src/pluginRuntime.ts");
if (!rt.includes("export async function remountPlugins(")) {
  rt = must(rt, "export function pluginInstances(): string[] {", "pluginInstances").replace(
    "export function pluginInstances(): string[] {",
    `/** 界面换了（换页、切分区），锚点容器是新的：把每处挂载重新摆一遍 */
export async function remountPlugins(): Promise<void> {
  const plugins = new Map<string, PluginView>();
  for (const inst of instances.values()) {
    plugins.set(inst.id, { id: inst.id } as PluginView);
  }
  for (const [id, inst] of instances) {
    const view = plugins.get(id);
    if (!view) continue;
    for (const decl of inst.mounts) {
      if (decl.point === "*") continue;
      const el = document.querySelector<HTMLElement>(\`[data-mount="\${decl.point}"]\`);
      if (!el) continue;
      if (el.dataset.plugMounted === "1") continue;
      await mountOne(view, inst, decl);
      el.dataset.plugMounted = "1";
    }
    for (const decl of inst.mounts) {
      if (decl.point !== "*") continue;
      try {
        await decl.render(document.body, inst.host);
      } catch (e) {
        await fail(id, "mount", e);
      }
    }
  }
}

export function pluginInstances(): string[] {`,
  );
  /* mountOne 里记录标记，避免重复摆 */
  rt = rt.replace(
    `    el.classList.add("plug-mounted");
    await decl.render(el, instance.host);`,
    `    el.innerHTML = "";
    el.classList.add("plug-mounted");
    el.dataset.plugMounted = "1";
    await decl.render(el, instance.host);`,
  );
  /* clearMounts 也要清标记 */
  rt = rt.replace(
    `  document.querySelectorAll<HTMLElement>("[data-mount]").forEach((el) => {
    el.innerHTML = "";
    el.classList.remove("plug-mounted");
  });`,
    `  document.querySelectorAll<HTMLElement>("[data-mount]").forEach((el) => {
    el.innerHTML = "";
    el.classList.remove("plug-mounted");
    delete el.dataset.plugMounted;
  });`,
  );
  write("src/pluginRuntime.ts", rt);
  console.log("runtime: remountPlugins");
}

/* 2. main：LaunchPatch 类型 + 主题钩子 */
let main = read("src/main.ts");
if (!/import type \{[^}]*LaunchPatch/.test(main) && !/import \{[^}]*LaunchPatch[^}]*\} from "\.\/data"/.test(main)) {
  const at = main.indexOf('from "./data"');
  const start = main.lastIndexOf("import", at);
  const line = main.slice(start, main.indexOf("\n", at));
  if (!/LaunchPatch/.test(line)) {
    const patched = line.replace(/import (type )?\{([^}]*)\} from "\.\/data";/, (all, type, names) => all.replace(`{${names}}`, `{${names}, LaunchPatch }`));
    main = main.replace(line, patched);
    console.log("main.ts: import LaunchPatch");
  }
}

if (!main.includes('dispatchHook("ui.themeChanged"')) {
  const at = main.indexOf("async function setAppearance(");
  if (at < 0) throw new Error("没有 setAppearance");
  const bodyStart = main.indexOf("{", at);
  let depth = 0;
  let end = bodyStart;
  for (let i = bodyStart; i < main.length; i += 1) {
    if (main[i] === "{") depth += 1;
    else if (main[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  const body = main.slice(bodyStart, end);
  const hookCall = `\n  // 主题换了：插件可以跟着换配色；样式文件在加载时已经注入，这里只通知\n  void dispatchHook("ui.themeChanged", { theme: store.env?.theme ?? "light", accent: store.env?.accent ?? "" });\n`;
  main = main.slice(0, end) + hookCall + main.slice(end);
  write("src/main.ts", main);
  console.log("main.ts: ui.themeChanged");
} else {
  write("src/main.ts", main);
}
