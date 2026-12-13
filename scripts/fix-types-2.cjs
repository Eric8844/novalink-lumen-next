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

patch("src/main.ts", [["    kernelPlugins: [],\n", "", "drop kernelPlugins init"]]);

patch("src/core.ts", [
  ["  Contents,\n", "  Contents,\n  ContentItem,\n", "import ContentItem"],
]);

const body = `  logReport(id?: string | null): Promise<LogReport> {
    return this.invoke("lumen_log_report", { id: id ?? null });
  }

  setUsername(name: string): Promise<Env> {
    return this.invoke("lumen_set_username", { name });
  }

  accounts(): Promise<Account[]> {
    return this.invoke("lumen_accounts");
  }

  accountAdd(name: string): Promise<Env> {
    return this.invoke("lumen_account_add", { name });
  }

  accountSwitch(id: string): Promise<Env> {
    return this.invoke("lumen_account_switch", { id });
  }

  accountRename(id: string, name: string): Promise<Env> {
    return this.invoke("lumen_account_rename", { id, name });
  }

  accountRemove(id: string): Promise<Env> {
    return this.invoke("lumen_account_remove", { id });
  }

  accountSkin(id: string): Promise<Env> {
    return this.invoke("lumen_account_skin", { id });
  }

  accountRefreshSkin(id?: string | null): Promise<Env> {
    return this.invoke("lumen_account_refresh_skin", { id: id ?? null });
  }

  accountUploadSkin(id: string): Promise<void> {
    return this.invoke("lumen_account_upload_skin", { id });
  }

  appearance(patch: Partial<Appearance>): Promise<Appearance> {
    return this.invoke("lumen_appearance", {
      theme: patch.theme ?? null,
      accent: patch.accent ?? null,
      bgKind: patch.bgKind ?? null,
      bgPath: patch.bgPath ?? null,
      bgDim: patch.bgDim ?? null,
    });
  }

  music(list: Track[]): Promise<Track[]> {
    return this.invoke("lumen_music", { list });
  }

  pickMedia(kind: "image" | "video" | "audio" | "music" | "skin"): Promise<MediaPick | MediaPick[] | null> {
    return this.invoke("lumen_pick_media", { kind });
  }

  tasks(): Promise<Task[]> {
    return this.invoke("task_list");
  }

  cancel(taskId: string): Promise<void> {
    return this.invoke("task_cancel", { id: taskId });
  }

  history(offset: number, limit: number): Promise<HistoryPage> {
    return this.invoke("lumen_history", { offset, limit });
  }

  historyClear(): Promise<void> {
    return this.invoke("lumen_history_clear");
  }

`;

let text = fs.readFileSync("src/core.ts", "utf8");
const anchor = "class TauriCore implements LumenCore {";
const at = text.indexOf(anchor);
if (at < 0) {
  console.error("MISS TauriCore anchor");
} else {
  const eol = text.indexOf("\n", at);
  text = text.slice(0, eol + 1) + body + text.slice(eol + 1);
  fs.writeFileSync("src/core.ts", text, "utf8");
  console.log("ok TauriCore methods");
}
