/* views.ts 是 CRLF：先统一成 LF 再打补丁，避免字符串匹配不上 */
const fs = require("fs");
const file = "src/views.ts";
let text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");

const edits = [
  ["  KernelPlugin,\n", "", "drop KernelPlugin"],
  [
    "  PluginInfo,\n  PluginMarketItem,\n  PluginState,\n",
    "  PluginLogEntry,\n  PluginView,\n  Scene,\n",
    "plugin types",
  ],
  ["    ${pluginNavItems(s)}\n", "", "rail: no plugin pages"],
  ["  if (s.pluginPage) return pluginPagePanel(s);\n", "", "panel: no plugin page"],
  [
    '<div data-block="plugslots">${pluginSlots(s, "home")}</div>',
    '<div class="plug-mount" data-mount="home.afterCards"></div>',
    "home anchor",
  ],
];

for (const [from, to, label] of edits) {
  if (!text.includes(from)) {
    console.error("MISS", label);
    continue;
  }
  text = text.split(from).join(to);
  console.log("ok", label);
}

fs.writeFileSync(file, text, "utf8");
console.log("views.ts lines:", text.split("\n").length);
