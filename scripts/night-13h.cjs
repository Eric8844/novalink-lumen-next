const fs = require("fs");
let m = fs.readFileSync("src/main.ts", "utf8");

if (!m.includes('case "docs-example"')) {
  m = m.replace(
    `    case "plugin-scaffold": {`,
    `    case "docs-example":
      await runDocTask("example");
      break;
    case "docs-example-install":
      await runDocTask("install");
      break;
    case "docs-export":
      await runDocTask("export");
      break;
    case "plugin-scaffold": {`,
  );
  console.log("main.ts: 文档按钮分支");
}

if (!m.includes("async function runDocTask")) {
  m = m.replace(
    "async function scaffoldPlugin(",
    `/** 「生成示例插件 / 导出文档」这类一次性的活：按钮先锁住，做完给一句人话 */
async function runDocTask(kind: "example" | "install" | "export"): Promise<void> {
  if (store.docBusy) return;
  store.docBusy = kind;
  paintPanel({ force: true });
  try {
    if (kind === "example") {
      const dir = await core.examplePlugin();
      toast(\`示例插件写好了：\${dir}\`);
    } else if (kind === "install") {
      const id = await core.exampleInstall();
      toast(\`已经装进来：\${id}\`);
      await reloadPluginScene(false);
    } else {
      const dir = await core.exportDocs();
      toast(\`文档导出好了：\${dir}\`);
    }
  } catch (e) {
    toast(problemText(e, "这一步没做成，再试一次。"), "warn");
  } finally {
    store.docBusy = null;
    if (store.view === "plugins") paintPanel({ force: true });
  }
}

async function scaffoldPlugin(`,
  );
  console.log("main.ts: runDocTask");
}

/* store: docBusy */
let v = fs.readFileSync("src/views.ts", "utf8");
if (!v.includes("docBusy")) {
  v = v.replace("  pluginsTab: ", "  docBusy: \"example\" | \"install\" | \"export\" | null;\n  pluginsTab: ");
  fs.writeFileSync("src/views.ts", v, "utf8");
  console.log("views: Store.docBusy");
}
if (!m.includes("docBusy:")) {
  m = m.replace("  pluginsTab: \"market\",", "  docBusy: null,\n  pluginsTab: \"market\",");
  console.log("main: docBusy 初值");
}
fs.writeFileSync("src/main.ts", m, "utf8");
