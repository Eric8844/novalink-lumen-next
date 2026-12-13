const fs = require("fs");
const path = "src/main.ts";
let L = fs.readFileSync(path, "utf8").split(/\r?\n/);

const findLine = (needle, from = 0) => {
  for (let i = from; i < L.length; i += 1) if (L[i].includes(needle)) return i;
  return -1;
};
const dropLine = (needle) => {
  const i = findLine(needle);
  if (i >= 0) L.splice(i, 1);
  return i;
};
const dropRange = (fromNeedle, toNeedle) => {
  const a = findLine(fromNeedle);
  if (a < 0) return false;
  const b = findLine(toNeedle, a);
  if (b < 0) return false;
  L.splice(a, b - a + 1);
  return true;
};

/* 1) views 的导入只剩 downloadPrefsSection */
L[findLine('import { pluginSlots, kernelSection, downloadPrefsSection } from "./views";')] =
  'import { downloadPrefsSection } from "./views";';

/* 2) store 初始化 */
{
  const a = findLine("  pluginTab: \"market\",");
  const b = findLine("  pluginPage: null,", a);
  L.splice(a, b - a + 1, "  plugins: null,", "  pluginBusy: null,", "  pluginLog: [],");
}

/* 3) paint()/applyViewBlocks 里的旧调用 */
dropLine("if (store.view === \"plugins\") ensurePluginsLoaded();");
dropLine("void mountPluginFrames();");
{
  const a = findLine('  if (store.view === "plugins") {');
  const b = findLine("    return;", a);
  L.splice(a, b - a + 1,
    '  if (store.view === "plugins") {',
    '    patchBlocks(panelEl, { plugbody: pluginBody(store) });',
    '    return;',
    '  }');
}

/* 4) goto() 的头两段（插件整页已经不存在） */
{
  const a = findLine("async function goto(view: View): Promise<void> {");
  const b = findLine("  if (store.view === view) {", a);
  L.splice(a + 1, b - a - 1, "  if (store.view === view) return;");
  const c = findLine("  if (store.view === view) {", a);
  const d = findLine("  }", c);
  L.splice(c, d - c + 1);
}

/* 5) 旧的 click 分支整段换成新的 */
{
  const a = findLine('    case "plugin-nav":');
  const b = findLine('    case "download-ask":', a);
  const c = findLine('    case "plugin-remove":', b);
  const d = findLine("      break;", findLine('    case "plugin-folder":', c));
  const tailBreak = L.indexOf("      break;", findLine('    case "plugin-note-close":', c));
  const stop = tailBreak > 0 ? tailBreak : d;
  L.splice(a, stop - a + 1,
    '    case "plugin-scan":',
    '      void scanPlugins(true);',
    '      break;',
    '    case "plugin-restart":',
    '      void restartLauncher();',
    '      break;',
    '    case "plugin-enable":',
    '      if (actEl.dataset.id) void setPluginEnabled(actEl.dataset.id, true);',
    '      break;',
    '    case "plugin-disable":',
    '      if (actEl.dataset.id) void setPluginEnabled(actEl.dataset.id, false);',
    '      break;',
    '    case "plugin-remove":',
    '      if (actEl.dataset.id) void removePluginFolder(actEl.dataset.id);',
    '      break;',
    '    case "plugin-open-folder":',
    '      if (actEl.dataset.id) void core.pluginOpenFolder(actEl.dataset.id);',
    '      break;',
    '    case "plugin-log-clear":',
    '      void clearPluginLog();',
    '      break;',
    '    case "plugin-enable-all":',
    '      void enableAllPlugins();',
    '      break;');
}

fs.writeFileSync(path, L.join("\n"));
console.log("main.ts cleaned, lines:", L.length);
