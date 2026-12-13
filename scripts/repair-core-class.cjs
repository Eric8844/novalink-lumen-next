const fs = require("fs");
const path = "src/core.ts";
let L = fs.readFileSync(path, "utf8").split(/\r?\n/);

const classAt = L.findIndex((l) => l.startsWith("class TauriCore"));
const classClose = L.findIndex((l, i) => i > classAt && l === "}");
if (classAt < 0 || classClose < 0) throw new Error("class markers");

const blockStart = L.findIndex(
  (l, i) => i > classClose && l.trim() === "scan(): Promise<Scene> {",
);
if (blockStart < 0) throw new Error("block start");
const restartAt = L.findIndex((l, i) => i > blockStart && l.trim() === "appRestart(): Promise<void> {");
const blockEnd = L.findIndex((l, i) => i > restartAt && l === "  }");
if (restartAt < 0 || blockEnd < 0) throw new Error("block end");
const block = L.slice(blockStart, blockEnd + 1);

// 旧演示数据整段删（从注释行到那个 ];）
const dataStart = L.findIndex((l) => l.includes("插件演示数据（浏览器预览用"));
const dataEnd = L.findIndex((l, i) => i > dataStart && l === "];");
if (dataStart < 0 || dataEnd < 0) throw new Error("demo data markers");

// 先删块，再删数据（顺序从后往前，避免下标位移）
L.splice(blockStart, blockEnd - blockStart + 1);
const ds = L.findIndex((l) => l.includes("插件演示数据（浏览器预览用"));
const de = L.findIndex((l, i) => i > ds && l === "];");
L.splice(ds, de - ds + 1);

const closeAt = L.findIndex((l, i) => i > L.findIndex((x) => x.startsWith("class TauriCore")) && l === "}");
L = [...L.slice(0, closeAt), ...block, ...L.slice(closeAt)];

fs.writeFileSync(path, L.join("\n"));
console.log("core.ts class-body repaired");
