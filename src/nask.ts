/**
 * 自己的小对话框：改名、删除这种「问一句」的场景不再用浏览器自带的
 * prompt / confirm —— 那套弹窗带着 tauri.localhost 的标题，和界面完全两个样子。
 */

export type AskTextOptions = {
  title: string;
  label?: string;
  value?: string;
  placeholder?: string;
  hint?: string;
  ok?: string;
  cancel?: string;
};

export type AskOkOptions = {
  title: string;
  message: string;
  ok?: string;
  cancel?: string;
  danger?: boolean;
};

type Cleanup = () => void;

let openCount = 0;

function mount(html: string, onKey: (e: KeyboardEvent) => boolean): {
  root: HTMLDivElement;
  cleanup: Cleanup;
} {
  const root = document.createElement("div");
  root.className = "nask-root";
  root.innerHTML = html;
  // 弹窗挂在 body 上：页面切换、局部重画都影响不到它
  document.body.appendChild(root);
  openCount += 1;
  document.body.classList.add("nask-open");

  const keyboard = (e: KeyboardEvent) => {
    if (onKey(e)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  window.addEventListener("keydown", keyboard, true);

  const cleanup: Cleanup = () => {
    window.removeEventListener("keydown", keyboard, true);
    root.remove();
    openCount = Math.max(0, openCount - 1);
    if (openCount === 0) document.body.classList.remove("nask-open");
  };
  return { root, cleanup };
}

/** 问一句话，拿回输入的文字；点取消或按 Esc 返回 null */
export function askText(opts: AskTextOptions): Promise<string | null> {
  return new Promise((resolve) => {
    const ok = opts.ok ?? "确定";
    const cancel = opts.cancel ?? "取消";
    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    const { root, cleanup } = mount(
      `<div class="nask-scrim" data-nask="cancel"></div>
      <section class="nask" role="dialog" aria-modal="true" aria-label="${escapeAttr(opts.title)}">
        <header class="nask-head">
          <h2>${escapeHtml(opts.title)}</h2>
          <button class="icon-btn nask-x" data-nask="cancel" aria-label="${escapeAttr(cancel)}">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>
          </button>
        </header>
        ${opts.label ? `<label class="nask-label" for="nask-input">${escapeHtml(opts.label)}</label>` : ""}
        <input id="nask-input" class="nask-input" type="text" spellcheck="false" autocomplete="off"
          value="${escapeAttr(opts.value ?? "")}" placeholder="${escapeAttr(opts.placeholder ?? "")}" />
        ${opts.hint ? `<p class="nask-hint">${escapeHtml(opts.hint)}</p>` : ""}
        <footer class="nask-acts">
          <button class="btn btn-ghost" data-nask="cancel">${escapeHtml(cancel)}</button>
          <button class="btn btn-primary" data-nask="ok">${escapeHtml(ok)}</button>
        </footer>
      </section>`,
      (e) => {
        if (e.key === "Escape") {
          finish(null);
          return true;
        }
        if (e.key === "Enter" && !e.shiftKey) {
          submit();
          return true;
        }
        return false;
      },
    );

    const input = root.querySelector<HTMLInputElement>("#nask-input");
    const submit = () => {
      const value = (input?.value ?? "").trim();
      // 空名字没有意义，直接当没改过
      if (!value) {
        input?.focus();
        return;
      }
      finish(value);
    };

    root.addEventListener("click", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>("[data-nask]");
      if (!el) return;
      if (el.dataset.nask === "ok") submit();
      else finish(null);
    });

    // 光标落在名字末尾、整段选中：一进来就能直接替换
    requestAnimationFrame(() => {
      input?.focus();
      input?.select();
    });
  });
}

/** 问一句「确定吗」，返回 true / false */
export function askOk(opts: AskOkOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const ok = opts.ok ?? "确定";
    const cancel = opts.cancel ?? "取消";
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    const { root, cleanup } = mount(
      `<div class="nask-scrim" data-nask="cancel"></div>
      <section class="nask" role="dialog" aria-modal="true" aria-label="${escapeAttr(opts.title)}">
        <header class="nask-head">
          <h2>${escapeHtml(opts.title)}</h2>
        </header>
        <p class="nask-msg">${escapeHtml(opts.message)}</p>
        <footer class="nask-acts">
          <button class="btn btn-ghost" data-nask="cancel">${escapeHtml(cancel)}</button>
          <button class="btn ${opts.danger ? "btn-danger" : "btn-primary"}" data-nask="ok">${escapeHtml(ok)}</button>
        </footer>
      </section>`,
      (e) => {
        if (e.key === "Escape") {
          finish(false);
          return true;
        }
        if (e.key === "Enter") {
          finish(true);
          return true;
        }
        return false;
      },
    );

    root.addEventListener("click", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>("[data-nask]");
      if (!el) return;
      finish(el.dataset.nask === "ok");
    });

    requestAnimationFrame(() => {
      root.querySelector<HTMLElement>('[data-nask="ok"]')?.focus();
    });
  });
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function escapeAttr(text: string): string {
  return escapeHtml(text);
}
