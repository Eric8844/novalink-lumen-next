const fs = require("fs");
const path = "src/core.ts";
let text = fs.readFileSync(path, "utf8");

const blockStart = text.indexOf("\n  scan(): Promise<Scene> {");
const blockEnd = text.indexOf('  appRestart(): Promise<void> {\n    return this.invoke("lumen_app_restart");\n  }\n', blockStart);
if (blockStart < 0 || blockEnd < 0) throw new Error("block markers");
const block = text.slice(blockStart + 1, blockEnd + '  appRestart(): Promise<void> {\n    return this.invoke("lumen_app_restart");\n  }'.length);
text = text.slice(0, blockStart) + text.slice(blockEnd + '  appRestart(): Promise<void> {\n    return this.invoke("lumen_app_restart");\n  }\n'.length);

const demoAt = text.indexOf("/** 预览用的插件源码");
if (demoAt < 0) throw new Error("demo const missing");
const demo = text.slice(demoAt);
text = text.slice(0, demoAt);

// TauriCore 的类尾：文件现在就以类的最后一个 } 结尾
const closeAt = text.lastIndexOf("\n}");
if (closeAt < 0) throw new Error("class close missing");
text = text.slice(0, closeAt) + "\n" + block.trimEnd() + text.slice(closeAt);

fs.writeFileSync(path, text + "\n" + demo.trimEnd() + "\n");
console.log("reordered core.ts tail");
