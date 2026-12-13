/**
 * 常用模组的社区中文名。
 *
 * 机器翻译会把 "Sodium" 译成「钠」这样虽然也对、但没人这么叫的结果，
 * 所以常见模组先用大家习惯的叫法，剩下的再交给翻译服务。
 * 键既可以是 slug，也可以是缩小写的原名。
 */
const KNOWN_ZH: Record<string, string> = {
  sodium: "钠",
  lithium: "锂",
  phosphor: "磷",
  iris: "鸢尾花光影",
  "iris-shaders": "鸢尾花光影",
  oculus: "Astra 光影前置",
  create: "机械动力",
  jei: "物品管理器",
  rei: "物品管理器 REI",
  "roughly-enough-items": "物品管理器 REI",
  "fabric-api": "Fabric 基础库",
  forge: "Forge 加载器",
  neoforge: "NeoForge 加载器",
  quilt: "Quilt 加载器",
  optifine: "高清修复",
  "xaeros-minimap": "小地图",
  "xaeros-world-map": "世界地图",
  journeymap: "旅行地图",
  appleskin: "苹果皮",
  jade: "玉 · 方块信息",
  wthit: "方块信息显示",
  "cloth-config": "布料配置库",
  "architectury-api": "Architectury 前置",
  "kotlin-for-forge": "Kotlin 前置",
  "immersive-engineering": "沉浸工程",
  botania: "植物魔法",
  mekanism: "通用机械",
  "thermal-expansion": "热力膨胀",
  "tinkers-construct": "匠魂",
  "twilight-forest": "暮色森林",
  aether: "天境",
  "better-end": "更好的末地",
  "better-nether": "更好的下界",
  "farmers-delight": "农夫乐事",
  "croptopia": "作物托邦",
  "applied-energistics-2": "应用能源 2",
  "refined-storage": "精致存储",
  "storage-drawers": "抽屉",
  "extra-utilities": "额外实用工具",
  "universal-gravels": "通用沙砾",
  "chunky": "区块预生成",
  "spark": "性能分析 Spark",
  "starlight": "星光",
  "krypton": "氪",
  "ferrite-core": "铁氧核心",
  "memoryleakfix": "内存泄漏修复",
  "entityculling": "实体剔除",
  "moreculling": "更多剔除",
  "dynamic-fps": "动态帧率",
  "immediatelyfast": "立即加速",
  "modernfix": "现代修复",
  "badoptimizations": "劣化优化",
  "noisium": "噪声优化",
  "c2me": "并发区块加载",
  "vulkanmod": "Vulkan 渲染",
  "embeddium": "嵌入式渲染",
  "rubidium": "铷",
  "magnesium": "镁",
  "sodium-extra": "钠 · 扩展",
  "indium": "铟",
  "continuity": "连续材质",
  "lambdynamiclights": "动态光源",
  "fabric-language-kotlin": "Fabric Kotlin 前置",
  "fabric-seasons": "Fabric 季节",
  faithful: "忠实材质",
  "stay-true": "原汁原味",
  "fresh-animations": "生动动画",
  "complementary-shaders": "互补光影",
  "complementary-reimagined": "互补 · 重构光影",
  bsl: "BSL 光影",
  "bsl-shaders": "BSL 光影",
  makeup: "妆容光影",
  "sildurs-vibrant-shaders": "Sildur 鲜艳光影",
  "chocapic13-shaders": "Chocapic13 光影",
  "project-luma": "Luma 光影",
  "rethinking-voxels": "重构体素",
};

/** 查一个资源的中文名；认 slug，也认缩小写的原名 */
export function knownZh(slug: string | null | undefined, title: string | null | undefined): string {
  const bySlug = slug ? KNOWN_ZH[slug.trim().toLowerCase()] : "";
  if (bySlug) return bySlug;
  const key = (title ?? "").trim().toLowerCase();
  if (KNOWN_ZH[key]) return KNOWN_ZH[key];
  // "Sodium 0.5.13" 这种带版本号的名字，取第一段再试
  const first = key.split(/[\s-]+/)[0] ?? "";
  return KNOWN_ZH[first] ?? "";
}
