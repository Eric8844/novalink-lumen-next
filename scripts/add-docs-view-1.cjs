const fs = require("fs");

/* ---------- data.ts：新增 plugdocs 视图 ---------- */
let data = fs.readFileSync("src/data.ts", "utf8");
if (!data.includes('| "plugdocs"')) {
  data = data.replace('  | "plugins";', '  | "plugins"\n  | "plugdocs";');
  console.log("data.ts: View 加 plugdocs");
}
if (!data.includes('plugdocs: "插件文档"')) {
  data = data.replace('  plugins: "插件",\n};', '  plugins: "插件",\n  plugdocs: "插件文档",\n};');
  console.log("data.ts: VIEW_TITLE 加 plugdocs");
}
fs.writeFileSync("src/data.ts", data, "utf8");

/* ---------- raw.d.ts ---------- */
fs.writeFileSync(
  "src/raw.d.ts",
  '// Vite 的 ?raw 把文件内容当字符串导进来\n' +
    'declare module "*?raw" {\n' +
    "  const text: string;\n" +
    "  export default text;\n" +
    "}\n",
  "utf8",
);
console.log("src/raw.d.ts 已写入");
