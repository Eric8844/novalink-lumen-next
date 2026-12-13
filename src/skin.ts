//! 主页上的人物模型：用皮肤贴图拼成的方块小人，能转、会轻轻呼吸。
//!
//! 不用 WebGL：皮肤本身就是一张展开的图，按面裁出来贴到 6 个 div 上，
//! 交给 CSS 3D 去摆位置，比拉一个 3D 引擎进来轻得多。

import stevePng from "./assets/steve.png";
import type { Account } from "./data";

/** 每个贴图像素画多大（px） */
const K = 5;

const FACES = {
  head: {
    w: 8,
    h: 8,
    d: 8,
    tex: {
      top: [8, 0, 8, 8],
      bottom: [16, 0, 8, 8],
      right: [0, 8, 8, 8],
      front: [8, 8, 8, 8],
      left: [16, 8, 8, 8],
      back: [24, 8, 8, 8],
    },
  },
  body: {
    w: 8,
    h: 12,
    d: 4,
    tex: {
      top: [20, 16, 8, 4],
      bottom: [28, 16, 8, 4],
      right: [16, 20, 4, 12],
      front: [20, 20, 8, 12],
      left: [28, 20, 4, 12],
      back: [32, 20, 8, 12],
    },
  },
  armR: {
    w: 4,
    h: 12,
    d: 4,
    tex: {
      top: [44, 16, 4, 4],
      bottom: [48, 16, 4, 4],
      right: [40, 20, 4, 12],
      front: [44, 20, 4, 12],
      left: [48, 20, 4, 12],
      back: [52, 20, 4, 12],
    },
  },
  armL: {
    w: 4,
    h: 12,
    d: 4,
    tex: {
      top: [36, 48, 4, 4],
      bottom: [40, 48, 4, 4],
      right: [32, 52, 4, 12],
      front: [36, 52, 4, 12],
      left: [40, 52, 4, 12],
      back: [44, 52, 4, 12],
    },
  },
  legR: {
    w: 4,
    h: 12,
    d: 4,
    tex: {
      top: [4, 16, 4, 4],
      bottom: [8, 16, 4, 4],
      right: [0, 20, 4, 12],
      front: [4, 20, 4, 12],
      left: [8, 20, 4, 12],
      back: [12, 20, 4, 12],
    },
  },
  legL: {
    w: 4,
    h: 12,
    d: 4,
    tex: {
      top: [20, 48, 4, 4],
      bottom: [24, 48, 4, 4],
      right: [16, 52, 4, 12],
      front: [20, 52, 4, 12],
      left: [24, 52, 4, 12],
      back: [28, 52, 4, 12],
    },
  },
} as const;

type PartName = keyof typeof FACES;

function faceStyle(skin: string, u: number, v: number, _w: number, _h: number): string {
  // 皮肤整张 64×64，按贴图像素平移；用百分比会被「图比框大」的符号翻转坑到
  const size = 64 * K;
  return `background-image:url(${skin});background-size:${size}px ${size}px;background-position:${-u * K}px ${-v * K}px;image-rendering:pixelated;`;
}

function partHtml(name: PartName, skin: string): string {
  const part = FACES[name];
  const W = part.w * K;
  const H = part.h * K;
  const D = part.d * K;
  const f = part.tex;
  const box = (cls: string, u: number, v: number, w: number, h: number, transform: string, wpx: number, hpx: number) =>
    `<i class="face ${cls}" style="width:${wpx}px;height:${hpx}px;margin-left:${-wpx / 2}px;margin-top:${-hpx / 2}px;${faceStyle(skin, u, v, w, h)}transform:${transform}"></i>`;

  return `
  <div class="part part-${name}" style="width:${W}px;height:${H}px;margin-left:${-W / 2}px">
    ${box("front", f.front[0], f.front[1], f.front[2], f.front[3], `translateZ(${D / 2}px)`, W, H)}
    ${box("back", f.back[0], f.back[1], f.back[2], f.back[3], `rotateY(180deg) translateZ(${D / 2}px)`, W, H)}
    ${box("right", f.right[0], f.right[1], f.right[2], f.right[3], `rotateY(90deg) translateZ(${W / 2}px)`, D, H)}
    ${box("left", f.left[0], f.left[1], f.left[2], f.left[3], `rotateY(-90deg) translateZ(${W / 2}px)`, D, H)}
    ${box("top", f.top[0], f.top[1], f.top[2], f.top[3], `rotateX(90deg) translateZ(${H / 2}px)`, W, D)}
    ${box("bottom", f.bottom[0], f.bottom[1], f.bottom[2], f.bottom[3], `rotateX(-90deg) translateZ(${H / 2}px)`, W, D)}
  </div>`;
}


/** 官方史蒂夫的皮肤贴图（64×64，1.8 版布局），没登录时就用这张 */
const STEVE = stevePng;


let fallback: string | null = null;

/** 主页的人物：没登录也站着，只是没有皮肤 */
export function avatarHtml(account: Account | null): string {
  // 三种登录方式都可能带一张本地皮肤（离线档案也能自己换），拿到就贴，别按登录方式筛
  const raw = account?.skin ?? null;
  const skin = raw && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(raw) ? raw : (fallback ??= STEVE);
  const name = account?.name?.trim() || "还没有登录";
  const label =
    account?.kind === "microsoft" ? "正版登录" : account?.kind === "littleskin" ? "LittleSkin" : "离线登录";
  return `
  <div class="avatar" data-avatar>
    <div class="avatar-stage">
      ${partHtml("head", skin)}
      ${partHtml("body", skin)}
      ${partHtml("armR", skin)}
      ${partHtml("armL", skin)}
      ${partHtml("legR", skin)}
      ${partHtml("legL", skin)}
    </div>
    <div class="avatar-floor" aria-hidden="true"></div>
    <div class="avatar-tag">
      <b>${name}</b>
      <span>${account ? label : "点右上角登录"}</span>
    </div>
  </div>`;
}

/** 拖一下转一圈：只改一个角度变量，动画交给 CSS */
export function bindAvatar(root: HTMLElement): void {
  const stage = root.querySelector<HTMLElement>(".avatar-stage");
  if (!stage) return;
  let yaw = -24;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let pitch = -6;

  const apply = () => {
    stage.style.setProperty("--yaw", `${yaw}deg`);
    stage.style.setProperty("--pitch", `${pitch}deg`);
  };
  apply();

  stage.addEventListener("pointerdown", (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    stage.setPointerCapture(e.pointerId);
    stage.classList.add("is-dragging");
  });
  stage.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    yaw += (e.clientX - lastX) * 0.55;
    pitch = Math.max(-24, Math.min(24, pitch - (e.clientY - lastY) * 0.3));
    lastX = e.clientX;
    lastY = e.clientY;
    apply();
  });
  const stop = (e: PointerEvent) => {
    dragging = false;
    stage.classList.remove("is-dragging");
    try {
      stage.releasePointerCapture(e.pointerId);
    } catch {
      /* 指针已经走了，忽略 */
    }
  };
  stage.addEventListener("pointerup", stop);
  stage.addEventListener("pointercancel", stop);
}