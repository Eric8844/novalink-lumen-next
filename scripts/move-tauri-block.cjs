const fs = require("fs");
const path = "src/core.ts";
let text = fs.readFileSync(path, "utf8");

const startMarker = "\n  scan(): Promise<Scene> {\n    return this.invoke(\"lumen_plugins_scan\");\n  }";
const start = text.indexOf(startMarker);
if (start < 0) throw new Error("tauri block start missing");
const endMarker = "  appRestart(): Promise<void> {\n    return this.invoke(\"lumen_app_restart\");\n  }\n";
const endAt = text.indexOf(endMarker, start);
if (endAt < 0) throw new Error("tauri block end missing");
const block = text.slice(start + 1, endAt + endMarker.length);
text = text.slice(0, start) + "\n" + text.slice(endAt + endMarker.length);

// 放到 TauriCore 类的最后（文件末尾的那个类）
const classAt = text.indexOf("class TauriCore");
if (classAt < 0) throw new Error("TauriCore missing");
const cut = text.lastIndexOf("\n}");
text = text.slice(0, cut) + "\n" + block.trimEnd() + "\n" + text.slice(cut);

fs.writeFileSync(path, text);
console.log("tauri plugin block relocated");
