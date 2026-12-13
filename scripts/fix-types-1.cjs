const fs = require("fs");

function patch(file, edits) {
  let text = fs.readFileSync(file, "utf8");
  for (const [from, to, label] of edits) {
    if (!text.includes(from)) {
      console.error("MISS", file, label);
      continue;
    }
    text = text.split(from).join(to);
    console.log("ok", file, label);
  }
  fs.writeFileSync(file, text, "utf8");
}

patch("src/views.ts", [
  ["  /** 内核插件（Rust 动态库）：能改启动参数的那一类 */\n  kernelPlugins: KernelPlugin[];\n", "", "drop kernel field"],
]);

patch("src/main.ts", [
  ["      void scanPlugins(true);", "      void scanPlugins();", "scanPlugins args"],
  ["      mc: baseMc(v),", "      mc: baseMc(v.id),", "baseMc arg"],
  [
    "  const bridge = window.__TAURI__?.webview;",
    "  const bridge = (window as unknown as { __TAURI__?: { webview?: { onDragDropEvent?: (cb: (e: { payload: unknown }) => void) => Promise<unknown> } } }).__TAURI__?.webview;",
    "tauri webview typing",
  ],
  [
    "    void bridge.onDragDropEvent((event) => {",
    "    void bridge.onDragDropEvent((event: { payload: unknown }) => {",
    "event typing",
  ],
]);

patch("src/core.ts", [
  [
    `export function friendly(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  const text = raw.replace(/^Error:\\s*/i, "").trim();
  if (!text) return "刚才那一步没成功，再试一次看看。";`,
    `export function friendly(e: unknown, fallback?: string): string {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  const text = raw.replace(/^Error:\\s*/i, "").trim();
  if (!text) return fallback ?? "刚才那一步没成功，再试一次看看。";`,
    "friendly fallback",
  ],
]);

patch("src/pluginRuntime.ts", [
  [
    `    if (!el) {
      el.appendChild(document.createElement("div"));
      return;
    }`,
    `    if (!el) {
      // 锚点还没画出来（比如设置页别的分区）：跳过，下次切换再挂
      return;
    }`,
    "null guard",
  ],
]);
