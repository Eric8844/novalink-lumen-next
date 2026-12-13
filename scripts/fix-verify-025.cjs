const fs = require("fs");
let v = fs.readFileSync("scripts/verify-ui-025.mjs", "utf8");
v = v.replace(
  'const settingsFile = path.join(process.env.APPDATA, "com.novalink.lumennext", "settings.json");',
  'const settingsFile = path.resolve("src-tauri/target/release/userdata/settings.json");',
);
v = v.replace('await sleep(900);\nconst afterAuto', 'await sleep(1200);\nconst afterAuto');
v = v.replace('await sleep(700);\n}\nconst restored', 'await sleep(1200);\n}\nconst restored');
fs.writeFileSync("scripts/verify-ui-025.mjs", v, "utf8");
console.log("verify 脚本：设置文件路径与等待时间");
