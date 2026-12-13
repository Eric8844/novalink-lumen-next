const fs = require("fs");

let main = fs.readFileSync("src/main.ts", "utf8");

/* 1) store 初值 */
if (!main.includes('docsTab:')) {
  main = main.replace("const store: Store = {\n  view: \"home\",", 'const store: Store = {\n  view: "home",\n  docsTab: "spec",');
  console.log("main.ts: store.docsTab");
}

/* 2) click 分支：文档页、文档分栏、脚手架 */
if (!main.includes('case "plugin-docs":')) {
  main = main.replace(
    '      case "plugin-scan":',
    `      case "plugin-docs":
        void goto("plugdocs");
        break;
      case "plugin-docs-tab": {
        const tab = d.tab === "ext" ? "ext" : "spec";
        if (store.docsTab !== tab) {
          store.docsTab = tab;
          paintPanel();
        }
        break;
      }
      case "plugin-scaffold": {
        const input = root.querySelector<HTMLInputElement>("#new-plugin-id");
        const id = (input?.value ?? "").trim();
        if (!/^[a-z0-9]+(\\.[a-z0-9-]+)*$/.test(id)) {
          toast("插件 id 只能用小写字母、数字和点，例如 acme.hello", "warn");
          break;
        }
        void scaffoldPlugin(id);
        break;
      }
      case "plugin-scan":`,
  );
  console.log("main.ts: click 分支");
}

/* 3) scaffoldPlugin 实现，挂在 setPluginEnabled 前面 */
if (!main.includes("async function scaffoldPlugin(")) {
  main = main.replace(
    "async function setPluginEnabled(id: string, enabled: boolean): Promise<void> {",
    `async function scaffoldPlugin(id: string): Promise<void> {
  try {
    const dir = await core.pluginScaffold(id);
    toast(\`骨架写好了：\${dir}\`);
    await reloadPluginScene(false);
  } catch (e) {
    toast(problemText(e, "骨架没生成成，再试一次。"), "warn");
  }
}

async function setPluginEnabled(id: string, enabled: boolean): Promise<void> {`,
  );
  console.log("main.ts: scaffoldPlugin");
}

fs.writeFileSync("src/main.ts", main, "utf8");
