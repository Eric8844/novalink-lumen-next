/// <reference path="../../../plugins/host.d.ts" />

// 自愈演示：init 正常返回，ui.mount 被调用时抛错。
// 预期结果：挂载阶段抛出错误 → 宿主禁用本插件并重启一次；
// 重启后本插件为「已禁用」，主页布局不受影响。

/**
 * @param {PluginHost} host
 */
export async function init(host) {
  host.log("init 正常，界面挂载时将抛错", "warn");

  return {
    ui: {
      mount() {
        throw new Error("界面挂载故意抛错（自愈演示）");
      },
    },
  };
}
