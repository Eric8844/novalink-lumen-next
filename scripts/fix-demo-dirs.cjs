const fs = require("fs");
const path = "src/core.ts";
let L = fs.readFileSync(path, "utf8").split(/\r?\n/);

const start = L.findIndex((l) => l.startsWith("function demoGameDirs(current: string): GameDirInfo[] {"));
if (start < 0) throw new Error("demoGameDirs missing");
let end = start;
while (end < L.length && L[end] !== "  ];") end += 1;
if (end >= L.length) throw new Error("array close missing");

const fn = `${L.slice(start, end + 1).join("\n")}\n}\n`;
L.splice(start, end - start + 1);

// 放到第一个类之前（它本来是模块级的助手）
const classAt = L.findIndex((l) => l.startsWith("class MockCore"));
if (classAt < 0) throw new Error("MockCore missing");
L.splice(classAt, 0, ...fn.split("\n"));

fs.writeFileSync(path, L.join("\n"));
console.log("demoGameDirs restored to module scope");
