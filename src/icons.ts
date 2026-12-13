/** 24×24 线性图标，统一 1.6 描边 / 圆角端点 */
const PATHS: Record<string, string> = {
  skipForward: '<path d="M17 5.6v12.8"/><path d="m6 6.4 8.2 5.6L6 17.6z"/>',
  skipBack: '<path d="M7 5.6v12.8"/><path d="m18 6.4-8.2 5.6L18 17.6z"/>',
  xCircle: '<circle cx="12" cy="12" r="8.4"/><path d="m9.3 9.3 5.4 5.4M14.7 9.3l-5.4 5.4"/>',
  spark: '<path d="M12 3.6l1.8 5 5 1.8-5 1.8-1.8 5-1.8-5-5-1.8 5-1.8z"/><path d="M18.4 15.4l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z"/>',
  music: '<path d="M9 18V6.2l9-1.8V16"/><circle cx="6.6" cy="18" r="2.4"/><circle cx="15.6" cy="16" r="2.4"/>',
  pause: '<path d="M9 5.5v13M15 5.5v13"/>',
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  code: '<path d="m7 7-4 5 4 5"/><path d="m17 7 4 5-4 5"/><path d="m14 4-4 16"/>',
  play: '<path d="M7.5 4.8v14.4l12-7.2z"/>',
  note: '<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14 3.5V8h5"/><path d="M9 12.5h7M9 16h5"/>',
  terminal: '<path d="m5 7 4.5 5L5 17"/><path d="M12.5 17H19"/>',
  cube: '<path d="M12 3.2 3.6 7.8v8.4L12 20.8l8.4-4.6V7.8z"/><path d="M3.6 7.8 12 12.4l8.4-4.6M12 12.4v8.4"/>',
  palette:
    '<path d="M12 3.4c-4.7 0-8.4 3.6-8.4 8.1 0 4.4 3.4 6.2 5.6 6.2 1.4 0 1.9-.9 1.9-1.7 0-1.6 1-2.2 2.4-2.2h1.7c3 0 5.2-2.1 5.2-5 0-3.2-3.6-5.4-8.4-5.4z"/><circle cx="8.4" cy="9.2" r="1.1"/><circle cx="12" cy="7.4" r="1.1"/><circle cx="15.6" cy="9.2" r="1.1"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.8v2.2M12 19v2.2M4.6 4.6 6.1 6.1M17.9 17.9l1.5 1.5M2.8 12H5M19 12h2.2M4.6 19.4l1.5-1.5M17.9 6.1l1.5-1.5"/>',
  map: '<path d="M9.2 3.6 3.6 6.1v14.3l5.6-2.5 5.6 2.5 5.6-2.5V3.6l-5.6 2.5z"/><path d="M9.2 3.6v14.3M14.8 6.1v14.3"/>',
  package:
    '<path d="M4 8.4 8.4 4h7.2L20 8.4v7.2L15.6 20H8.4L4 15.6z"/><path d="M4 8.4h16M8.4 4v4.4M15.6 4v4.4M12 8.4V20"/>',
  plug: '<path d="M9 3.6v3M15 3.6v3"/><path d="M6.4 9.4h11.2v3.1a5.6 5.6 0 0 1-11.2 0z"/><path d="M12 18.1v2.6"/>',
  select: '<rect x="3.6" y="3.6" width="16.8" height="16.8" rx="4"/><path d="m8 12.2 2.6 2.6L16.4 9"/>',
  clipboard: '<rect x="6" y="4.6" width="12" height="15.4" rx="2.4"/><path d="M9.4 4.6V3.2h5.2v1.4"/><path d="M9.5 11h5M9.5 14.6h3"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>',
  box: '<path d="M4 7.5 12 3.5l8 4v9L12 20.5l-8-4z"/><path d="M4 7.5 12 11.5l8-4M12 11.5v9"/>',
  download: '<path d="M12 3.5v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4.5 19.5h15"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v4.4h-4.4"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 4.1a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 11a2 2 0 1 1 0 4 1.7 1.7 0 0 0-1.6 0z"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronUp: '<path d="m18 15-6-6-6 6"/>',
  arrowUp: '<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  minus: '<path d="M5 12h14"/>',
  square: '<rect x="5" y="5" width="14" height="14" rx="2.4"/>',
  plus: '<path d="M12 5.5v13M5.5 12h13"/>',
  pin: '<path d="M9 3.5h6"/><path d="M12 3.5v6.2l3.6 3.6a1 1 0 0 1-.7 1.7H9.1a1 1 0 0 1-.7-1.7l3.6-3.6z"/><path d="M12 15v5.5"/>',
  dots: '<circle cx="6" cy="12" r="1.25" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.25" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.25" fill="currentColor" stroke="none"/>',
  external: '<path d="M13.5 4.5H19v5.5"/><path d="m19 4.5-7.4 7.4"/><path d="M18 14.5v3.2A1.8 1.8 0 0 1 16.2 19.5H6.3A1.8 1.8 0 0 1 4.5 17.7V7.8A1.8 1.8 0 0 1 6.3 6h3.2"/>',
  trash: '<path d="M4.5 7h15"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7 7.5 20h9L17.5 7"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/>',
  history: '<path d="M3.9 12a8.3 8.3 0 1 0 2.6-6.1"/><path d="M3.4 4.2v4.1h4.1"/><path d="M12 8v4.4l3.2 2"/>',
  folder: '<path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  layers: '<path d="m12 3.5 8.5 4.6L12 12.7 3.5 8.1z"/><path d="m3.5 12.5 8.5 4.6 8.5-4.6"/><path d="m3.5 16.7 8.5 4.6 8.5-4.6"/>',
  cpu: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M10 3.5v3M14 3.5v3M10 17.5v3M14 17.5v3M3.5 10h3M3.5 14h3M17.5 10h3M17.5 14h3"/>',
  scan: '<path d="M4 9V6.2A2.2 2.2 0 0 1 6.2 4H9"/><path d="M15 4h2.8A2.2 2.2 0 0 1 20 6.2V9"/><path d="M20 15v2.8A2.2 2.2 0 0 1 17.8 20H15"/><path d="M9 20H6.2A2.2 2.2 0 0 1 4 17.8V15"/><circle cx="12" cy="12" r="2.3"/>',
  alert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.8v5"/><circle cx="12" cy="16.2" r=".7" fill="currentColor" stroke="none"/>',
  user: '<circle cx="12" cy="8.4" r="3.6"/><path d="M4.8 20.2a7.4 7.4 0 0 1 14.4 0"/>',
  info: '<circle cx="12" cy="12" r="8.4"/><path d="M12 11v5.4"/><circle cx="12" cy="7.9" r=".75" fill="currentColor" stroke="none"/>',
  home: '<path d="M4 10.6 12 4l8 6.6"/><path d="M6.4 9.6V20h11.2V9.6"/>',
  edit: '<path d="M4.6 19.4h4l9.2-9.2-4-4-9.2 9.2z"/><path d="M15.6 4.2l4 4"/>',
  copy: '<rect x="9" y="9" width="10.5" height="10.5" rx="2.6"/><path d="M6.6 15H5.4A1.5 1.5 0 0 1 4 13.5V5.5A1.5 1.5 0 0 1 5.5 4h8a1.5 1.5 0 0 1 1.5 1.5v1.2"/>',
  key: '<circle cx="8.4" cy="15.6" r="3.4"/><path d="M10.9 13.1 20 4"/><path d="M16.4 7.6l2.2 2.2"/>',
  globe: '<circle cx="12" cy="12" r="7.6"/><path d="M4.6 12h14.8"/><path d="M12 4.4c2.2 2.2 3.4 4.8 3.4 7.6s-1.2 5.4-3.4 7.6c-2.2-2.2-3.4-4.8-3.4-7.6s1.2-5.4 3.4-7.6z"/>',
  power: '<path d="M12 4.6v6.2"/><path d="M7.4 7.6a6.4 6.4 0 1 0 9.2 0"/>',
  logout: '<path d="M14.4 6.4V4.6H5.6v14.8h8.8v-1.8"/><path d="M10.6 12h9"/><path d="M16.6 8.8 19.8 12l-3.2 3.2"/>',
  camera: '<rect x="3" y="7" width="18" height="13" rx="2.6"/><path d="M8.6 7 10 4.2h4L15.4 7"/><circle cx="12" cy="13.5" r="3.4"/>',
  sound: '<path d="M4.5 9.2h3.3L13 4.8v14.4L7.8 14.8H4.5z"/><path d="M16.4 9.1a4.2 4.2 0 0 1 0 5.8"/><path d="M18.8 6.6a7.6 7.6 0 0 1 0 10.8"/>',
  window: '<rect x="3.6" y="4.6" width="16.8" height="14.8" rx="2.4"/><path d="M3.6 9.2h16.8"/><path d="M6.6 7h.01M9.2 7h.01"/>',
};

export function icon(name: string, size = 18, sw = 1.6): string {
  const d = PATHS[name] ?? "";
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}

/** 品牌标记：一枚扁平四角星，颜色跟随 currentColor */
export function novaMark(size = 26): string {
  return `<svg class="nova-mark" viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true">
    <path d="M20 4.5c1.2 7.4 3.9 10.1 11.3 11.3C23.9 17 21.2 19.7 20 27.1c-1.2-7.4-3.9-10.1-11.3-11.3C16.1 14.6 18.8 11.9 20 4.5Z" fill="currentColor"/>
    <circle cx="28.6" cy="30.4" r="3" fill="currentColor" opacity=".38"/>
  </svg>`;
}

export { PATHS as ICON_PATHS };