const fs = require("fs");
const read = (p) => fs.readFileSync(p, "utf8");
const write = (p, s) => fs.writeFileSync(p, s, "utf8");

/* ---------- core.ts：三条新命令 ---------- */
let core = read("src/core.ts");
if (!core.includes("examplePlugin(")) {
  core = core.replace(
    "  pluginScaffold(id: string, name?: string): Promise<string>;",
    [
      "  pluginScaffold(id: string, name?: string): Promise<string>;",
      "  /** 生成一份示例插件；不传目录就弹窗让用户选 */",
      "  examplePlugin(dir?: string): Promise<string>;",
      "  /** 直接把示例插件装进本机插件目录，返回插件 id */",
      "  exampleInstall(): Promise<string>;",
      "  /** 把插件开发文档整份导出 */",
      "  exportDocs(dir?: string): Promise<string>;",
    ].join("\n"),
  );

  // Mock：写到内存里就行，界面照常提示
  core = core.replace(
    /(async pluginScaffold\(id: string\): Promise<string> \{\n(?:.*\n)*?)(  \}\n)/,
    (m, head, tail) => `${head}${tail}`,
  );
  core = core.replace(
    "  async pluginScaffold(id: string): Promise<string> {",
    `  async examplePlugin(dir = ""): Promise<string> {
    return dir ? \`\${dir}\\\\hello.example\` : "（预览里不真的写文件）hello.example";
  }
  async exampleInstall(): Promise<string> {
    return "hello.example";
  }
  async exportDocs(dir = ""): Promise<string> {
    return dir ? \`\${dir}\\\\novalink-plugin-docs\` : "（预览里不真的写文件）novalink-plugin-docs";
  }
  async pluginScaffold(id: string): Promise<string> {`,
  );

  core = core.replace(
    "  pluginScaffold(id: string, name?: string): Promise<string> {",
    `  examplePlugin(dir?: string): Promise<string> {
    return invoke("lumen_example_plugin", { dir: dir ?? null });
  }
  exampleInstall(): Promise<string> {
    return invoke("lumen_example_install");
  }
  exportDocs(dir?: string): Promise<string> {
    return invoke("lumen_export_docs", { dir: dir ?? null });
  }
  pluginScaffold(id: string, name?: string): Promise<string> {`,
  );
  write("src/core.ts", core);
  console.log("core.ts: 三条文档命令");
}

/* ---------- views.ts：文档页顶部一排工具按钮 ---------- */
let views = read("src/views.ts");
if (!views.includes('data-act="docs-export"')) {
  views = views.replace(
    `    <div class="head-tools">
      <button class="btn" data-act="nav" data-view="plugins">回到插件</button>
    </div>`,
    `    <div class="head-tools">
      <button class="btn" data-act="docs-example">生成示例插件</button>
      <button class="btn" data-act="docs-export">导出文档</button>
      <button class="btn" data-act="nav" data-view="plugins">回到插件</button>
    </div>`,
  );
  write("src/views.ts", views);
  console.log("views.ts: 文档页工具按钮");
}

/* ---------- main.ts：按钮行为 ---------- */
let main = read("src/main.ts");
if (!main.includes('case "docs-export"')) {
  main = main.replace(
    '      case "plugin-docs":',
    `      case "docs-example": {
        void withBusy("example", async () => {
          const dir = await core.examplePlugin();
          if (!dir) return;
          toast(\`示例插件写到 \${dir}，拷进 plugins 就能加载\`);
        });
        break;
      }
      case "docs-export": {
        void withBusy("export", async () => {
          const dir = await core.exportDocs();
          if (!dir) return;
          toast(\`文档导出到 \${dir}\`);
        });
        break;
      }
      case "plugin-docs":`,
  );
  write("src/main.ts", main);
  console.log("main.ts: 文档页按钮行为");
}
