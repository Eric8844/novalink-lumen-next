/* 把前端接回新的插件体系：views 的锚点、main 的扫描/自愈、运行时配置 */
const fs = require("fs");

function patch(file, edits) {
  let text = fs.readFileSync(file, "utf8");
  for (const [from, to, label] of edits) {
    if (!text.includes(from)) {
      console.error("MISS", file, label);
      continue;
    }
    text = text.split(from).join(to);
    console.log("ok", file, label);
  }
  fs.writeFileSync(file, text, "utf8");
}

patch("src/views.ts", [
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
]);

patch("src/main.ts", [
  ["  void loadPlugins();\n  void checkPluginBoot();\n", "  void scanPlugins();\n", "boot scan"],
  ["  void loadKernelPlugins();\n", "", "no kernel plugins"],
  [
    `  if (input.dataset.act === "plugin-search") {
    store.pluginQuery = input.value;
    // 只动那颗叉，不重画搜索框，光标与输入法才不会被顶掉
    const clear = input.parentElement?.querySelector<HTMLElement>(".plug-search-clear");
    if (clear) clear.hidden = !input.value;
    schedulePluginSearch();
    return;
  }
`,
    "",
    "no market search input",
  ],
  [
    `  if (active instanceof HTMLInputElement && active.dataset.act === "plugin-search" && e.key === "Enter") {
    e.preventDefault();
    window.clearTimeout(pluginSearchTimer);
    void loadPluginMarket(false, store.pluginQuery);
    return;
  }
`,
    "",
    "no market search keydown",
  ],
  ['} from "./views";', '  pluginBody,\n} from "./views";', "import pluginBody"],
  [
    'import { noteFor, updateCard, welcomeHtml } from "./update";',
    'import { noteFor, updateCard, welcomeHtml } from "./update";\nimport { configurePluginRuntime, dispatchHook, startPluginRuntime } from "./pluginRuntime";',
    "import runtime",
  ],
  [
    "  void loadAccounts();\n  // 打开就把当前账号的皮肤跟服务器对一次",
    `  configurePluginRuntime({
    core,
    state: pluginRuntimeState,
    call: pluginInvoke,
    heal: healPlugin,
  });
  void loadAccounts();
  // 打开就把当前账号的皮肤跟服务器对一次`,
    "configure runtime",
  ],
  [
    "  paint({ animate: true, top: true });\n  paintDock();",
    '  paint({ animate: true, top: true });\n  paintDock();\n  void dispatchHook("app.routeChanged", { view: store.view });',
    "route hook on boot",
  ],
]);

const tail = `

/* ---------------- 插件：扫描 / 启用 / 自愈 ---------------- */

function repaintPlugins(): void {
  if (store.view !== "plugins") return;
  patchBlocks(panelEl, { plugbody: pluginBody(store) });
}

async function reloadPluginScene(talk: boolean): Promise<void> {
  try {
    const scene = await core.scan();
    store.plugins = scene;
    store.pluginLog = await core.pluginLog(12);
    repaintPlugins();
    await startPluginRuntime();
    if (scene.heal.fused) {
      toast("同一个插件反复出错，已经熔断：这次只记日志、不再自动重启。", "warn", 5200);
    } else if (scene.restartRecommended) {
      toast("有插件没能加载，已经先停用；重启之后就不会再加载它。", "warn", 5200);
    } else if (talk) {
      toast("插件已经重新扫过");
    }
  } catch (e) {
    toast(problemText(e, "插件没扫出来，再试一次。"), "warn");
  }
}

async function scanPlugins(): Promise<void> {
  await reloadPluginScene(true);
}

async function restartLauncher(): Promise<void> {
  toast("正在重启启动器…");
  try {
    await core.appRestart();
  } catch (e) {
    toast(problemText(e, "重启没成功，手动关掉再打开一次。"), "warn");
  }
}

async function setPluginEnabled(id: string, enabled: boolean): Promise<void> {
  store.pluginBusy = id;
  repaintPlugins();
  try {
    await core.pluginSetEnabled(id, enabled);
    await reloadPluginScene(false);
    toast(enabled ? "插件已经打开" : "插件已经停用");
  } catch (e) {
    toast(problemText(e, "这个插件没动成，再试一次。"), "warn");
  } finally {
    store.pluginBusy = null;
    repaintPlugins();
  }
}

async function removePluginFolder(id: string): Promise<void> {
  store.pluginBusy = id;
  repaintPlugins();
  try {
    await core.pluginRemove(id);
    await reloadPluginScene(false);
    toast("插件的文件夹已经删掉了");
  } catch (e) {
    toast(problemText(e, "删不掉，可能有文件正被占用。"), "warn");
  } finally {
    store.pluginBusy = null;
    repaintPlugins();
  }
}

async function clearPluginLog(): Promise<void> {
  try {
    await core.pluginClearLog();
    store.pluginLog = [];
    repaintPlugins();
    toast("插件日志已经清空");
  } catch (e) {
    toast(problemText(e, "日志没清掉，再试一次。"), "warn");
  }
}

async function enableAllPlugins(): Promise<void> {
  const scene = store.plugins;
  if (!scene) return;
  const off = scene.plugins.filter((p) => !p.enabled);
  for (const p of off) await setPluginEnabled(p.id, true);
  store.pluginLog = await core.pluginLog(12);
  repaintPlugins();
  if (off.length) toast(\`已经重新启用 \${off.length} 个插件\`);
}

/** 插件在任何一环出错都走这里：写标记、记日志、必要时重启 */
async function healPlugin(id: string, kind: string, message: string, stack: string): Promise<void> {
  try {
    const result = await core.pluginHeal(id, kind, message, stack);
    store.pluginLog = await core.pluginLog(12);
    repaintPlugins();
    if (result.restartRecommended) {
      toast(\`插件「\${id}」出错了，已经停用它，正在重启启动器…\`, "warn", 4000);
      await core.appRestart();
    } else if (result.fused) {
      toast(\`插件「\${id}」反复出错，已经熔断：这次只记日志。\`, "warn", 5200);
    }
  } catch (e) {
    toast(problemText(e, "插件出错的处理没走完，日志里应该有记录。"), "warn");
  }
}

function pluginRuntimeState(): Record<string, unknown> {
  return {
    view: store.view,
    playing: store.game?.running ? store.game.version : null,
    theme: {
      accent: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim(),
    },
    versions: (store.versions ?? []).map((v) => ({
      id: v.id,
      mc: baseMc(v),
      loader: v.loader ?? null,
      ready: v.ready,
    })),
  };
}

async function pluginInvoke(method: string, params: Record<string, unknown>): Promise<unknown> {
  switch (method) {
    case "state.get":
      return pluginRuntimeState();
    case "nav.open": {
      const view = String(params.view ?? "");
      if (!["home", "versions", "install", "progress", "plugins", "settings"].includes(view)) {
        throw new Error(\`没有「\${view}」这个页面\`);
      }
      await goto(view as View);
      return true;
    }
    case "toast": {
      const text = String(params.text ?? "").slice(0, 140);
      if (text) toast(text, (params.kind as "ok" | "warn" | "bad") ?? "ok");
      return true;
    }
    case "theme.set": {
      const accent = String(params.accent ?? "");
      if (/^#[0-9a-f]{6}$/i.test(accent)) {
        document.documentElement.style.setProperty("--accent", accent);
        void setAppearance({ accent });
        return true;
      }
      throw new Error("强调色要写成 #rrggbb");
    }
    case "launch": {
      const id = String(params.id ?? "");
      if (!id) throw new Error("启动要给版本 id");
      await core.launch(id);
      return true;
    }
    case "plugins.list": {
      const scene = await core.scan();
      return scene.plugins.map((p) => ({
        id: p.id,
        name: p.name,
        version: p.version,
        enabled: p.enabled,
        hooks: p.hooks,
        mounts: p.mounts,
      }));
    }
    default:
      throw new Error(\`没有「\${method}」这个方法\`);
  }
}

async function loadGameVersions(): Promise<void> {
  try {
    store.gameVersions = await core.gameVersions();
  } catch {
    // 版本清单只是筛选用的：取不到就保持空的，不挡别的操作
  }
}

async function installPack(projectId: string, versionId: string): Promise<void> {
  try {
    toast("正在把整合包装成一份版本…");
    await core.packInstall(projectId, versionId);
    await loadVersions();
    if (store.view === "versions" || store.view === "install" || store.view === "home") paintPanel();
    else await goto("versions");
  } catch (e) {
    toast(problemText(e, "这个整合包没装上，再试一次。"), "warn");
  }
}

async function importPackFile(path: string): Promise<void> {
  try {
    toast("正在读这个整合包…");
    await core.packImport(path);
    await loadVersions();
    if (store.view === "versions" || store.view === "install" || store.view === "home") paintPanel();
    else await goto("versions");
  } catch (e) {
    toast(problemText(e, "这个整合包没能装进来，确认一下文件有没有坏。"), "warn");
  }
}

async function importPack(): Promise<void> {
  try {
    const path = await core.pickPack();
    if (!path) return;
    await importPackFile(path);
  } catch (e) {
    toast(problemText(e, "没能打开选择窗口，再试一次。"), "warn");
  }
}

function setDropVeil(on: boolean): void {
  const veil = document.getElementById("drop-veil");
  if (veil) veil.classList.toggle("is-on", on);
}

function initDrop(): void {
  const bridge = window.__TAURI__?.webview;
  if (bridge && typeof bridge.onDragDropEvent === "function") {
    void bridge.onDragDropEvent((event) => {
      const payload = event.payload as { type?: string; paths?: string[] };
      setDropVeil(payload?.type === "over");
      if (payload?.type === "drop") {
        const file = (payload.paths ?? []).find((p) => /\\.(mrpack|zip)$/i.test(p));
        if (file) void importPackFile(file);
      }
    });
    return;
  }
  document.addEventListener("dragover", (e) => {
    e.preventDefault();
    setDropVeil(true);
  });
  document.addEventListener("dragleave", () => setDropVeil(false));
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    setDropVeil(false);
    const file = e.dataTransfer?.files?.[0];
    if (file && /\\.(mrpack|zip)$/i.test(file.name)) toast("拖进来的文件要在桌面版里才能直接装");
  });
}
`;

let main = fs.readFileSync("src/main.ts", "utf8");
if (!main.includes("async function scanPlugins")) {
  main += tail;
  fs.writeFileSync("src/main.ts", main, "utf8");
  console.log("appended plugin helpers");
} else {
  console.log("helpers already present");
}
