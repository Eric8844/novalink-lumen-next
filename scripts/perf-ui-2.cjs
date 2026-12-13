const fs = require("fs");

let c = fs.readFileSync("src/core.ts", "utf8");

/* 1) mock 的 env 补齐新字段 */
if (!c.includes("musicAutoplay: true,")) {
  c = c.replace(
    "  lastSeenVersion: \"0.1.0\",\n  askDownloadDir: false,\n};",
    "  lastSeenVersion: \"0.1.0\",\n  askDownloadDir: false,\n  musicAutoplay: true,\n  memoryAuto: true,\n  memoryMb: 4096,\n  downloadThreads: 0,\n};",
  );
}

/* 2) 接口 */
if (!c.includes("perfPrefs(")) {
  c = c.replace(
    "  downloadPrefs(ask?: boolean): Promise<Env>;",
    [
      "  downloadPrefs(ask?: boolean): Promise<Env>;",
      "  /** 内存上限与同时下载的线程数；0 线程 = 自动 */",
      "  perfPrefs(patch: { memoryAuto?: boolean; memoryMb?: number; threads?: number }): Promise<Env>;",
      "  /** 启动时自动播放背景音乐 */",
      "  musicAutoplay(on: boolean): Promise<Env>;",
    ].join("\n"),
  );
}

/* 3) Mock 实现：放在 mock 的 downloadPrefs 之后 */
if (!c.includes("async perfPrefs(")) {
  c = c.replace(
    "  async downloadPrefs(ask?: boolean): Promise<Env> {",
    [
      "  async perfPrefs(patch: { memoryAuto?: boolean; memoryMb?: number; threads?: number }): Promise<Env> {",
      "    const env = this.envState;",
      "    if (patch.memoryAuto !== undefined) env.memoryAuto = patch.memoryAuto;",
      "    if (patch.memoryMb !== undefined) env.memoryMb = patch.memoryMb;",
      "    if (patch.threads !== undefined) env.downloadThreads = patch.threads;",
      "    return { ...env };",
      "  }",
      "",
      "  async musicAutoplay(on: boolean): Promise<Env> {",
      "    this.envState.musicAutoplay = on;",
      "    return { ...this.envState };",
      "  }",
      "",
      "  async downloadPrefs(ask?: boolean): Promise<Env> {",
    ].join("\n"),
  );
}

/* 4) Tauri 实现 */
if (!c.includes("lumen_perf_prefs")) {
  c = c.replace(
    "  downloadPrefs(ask?: boolean): Promise<Env> {\n    return this.invoke(\"lumen_download_prefs\", { ask: ask ?? null });\n  }",
    [
      "  downloadPrefs(ask?: boolean): Promise<Env> {",
      "    return this.invoke(\"lumen_download_prefs\", { ask: ask ?? null });",
      "  }",
      "",
      "  perfPrefs(patch: { memoryAuto?: boolean; memoryMb?: number; threads?: number }): Promise<Env> {",
      "    return this.invoke(\"lumen_perf_prefs\", {",
      "      memoryAuto: patch.memoryAuto ?? null,",
      "      memoryMb: patch.memoryMb ?? null,",
      "      downloadThreads: patch.threads ?? null,",
      "    });",
      "  }",
      "",
      "  musicAutoplay(on: boolean): Promise<Env> {",
      "    return this.invoke(\"lumen_music_autoplay\", { on });",
      "  }",
    ].join("\n"),
  );
}

fs.writeFileSync("src/core.ts", c, "utf8");
console.log("core.ts patched");
