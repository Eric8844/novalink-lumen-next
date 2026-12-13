const fs = require("fs");
const path = require("path");

const home = process.env.APPDATA;
const dest = path.join(home, "com.novalink.lumennext", "plugins");
fs.mkdirSync(dest, { recursive: true });

const src = "examples/plugins";
for (const dir of fs.readdirSync(src)) {
  const full = path.join(src, dir);
  if (!fs.statSync(full).isDirectory()) continue;
  const toml = fs.readFileSync(path.join(full, "plugin.toml"), "utf8");
  const m = /^id\s*=\s*"([^"]+)"/m.exec(toml);
  if (!m) {
    console.log("skip", dir, "(no id)");
    continue;
  }
  const id = m[1];
  const target = path.join(dest, id);
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(full, target, { recursive: true });
  console.log("installed", id, "<-", dir);
}
// 清掉上一轮留下的禁用标记与日志，保证这次从干净状态开始
for (const name of ["plugin-disabled.json", "plugin-heal.json", "plugin.log", "plugin.log.1"]) {
  const p = path.join(dest, name);
  if (fs.existsSync(p)) {
    fs.rmSync(p);
    console.log("cleaned", name);
  }
}
console.log("plugins dir:", dest);
