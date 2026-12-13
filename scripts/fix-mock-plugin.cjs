const fs = require("fs");

/* 1) 预览插件示例改成用 host.getMountPoint（规范写法），别再往 document.body 里写 */
let core = fs.readFileSync("src/core.ts", "utf8");
const oldMount = `"      mount: (root) => {",`;
if (core.includes(oldMount)) {
  core = core.replace(
    oldMount,
    `"      mount: () => {",
    "        const root = host.getMountPoint('home.afterCards');",
    "        if (!root) return;",`,
  );
  console.log("core.ts: 预览插件的 mount 改用 getMountPoint");
} else {
  console.log("MISS core.ts mount line");
}

/* 2) 预览里的“重启启动器”不该真的刷新页面，否则自愈会把界面刷成空白 */
const oldRestart = `  async appRestart(): Promise<void> {
    window.location.reload();
  }`;
const newRestart = `  async appRestart(): Promise<void> {
    // 预览环境没有真正的主进程可重启：刷新页面会把插件演示状态一起冲掉，
    // 这里只留一个标记，让自愈链路在浏览器里也能走完而不至于白屏。
    sessionStorage.setItem("lumen.mockRestart", String(Date.now()));
  }`;
if (core.includes(oldRestart)) {
  core = core.replace(oldRestart, newRestart);
  console.log("core.ts: 预览的 appRestart 不再刷新");
} else {
  console.log("MISS core.ts appRestart");
}

/* 3) 预览里的熔断标记写进 sessionStorage，页面重载也认账 */
core = core.replace(
  "    const last = this.pluginHealAt.get(id) ?? 0;",
  "    const last = Number(sessionStorage.getItem(`lumen.heal.${id}`) ?? 0);",
);
core = core.replace(
  "    this.pluginHealAt.set(id, Date.now());",
  "    sessionStorage.setItem(`lumen.heal.${id}`, String(Date.now()));",
);
fs.writeFileSync("src/core.ts", core, "utf8");
console.log("core.ts: 预览熔断标记改用 sessionStorage");
