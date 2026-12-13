const fs = require("fs");

/* ---- 1) Rust：没有 plugin.toml 的目录直接当“不是插件”，别记账 ---- */
const rsFile = "src-tauri/src/plugin/mod.rs";
let rs = fs.readFileSync(rsFile, "utf8");
const oldRs = `        let manifest_path = dir.join(MANIFEST_FILE);
        if !manifest_path.exists() {`;
if (rs.includes(oldRs)) {
  console.log("rust already guarded");
} else {
  // 找到 scan 里对 parse_manifest 的调用处，前面补“清单都没写就跳过”
  const anchor = `        match parse_manifest(&dir) {`;
  if (rs.includes(anchor)) {
    rs = rs.replace(
      anchor,
      `        // 只是躺在 plugins 目录里的旧东西（比如早先格式的插件）：没有清单就当它不存在
        if !dir.join(MANIFEST_FILE).exists() {
            continue;
        }

        match parse_manifest(&dir) {`,
    );
    fs.writeFileSync(rsFile, rs, "utf8");
    console.log("rust: skip dirs without manifest");
  } else {
    console.log("MISS rust anchor");
  }
}

/* ---- 2) 前端运行时：ui.mount 既可以是函数，也可以是 { 锚点: 函数 } ---- */
const tsFile = "src/pluginRuntime.ts";
let ts = fs.readFileSync(tsFile, "utf8");
const oldLoad = `  const ui = result.ui as Record<string, unknown> | undefined;
  instance.mounts = normalizeMounts(ui?.mount);`;
const newLoad = `  const ui = result.ui as Record<string, unknown> | undefined;
  instance.mounts = normalizeMounts(ui?.mount);
  // 规范也允许 ui.mount 直接是一个函数：它内部用 host.getMountPoint 自己找锚点
  const singleMount = ui?.mount;
  if (typeof singleMount === "function") {
    instance.mounts.push({
      point: "*",
      render: async () => {
        await (singleMount as () => unknown | Promise<unknown>).call(null);
      },
    });
  }`;
if (ts.includes(oldLoad)) {
  ts = ts.replace(oldLoad, newLoad);
  console.log("ts: mount function support");
} else {
  console.log("MISS ts load anchor");
}

const oldMount = `    const el = document.querySelector<HTMLElement>(\`[data-mount="\${decl.point}"]\`);
    if (!el) {
      // 锚点还没画出来（比如设置页别的分区）：跳过，下次切换再挂
      return;
    }
    el.classList.add("plug-mounted");
    decl.render(el, instance.host);`;
const newMount = `    // point 为 "*" 表示插件自己用 getMountPoint 找锚点：直接调它，异常一律算挂载失败
    if (decl.point === "*") {
      await decl.render(document.body, instance.host);
      return;
    }
    const el = document.querySelector<HTMLElement>(\`[data-mount="\${decl.point}"]\`);
    if (!el) {
      // 锚点还没画出来（比如设置页别的分区）：跳过，下次切换再挂
      return;
    }
    el.classList.add("plug-mounted");
    await decl.render(el, instance.host);`;
if (ts.includes(oldMount)) {
  ts = ts.replace(oldMount, newMount);
  console.log("ts: mount '*' + await");
} else {
  console.log("MISS ts mount anchor");
}

fs.writeFileSync(tsFile, ts, "utf8");
