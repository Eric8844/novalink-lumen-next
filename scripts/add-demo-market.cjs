const fs = require("fs");

const path = "src/core.ts";
let t = fs.readFileSync(path, "utf8");
if (t.includes("const DEMO_MARKET")) {
  console.log("已有 DEMO_MARKET");
  process.exit(0);
}

const block = `/** 预览里的商店条目：真机走 GitHub，这里给三条能点能装的演示数据 */
const DEMO_MARKET: PluginMarketItem[] = [
  {
    id: "acme.backup",
    name: "存档快照",
    description: "一键把当前世界的存档打一份，出事了能退回上一个节点。",
    repo: "acme/plugin-backup",
    stars: 128,
    version: "1.2.0",
    icon: null,
    minLauncher: "0.2.0",
    maxLauncher: null,
    installed: false,
    compatible: true,
  },
  {
    id: "acme.ping",
    name: "服务器延迟牌",
    description: "在主页挂一块小牌子，显示常玩的几个服务器现在多少毫秒。",
    repo: "acme/plugin-ping",
    stars: 86,
    version: "0.9.3",
    icon: null,
    minLauncher: "0.2.0",
    maxLauncher: null,
    installed: false,
    compatible: true,
  },
  {
    id: "acme.shelf",
    name: "整合包书架",
    description: "把装过的整合包排成一排，点一下就换成那个包。",
    repo: "acme/plugin-shelf",
    stars: 41,
    version: "2.1.0",
    icon: null,
    minLauncher: "0.2.0",
    maxLauncher: null,
    installed: false,
    compatible: true,
  },
];

const DEMO_PLUGIN_SOURCE: Record<string, string> = {`;

t = t.replace("const DEMO_PLUGIN_SOURCE: Record<string, string> = {", block);
fs.writeFileSync(path, t, "utf8");
console.log("core.ts: DEMO_MARKET 已加");
