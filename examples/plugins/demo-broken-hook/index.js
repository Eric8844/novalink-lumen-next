/// <reference path="../../../plugins/host.d.ts" />

// 自愈演示：init 正常返回，钩子被调用时才抛错。
// 预期结果：启动完成后 app.startup 触发 → 抛出错误 → 宿主禁用本插件并重启一次。
// 注意钩子里没有调用 next() 也无所谓：异常路径上责任链已经中断。

/**
 * @param {PluginHost} host
 */
export async function init(host) {
  host.log("init 正常，钩子将在启动完成后抛错", "warn");

  return {
    hooks: {
      "app.startup": () => {
        host.log("启动钩子即将抛错", "warn");
        throw new Error("钩子故意抛错（自愈演示）");
      },
    },
  };
}
