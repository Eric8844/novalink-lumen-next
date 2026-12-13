/// <reference path="../../../plugins/host.d.ts" />

// 本示例同时演示三类扩展点：
//   1. 钩子：kernel.launchArgs 追加 JVM 参数，app.routeChanged 记录页面切换
//   2. 界面：home.afterCards 插入卡片，nav.footer 插入按钮
//   3. 服务：提供 greeting，供别的插件或宿主调用

// 当前页面由 app.routeChanged 维护；首次挂载时可能还没收到任何路由事件。
let currentView = "home";

/** 页面标识到中文名的映射，只用于让卡片上的文字更好读。
 * @type {Record<string, string>} */
const VIEW_LABEL = {
  home: "主页",
  versions: "版本",
  install: "下载",
  progress: "进度",
  settings: "设置",
  manage: "管理",
  plugins: "插件",
};

/**
 * @param {PluginHost} host
 * @returns {Promise<PluginApi>}
 */
export async function init(host) {
  host.log(`${host.name} ${host.version} 已加载`);

  return {
    hooks: {
      // 责任链：先拿到下游（别的插件）改过的参数，再把自己的改动叠上去。
      "kernel.launchArgs": async (payload, next) => {
        const downstream = await next();

        const jvm = Array.isArray(downstream?.jvm) ? downstream.jvm.slice() : payload.jvm.slice();
        if (!jvm.includes("-Dnovalink.demo=1")) {
          jvm.push("-Dnovalink.demo=1");
        }
        host.log(`为 ${payload.id} 追加 -Dnovalink.demo=1（MC ${payload.mc} / 加载器 ${payload.loader}）`);

        return { ...(downstream ?? {}), jvm };
      },

      "app.routeChanged": (payload, next) => {
        currentView = payload.view;
        host.log(`页面切换：${payload.previous ?? "启动"} → ${payload.view}`);
        refreshCard();
        return next();
      },
    },

    ui: {
      // mount 可能被多次调用（页面重建后），所以每次先查重。
      mount() {
        mountCard(host);
        mountFooterButton(host);
      },
    },

    services: {
      greeting: async () => ({ text: "来自示例插件的问候" }),
    },

    dispose() {
      document.querySelector("[data-nl-demo-card]")?.remove();
      document.querySelector("[data-nl-demo-button]")?.remove();
      host.log("已卸载");
    },
  };
}

/**
 * 在主页卡片区后面挂一张卡片，内容是固定标题加当前页面。
 * @param {PluginHost} host
 */
function mountCard(host) {
  const anchor = host.getMountPoint("home.afterCards");
  if (!anchor) {
    host.log("主页锚点不在当前页面，跳过本次挂载");
    return;
  }

  let card = /** @type {HTMLElement | null} */ (anchor.querySelector("[data-nl-demo-card]"));
  if (!card) {
    card = document.createElement("section");
    card.className = "nl-demo-card";
    card.dataset.nlDemoCard = "1";

    const title = document.createElement("h2");
    title.className = "nl-demo-card__title";
    title.textContent = "示例插件已接管";

    const body = document.createElement("p");
    body.className = "nl-demo-card__body";

    card.append(title, body);
    card.append(createGreetingButton(host));
    anchor.append(card);
  }

  const body = card.querySelector(".nl-demo-card__body");
  if (body) {
    body.textContent = `当前页面：${VIEW_LABEL[currentView] ?? currentView}`;
  }
}

/** 页面切换后同步卡片文字，不需要重挂载整个过程。 */
function refreshCard() {
  const body = document.querySelector(".nl-demo-card__body");
  if (body) {
    body.textContent = `当前页面：${VIEW_LABEL[currentView] ?? currentView}`;
  }
}

/**
 * 卡片里的按钮：调用内置 toast，验证 host.invoke 的插件内调用路径。
 * @param {PluginHost} host
 * @returns {HTMLButtonElement}
 */
function createGreetingButton(host) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "nl-demo-card__action";
  button.textContent = "向启动器问好";
  button.addEventListener("click", async () => {
    try {
      await host.invoke("toast", { text: "来自示例插件的问候", kind: "success" });
    } catch (error) {
      // 宿主没接上 toast 时不应让页面报错，退化成日志记录。
      host.log(`toast 调用失败：${describeError(error)}`, "warn");
    }
  });
  return button;
}

/**
 * 侧边栏底部的按钮，和卡片里的按钮做同一件事，用来演示全局锚点常驻。
 * @param {PluginHost} host
 */
function mountFooterButton(host) {
  const anchor = host.getMountPoint("nav.footer");
  if (!anchor) {
    host.log("侧边栏锚点暂不可用，跳过本次挂载");
    return;
  }
  if (anchor.querySelector("[data-nl-demo-button]")) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "nl-demo-foot-button";
  button.dataset.nlDemoButton = "1";
  button.textContent = "示例插件";
  button.title = "点击散发一条提示";

  button.addEventListener("click", async () => {
    try {
      await host.invoke("toast", { text: "来自示例插件的问候", kind: "info" });
    } catch (error) {
      host.log(`toast 调用失败：${describeError(error)}`, "error");
    }
  });

  anchor.append(button);
}

/**
 * 把捕获到的任意值转成可读字符串，避免在日志里写出 `[object Object]`。
 * @param {unknown} error
 * @returns {string}
 */
function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}
