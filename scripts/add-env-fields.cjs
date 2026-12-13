const fs = require("fs");

let d = fs.readFileSync("src/data.ts", "utf8");

/* Env 字段 */
if (!d.includes("memoryAuto:")) {
  d = d.replace(
    "  /** 下载前先问一句放哪儿；关掉就直接落进对应的资源文件夹 */\n  askDownloadDir: boolean;\n}",
    `  /** 下载前先问一句放哪儿；关掉就直接落进对应的资源文件夹 */
  askDownloadDir: boolean;
  /** 启动时自动播放背景音乐 */
  musicAutoplay: boolean;
  /** 内存交给启动器按版本决定，还是用户指定 */
  memoryAuto: boolean;
  /** 指定内存（MB） */
  memoryMb: number;
  /** 同时下载的连接数；0 = 自动 */
  downloadThreads: number;
}`,
  );
  console.log("data.ts: Env 字段");
}

/* Account 的多角色 */
if (!d.includes("profiles?:")) {
  d = d.replace(
    "  /** 皮肤贴图：data:image/png;base64，离线账号没有就是 null */\n  skin: string | null;\n  slim: boolean;\n}",
    `  /** 皮肤贴图：data:image/png;base64，离线账号没有就是 null */
  skin: string | null;
  slim: boolean;
  /**
   * 微软 / LittleSkin 账号下的全部角色。离线账号只有一个（就是它自己）。
   * 切换角色会一起换名字和皮肤，游戏里用的也是切换后的那个。
   */
  profiles?: Profile[];
  /** 当前选中的角色 uuid（等于 uuid 字段时就是主角色） */
  pickedProfile?: string | null;
}

export interface Profile {
  id: string;
  name: string;
  uuid: string;
  skin: string | null;
  slim: boolean;
  /** true 是正版 / LittleSkin 服务器认过的角色，false 是离线角色 */
  owned: boolean;
}`,
  );
  console.log("data.ts: Account.profiles");
}

/* 资源卡片：简介分两段 */
if (!d.includes("contentsSummary")) {
  d = d.replace(
    "export interface ContentsItem {",
    `/**
 * 卡片上默认只显示这一句：太长的简介会撑爆卡片，也拖慢列表。
 * 想看全的再点「展开详细」，那时才去抓 HTML。
 */
export function contentsSummary(item: ContentsItem): string {
  const text = (item.summary ?? "").replace(/\\s+/g, " ").trim();
  if (!text) return item.title;
  return text.length > 90 ? text.slice(0, 90).trim() + "…" : text;
}

export interface ContentsItem {`,
  );
  console.log("data.ts: contentsSummary");
}

fs.writeFileSync("src/data.ts", d, "utf8");
