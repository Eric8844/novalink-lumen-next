const fs = require("fs");
const path = "src/main.ts";
let text = fs.readFileSync(path, "utf8");

const block = `
/* ------------------------------------------------------------------ *
 * 插件：扫描、启停、自愈日志、重启
 * ------------------------------------------------------------------ */

/** 扫一遍插件目录。quiet 为真时不弹「已是最新」这类完成提示。 */
async function scanPlugins(talk = false): Promise<void> {
  try {
    store.plugins = await core.scan();
  } catch (e) {
    toast(problemText(e, "没能读到插件目录，稍后再试一次。"), "bad");
    return;
  }
  const entries = await readPluginLog();
  store.pluginLog = entries;
  if (store.view === "plugins") paintPanel();
  if (talk) {
    const n = store.plugins ? store.plugins.plugins.length : 0;
    toast(n ? \`认出了 \${n} 个插件\` : "插件目录还是空的");
  }
}

async function readPluginLog(): Promise<PluginLogEntry[]> {
  try {
    return await core.pluginLog(40);
  } catch {
    return [];
  }
}

/** 渲染挂在 DOM 上的界面，并把当前主题/状态推给它们。 */
async function mountPlugins(): Promise<void> {
  if (store.plugins?.restartRecommended) return;
  await mountPluginUi();
}

async function applyPluginStyles(): Promise<void> {
  const scene = store.plugins;
  if (!scene) {
    clearPluginStyles();
    return;
  }
  for (const plugin of scene.plugins) {
    if (!plugin.enabled) {
      clearPluginStyle(plugin.id);
      continue;
    }
    try {
      const css = await core.pluginStyle(plugin.id);
      if (css) applyPluginStyle(plugin.id, css);
      else clearPluginStyle(plugin.id);
    } catch {
      clearPluginStyle(plugin.id);
    }
  }
}

/** 重新加载：清掉旧样式与旧钩子，再扫一遍、重新挂载。 */
async function reloadPlugins(): Promise<void> {
  clearPluginStyles();
  for (const id of hookPlugins()) {
    clearPluginHooks(id);
  }
  await scanPlugins();
  await applyPluginStyles();
  await mountPlugins();
}

async function setPluginEnabled(id: string, enabled: boolean): Promise<void> {
  store.pluginBusy = id;
  paintPluginsQuick();
  try {
    await core.pluginSetEnabled(id, enabled);
    await scanPlugins();
    if (enabled) {
      await applyPluginStyles();
      await mountPlugins();
    } else {
      clearPluginStyle(id);
      clearPluginHooks(id);
      await mountPlugins();
    }
    toast(enabled ? "已经重新启用，正在加载" : "已经停用，它不会再被加载");
  } catch (e) {
    toast(problemText(e, "这一步没成，稍后再试一次。"), "bad");
  } finally {
    store.pluginBusy = null;
    paintPluginsQuick();
  }
}

async function enableAllPlugins(): Promise<void> {
  const scene = store.plugins;
  if (!scene) return;
  for (const plugin of scene.plugins) {
    if (plugin.enabled) continue;
    try {
      await core.pluginSetEnabled(plugin.id, true);
    } catch {
      /* 一个失败不影响其它的 */
    }
  }
  await reloadPlugins();
  toast("都重新试过了，出问题的还会自己退场");
}

async function removePluginFolder(id: string): Promise<void> {
  store.pluginBusy = id;
  paintPluginsQuick();
  try {
    await core.pluginRemove(id);
    clearPluginStyle(id);
    clearPluginHooks(id);
    await scanPlugins();
    await mountPlugins();
    toast("插件已经删掉了");
  } catch (e) {
    toast(problemText(e, "删不掉，可能文件正被别的程序占着。"), "bad");
  } finally {
    store.pluginBusy = null;
    paintPluginsQuick();
  }
}

async function clearPluginLog(): Promise<void> {
  try {
    await core.pluginClearLog();
  } catch {
    /* 清不掉也无所谓，界面照样刷 */
  }
  store.pluginLog = [];
  paintPluginsQuick();
}

async function restartLauncher(): Promise<void> {
  try {
    await core.appRestart();
  } catch (e) {
    toast(problemText(e, "没能自己重启，请手动关掉再打开。"), "bad");
  }
}

/** 只重画插件页那一块，不整页闪。 */
function paintPluginsQuick(): void {
  if (store.view !== "plugins") return;
  patchBlocks(panelEl, { plugbody: pluginBody(store) });
}

/* ------------------------------------------------------------------ *
 * 整合包
 * ------------------------------------------------------------------ */

async function installPack(projectId: string, versionId: string): Promise<void> {
  const busy = document.querySelector(\`[data-act="pack-install"][data-version="\${versionId}"]\`);
  busy?.classList.add("is-busy");
  try {
    const made = await core.packInstall(projectId, versionId);
    await loadVersions();
    toast(\`「\${made.id}」装好了，可以直接启动\`, "ok", 4200);
    if (store.view !== "versions" && store.view !== "home") await goto("versions");
    else paintPanel();
  } catch (e) {
    toast(problemText(e, "整合包没能装成版本，稍后再试一次。"), "bad");
  } finally {
    busy?.classList.remove("is-busy");
  }
}

async function importPack(): Promise<void> {
  let path: string | null = null;
  try {
    path = await core.pickPack();
  } catch (e) {
    toast(problemText(e, "打不开文件选择窗口。"), "bad");
    return;
  }
  if (!path) return;
  await importPackFile(path);
}

async function importPackFile(path: string): Promise<void> {
  setDropVeil(false);
  try {
    const made = await core.packImport(path);
    await loadVersions();
    toast(\`「\${made.id}」装好了，可以直接启动\`, "ok", 4200);
    if (store.view !== "versions" && store.view !== "home") await goto("versions");
    else paintPanel();
  } catch (e) {
    toast(problemText(e, "这个包没能装成版本，检查一下文件再试。"), "bad");
  }
}

/* ------------------------------------------------------------------ *
 * 老版本清单：下载页的「游戏版本」下拉要有全部正式版和预览版
 * ------------------------------------------------------------------ */

async function loadGameVersions(): Promise<void> {
  try {
    store.gameVersions = await core.gameVersions();
  } catch {
    store.gameVersions = [];
  }
}

/* ------------------------------------------------------------------ *
 * 把 .zip / .mrpack 拖进窗口就装
 * ------------------------------------------------------------------ */

function setDropVeil(on: boolean): void {
  const veil = document.getElementById("drop-veil");
  if (!veil) return;
  veil.classList.toggle("is-on", on);
}

function initDrop(): void {
  const tauri = (window as unknown as { __TAURI__?: { webview?: { getCurrentWebview(): { onDragDropEvent(cb: (e: { payload: { type: string; paths?: string[] } }) => void): void } } } }).__TAURI__;
  if (tauri?.webview) {
    void tauri.webview.getCurrentWebview().onDragDropEvent((event) => {
      const payload = event.payload;
      if (payload.type === "over") setDropVeil(true);
      else if (payload.type === "drop") {
        setDropVeil(false);
        const file = (payload.paths || []).find((p) => /\.(mrpack|zip)$/i.test(p));
        if (file) void importPackFile(file);
      } else setDropVeil(false);
    });
    return;
  }
  // 浏览器预览里也得能拖，用标准事件兜一下
  window.addEventListener("dragover", (e) => {
    e.preventDefault();
    setDropVeil(true);
  });
  window.addEventListener("dragleave", () => setDropVeil(false));
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    setDropVeil(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) toast("浏览器里拖文件不会真的装，桌面版才管用", "warn");
  });
}
`;

const anchor = "/* ------------------------------------------------------------------ *\n * 动作";
const at = text.indexOf(anchor);
if (at < 0) throw new Error("anchor not found");
text = text.slice(0, at) + block.trimStart() + "\n" + text.slice(at);
fs.writeFileSync(path, text);
console.log("main.ts plugin/pack helpers restored");
