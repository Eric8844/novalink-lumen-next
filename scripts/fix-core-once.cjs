/*
 * 一次性修复：把重做插件系统时误删的演示数据、更新动作、独立导出补回 src/core.ts。
 * 用锚点插入而不是行号 splice —— 这个文件已经被切坏过三次。
 */
const fs = require("fs");
const path = "src/core.ts";
let text = fs.readFileSync(path, "utf8");
if (text.includes("function demoContents")) {
  console.log("already patched");
  process.exit(0);
}

const demoBlock = `
/* ---------------- 预览用演示数据（浏览器里没有后端，这些假数据让界面能跑） ---------------- */

type DemoRes = SearchItem & { kind: ResKind };

function demoIcon(title: string, hue = 210): string {
  const head = title.slice(0, 1).toUpperCase();
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">' +
    '<rect width="64" height="64" rx="14" fill="hsl(' +
    hue +
    ' 42% 46%)"/>' +
    '<text x="32" y="42" font-family="Segoe UI,sans-serif" font-size="30" fill="#fff" text-anchor="middle">' +
    head +
    "</text></svg>";
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function demoShot(title: string, n: number): string {
  const hue = (n * 47 + title.length * 13) % 360;
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">' +
    '<rect width="640" height="360" fill="hsl(' +
    hue +
    ' 38% 82%)"/>' +
    '<rect x="0" y="240" width="640" height="120" fill="hsl(' +
    hue +
    ' 34% 62%)"/>' +
    '<text x="32" y="70" font-family="Segoe UI,sans-serif" font-size="26" fill="#2b2f36">' +
    title +
    " · " +
    n +
    "</text></svg>";
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

/** 演示条目的裸 id（去掉 mr:/cf: 前缀） */
function bareId(id: string): string {
  return id.replace(/^(mr|cf):/, "");
}

const DEMO_RES_RAW: DemoRes[] = [
  {
    kind: "mod",
    id: "sodium",
    slug: "sodium",
    title: "Sodium",
    description: "把渲染重写一遍，帧数几乎翻倍。",
    iconUrl: demoIcon("Sodium", 200),
    downloads: 12800000,
    categories: ["optimization"],
    gameVersions: ["1.20.1", "1.21.1", "1.21.4", "1.21.8"],
    loaders: ["fabric"],
    author: "CaffeineMC",
  },
  {
    kind: "mod",
    id: "iris",
    slug: "iris",
    title: "Iris Shaders",
    description: "让光影包在 Sodium 上也能跑。",
    iconUrl: demoIcon("Iris", 275),
    downloads: 9400000,
    categories: ["decoration"],
    gameVersions: ["1.20.1", "1.21.1", "1.21.4"],
    loaders: ["fabric"],
    author: "IrisShaders",
  },
  {
    kind: "mod",
    id: "jei",
    slug: "jei",
    title: "Just Enough Items",
    description: "查合成表、查用途，老牌物品浏览器。",
    iconUrl: demoIcon("JEI", 30),
    downloads: 21000000,
    categories: ["utility"],
    gameVersions: ["1.20.1", "1.21.1"],
    loaders: ["fabric", "forge"],
    author: "mezz",
  },
  {
    kind: "mod",
    id: "create",
    slug: "create",
    title: "Create",
    description: "用齿轮和传送带搭机械。",
    iconUrl: demoIcon("Create", 45),
    downloads: 7600000,
    categories: ["technology"],
    gameVersions: ["1.20.1", "1.21.1"],
    loaders: ["fabric", "forge"],
    author: "simibubi",
  },
  {
    kind: "mod",
    id: "fabric-api",
    slug: "fabric-api",
    title: "Fabric API",
    description: "大部分 Fabric 模组都要的底座。",
    iconUrl: demoIcon("Fabric", 205),
    downloads: 33000000,
    categories: ["library"],
    gameVersions: ["1.20.1", "1.21.1", "1.21.4", "1.21.8"],
    loaders: ["fabric"],
    author: "FabricMC",
  },
  {
    kind: "resourcepack",
    id: "faithful",
    slug: "faithful-64x",
    title: "Faithful 64x",
    description: "原版材质的高清重制。",
    iconUrl: demoIcon("Faithful", 160),
    downloads: 5400000,
    categories: ["decoration"],
    gameVersions: ["1.20.1", "1.21.1", "1.21.4"],
    loaders: [],
    author: "Faithful Team",
  },
  {
    kind: "resourcepack",
    id: "fresh-animations",
    slug: "fresh-animations",
    title: "Fresh Animations",
    description: "给实体加上更像样的动作。",
    iconUrl: demoIcon("Fresh", 95),
    downloads: 3100000,
    categories: ["decoration"],
    gameVersions: ["1.20.1", "1.21.1"],
    loaders: [],
    author: "FreshLX",
  },
  {
    kind: "shader",
    id: "complementary",
    slug: "complementary-reimagined",
    title: "Complementary Reimagined",
    description: "开箱好看、对显卡也友好。",
    iconUrl: demoIcon("Complementary", 265),
    downloads: 4200000,
    categories: ["realistic"],
    gameVersions: ["1.20.1", "1.21.1", "1.21.4"],
    loaders: ["iris"],
    author: "EminGT",
  },
  {
    kind: "shader",
    id: "bsl",
    slug: "bsl-shaders",
    title: "BSL Shaders",
    description: "光影里的老资格，氛围偏柔和。",
    iconUrl: demoIcon("BSL", 220),
    downloads: 3800000,
    categories: ["fantasy"],
    gameVersions: ["1.20.1", "1.21.1"],
    loaders: ["iris"],
    author: "capttatsu",
  },
  {
    kind: "modpack",
    id: "better-adventure",
    slug: "better-adventure",
    title: "更好的冒险",
    description: "一个能直接玩的冒险整合包，模组和配置都备好了。",
    iconUrl: demoIcon("更好", 12),
    downloads: 1300000,
    categories: ["adventure"],
    gameVersions: ["1.21.1", "1.20.1"],
    loaders: ["fabric"],
    author: "NovaLink",
  },
  {
    kind: "modpack",
    id: "create-above",
    slug: "create-above-and-beyond",
    title: "Create: Above and Beyond",
    description: "以机械动力为核心的科技整合包。",
    iconUrl: demoIcon("Above", 40),
    downloads: 980000,
    categories: ["technology"],
    gameVersions: ["1.20.1"],
    loaders: ["forge"],
    author: "NovaLink",
  },
  {
    kind: "modpack",
    id: "cozy-cottage",
    slug: "cozy-cottage",
    title: "温馨小屋",
    description: "轻量、慢节奏，适合随便挖挖种种。",
    iconUrl: demoIcon("温馨", 330),
    downloads: 420000,
    categories: ["optimization"],
    gameVersions: ["1.21.1"],
    loaders: ["fabric"],
    author: "NovaLink",
  },
];

/** 两个站都有的那几个（用来看「按来源分段」） */
const DEMO_ALSO_CF = new Set(["sodium", "jei", "create"]);

const DEMO_ZH: Record<string, string> = {
  sodium: "钠 · 渲染优化",
  iris: "虹彩 · 光影支持",
  jei: "物品管理器",
  create: "机械动力",
  "fabric-api": "Fabric 基础库",
};

/** 预览里的「已装内容」：够界面显示，不用真读盘 */
function demoContents(): Contents {
  const row = (name: string, size: number): ContentItem => ({
    name,
    size,
    modified: Date.now() - size,
    dir: false,
    icon: null,
  });
  return {
    root: "C:\\\\Users\\\\Eric\\\\AppData\\\\Roaming\\\\.minecraft",
    mods: [row("sodium-fabric-0.5.13.jar", 812000), row("iris-1.7.5.jar", 2440000)],
    resourcepacks: [row("Faithful 64x.zip", 18400000)],
    shaderpacks: [row("ComplementaryReimagined_r5.zip", 6200000)],
    datapacks: [],
    saves: [{ name: "新世界", size: 0, modified: Date.now() - 7200000, dir: true, icon: null }],
  };
}

const DEMO_RES = DEMO_RES_RAW;

`;

const updateInterface = `  updateCheck(force?: boolean): Promise<UpdateInfo>;
  updatePrefs(patch: Partial<UpdatePrefs>): Promise<UpdatePrefs>;
  updateDownload(info: UpdateInfo): Promise<string>;
  updateInstall(path: string): Promise<void>;
  welcomeDone(version: string): Promise<void>;
`;

const updateMock = `  async updateCheck(): Promise<UpdateInfo> {
    return {
      current: "0.1.2",
      channel: "stable",
      available: false,
      latest: "0.1.2",
      notes: "",
      downloadUrl: "",
      size: 0,
      assetName: "",
      publishedAt: "",
      repo: "Eric8844/novalink-lumen-next",
      checkedAt: Date.now(),
      error: null,
    };
  }

  async updatePrefs(patch: Partial<UpdatePrefs>): Promise<UpdatePrefs> {
    return { version: "0.1.2", channel: "stable", auto: true, lastSeen: "0.1.2", ...patch };
  }

  async updateDownload(): Promise<string> {
    return "";
  }

  async updateInstall(): Promise<void> {}

  async welcomeDone(): Promise<void> {}
`;

const updateTauri = `  updateCheck(force = false): Promise<UpdateInfo> {
    return this.invoke("lumen_update_check", { force });
  }

  updatePrefs(patch: Partial<UpdatePrefs>): Promise<UpdatePrefs> {
    return this.invoke("lumen_update_prefs", {
      channel: patch.channel ?? null,
      auto: patch.auto ?? null,
    });
  }

  updateDownload(info: UpdateInfo): Promise<string> {
    return this.invoke("lumen_update_download", {
      url: info.downloadUrl,
      name: info.assetName,
      version: info.latest,
      size: info.size,
    });
  }

  updateInstall(path: string): Promise<void> {
    return this.invoke("lumen_update_install", { path });
  }

  welcomeDone(version: string): Promise<void> {
    return this.invoke("lumen_welcome_done", { version });
  }
`;

const tailExports = `
/* ---------------- 组合入口与零散助手 ---------------- */

export function createCore(): LumenCore {
  return IS_TAURI ? new TauriCore() : new MockCore();
}

/** 后端抛出来的多是英文/技术文案，这里统一变成一句人话 */
export function friendly(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  const text = raw.replace(/^Error:\\s*/i, "").trim();
  if (!text) return "刚才那一步没成功，再试一次看看。";
  if (/fetch|network|Failed to fetch|timed? ?out/i.test(text)) {
    return "网络这会儿不太稳，等一会儿再试一次。";
  }
  return text.length > 160 ? text.slice(0, 157) + "…" : text;
}

/** 前端别处按这个名字订阅任务进度，内部就是 onProgress */
export function watchTasks(cb: (tasks: Task[]) => void): () => void {
  return onProgress(cb);
}

export async function windowAction(action: string): Promise<void> {
  const core = bridge();
  if (!core) return;
  await core.invoke("window_action", { action });
}
`;

// 从后往前插，避免行号失效。
function insertBefore(marker, block, label) {
  const at = text.indexOf(marker);
  if (at < 0) throw new Error("anchor not found: " + label);
  const lineStart = text.lastIndexOf("\n", at) + 1;
  text = text.slice(0, lineStart) + block + text.slice(lineStart);
  console.log("inserted before", label);
}

function insertAfterLine(marker, block, label) {
  const at = text.indexOf(marker);
  if (at < 0) throw new Error("anchor not found: " + label);
  const eol = text.indexOf("\n", at);
  text = text.slice(0, eol + 1) + block + text.slice(eol + 1);
  console.log("inserted after", label);
}

insertAfterLine("class TauriCore implements LumenCore {", updateTauri, "TauriCore");
insertAfterLine("class MockCore implements LumenCore {", updateMock, "MockCore");
insertAfterLine("export interface LumenCore {", updateInterface, "LumenCore");
insertBefore("class MockCore implements LumenCore {", demoBlock, "MockCore data");

if (!text.includes("export function createCore")) {
  text += tailExports;
  console.log("appended exports");
}

fs.writeFileSync(path, text, "utf8");
console.log("core.ts lines:", text.split("\n").length);
