/// <reference path="../../../plugins/host.d.ts" />

// 自愈演示：init 里抛出未捕获错误。
// 预期结果：宿主捕获 → 写入 .disabled 与日志 → 禁用本插件 → 重启一次启动器。
// 重启之后本插件显示为「已禁用」，其余插件不受影响。

/**
 * @param {PluginHost} host
 */
export async function init(host) {
  host.log("准备在 init 里抛错", "warn");
  throw new Error("init 故意抛错（自愈演示）");
}
