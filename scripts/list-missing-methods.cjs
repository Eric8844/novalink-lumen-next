const fs = require("fs");
const text = fs.readFileSync("src/core.ts", "utf8");

const start = text.indexOf("export interface LumenCore {");
const end = text.indexOf("\n}", start);
const body = text.slice(start, end);
const want = [];
for (const line of body.split("\n")) {
  const m = /^ {2}([a-zA-Z][a-zA-Z0-9]*)\s*[<(]/.exec(line);
  if (m) want.push(m[1]);
}

function classBody(name) {
  const at = text.indexOf(`class ${name} implements LumenCore {`);
  if (at < 0) return "";
  let i = text.indexOf("{", at);
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    if (text[j] === "{") depth++;
    else if (text[j] === "}") {
      depth--;
      if (depth === 0) return text.slice(i, j);
    }
  }
  return "";
}

for (const cls of ["MockCore", "TauriCore"]) {
  const b = classBody(cls);
  const have = new Set();
  for (const m of b.matchAll(/^ {2}(?:async\s+)?([a-zA-Z][a-zA-Z0-9]*)\s*[<(]/gm)) have.add(m[1]);
  const missing = want.filter((w) => !have.has(w));
  console.log(cls, "missing:", missing.join(", "));
}
console.log("interface count", want.length);
