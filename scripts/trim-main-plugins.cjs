const fs = require("fs");
const path = "src/main.ts";
let text = fs.readFileSync(path, "utf8");
const before = text.length;

/* 1) 去掉旧的宿主 import 与已删除的 views 导出 */
text = text.replace(/^import \{[^}]*\} from "\.\/pluginHost";\r?\n/m, "");
for (const name of ["pluginAction", "pluginSearch", "pluginSlots", "kernelSection"]) {
  text = text.replace(new RegExp(`\\n\\s*${name},`, "g"), "");
}

/* 2) 删掉整段旧插件逻辑：switchPluginTab … syncPluginStyles 之后的下一个顶层函数 */
const start = text.indexOf("function switchPluginTab(");
if (start < 0) throw new Error("switchPluginTab not found");
const tail = text.indexOf("\nfunction refreshPluginSlots(", start);
let end = text.indexOf("\nasync function syncPluginStyles(", start);
if (end < 0) throw new Error("syncPluginStyles not found");
end = text.indexOf("\n}", end);
end = text.indexOf("\n", end + 2);
if (end < 0) end = text.length;
text = text.slice(0, start) + text.slice(end + 1);

/* 3) store 初始化里的旧插件字段换成新的三个 */
text = text.replace(
  /\n\s*\/\*\*[^\n]*\*\/\s*\n\s*pluginTab: "(?:market|manage)":/g,
  "",
);
const storeOld = text.match(/\n\s*pluginTab: "market" \| "manage" \| "docs",[\s\S]*?pluginPage: null,/);
if (storeOld) {
  text = text.replace(
    storeOld[0],
    '\n  plugins: null,\n  pluginBusy: null,\n  pluginLog: [],',
  );
}

/* 4) goto() 里清插件页的两行 */
text = text.replace(/\n\s*if \(store\.pluginPage\) store\.pluginPage = null;/, "");
text = text.replace(/\n\s*const leftPluginPage = store\.pluginPage !== null;/, "");

fs.writeFileSync(path, text);
console.log("main.ts trimmed", before, "->", text.length);
