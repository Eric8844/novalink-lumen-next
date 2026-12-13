const fs = require("fs");

/* ---------- data.ts：补新类型 ---------- */
{
  const path = "src/data.ts";
  let text = fs.readFileSync(path, "utf8");
  if (!text.includes("export interface Scene")) {
    text += `
export interface PluginView {
  id: string;
  name: string;
  version: string;
  entry: string;
  enabled: boolean;
  disabledReason: string;
  hooks: string[];
  mounts: string[];
  services: string[];
}

export interface PluginHealResult {
  ok: boolean;
  disabled: boolean;
  fused: boolean;
  restartRecommended: boolean;
  message: string;
}

/** 扫描到的插件场景 */
export interface Scene {
  plugins: PluginView[];
  restartRecommended: boolean;
  heal: { fused: boolean; plugins: string[] };
}

export interface PluginLogEntry {
  at: string;
  plugin: string;
  kind: string;
  message: string;
  stack: string;
  fused: boolean;
}
`;
  }
  fs.writeFileSync(path, text);
  console.log("data.ts types appended");
}

/* ---------- core.ts ---------- */
{
  const path = "src/core.ts";
  let L = fs.readFileSync(path, "utf8").split(/\r?\n/);

  // watchMsCode 回调改成事件对象
  const sig = L.findIndex((l) => l.startsWith("export function watchMsCode("));
  if (sig >= 0) L[sig] = "export function watchMsCode(cb: (ev: MsCodeEvent) => void): () => void {";

  // 删掉 TauriCore 里残留的旧插件方法块
  const classAt = L.findIndex((l) => l.startsWith("class TauriCore"));
  const oldAt = L.findIndex((l, i) => i > classAt && l.trim() === "/* ---- 插件 ---- */");
  if (oldAt >= 0) {
    const nextComment = L.findIndex((l, i) => i > oldAt && l.trim().startsWith("/* ---- "));
    const end = nextComment > 0 ? nextComment : L.length - 1;
    L.splice(oldAt, end - oldAt);
  }

  // MockCore 补回任务助手
  const mockAt = L.findIndex((l) => l.startsWith("class MockCore"));
  const anchor = L.findIndex((l, i) => i > mockAt && l.trim() === "private active = new Map<string, Task>();");
  if (anchor >= 0) {
    L.splice(
      anchor + 1,
      0,
      "",
      "  /** 演示任务：起一条进度，自己往前走，走完留一会儿再消失 */",
      "  private spawn(label: string, phase: string, total: number): string {",
      "    const id = `demo:${label}:${this.active.size}:${Date.now()}`;",
      "    const task: Task = { id, label, phase, done: 0, total, speed: 0, state: \"running\" };",
      "    this.active.set(id, task);",
      "    this.publish();",
      "    const step = Math.max(1, Math.round(total / 26));",
      "    const timer = window.setInterval(() => {",
      "      const live = this.active.get(id);",
      "      if (!live) {",
      "        window.clearInterval(timer);",
      "        return;",
      "      }",
      "      if (live.state !== \"running\") {",
      "        window.clearInterval(timer);",
      "        if (live.state === \"cancelled\") window.setTimeout(() => { this.active.delete(id); this.publish(); }, 600);",
      "        return;",
      "      }",
      "      live.done = Math.min(live.total, live.done + step);",
      "      live.speed = Math.round(step * 5);",
      "      if (live.done >= live.total) {",
      "        live.state = \"done\";",
      "        live.phase = \"完成\";",
      "        window.clearInterval(timer);",
      "        window.setTimeout(() => { this.active.delete(id); this.publish(); }, 1500);",
      "      }",
      "      this.publish();",
      "    }, 220);",
      "    return id;",
      "  }",
      "",
      "  private publish(): void {",
      "    for (const listener of mockTaskListeners) listener(this.snapshot());",
      "  }",
    );
  }

  const file = L.join("\n") + `
/** 预览里谁在听任务变化（目前只有底栏）；真机上由 Tauri 事件推 */
const mockTaskListeners: ((tasks: Task[]) => void)[] = [];
`;
  fs.writeFileSync(path, file);
  console.log("core.ts helpers restored");
}
