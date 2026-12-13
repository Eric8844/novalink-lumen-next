//! 生成一个符合当前插件规范的骨架目录。
//!
//! 用法：cargo run --release --bin new-plugin -- <id> [--dir <plugins 目录>]
//! 例：  cargo run --release --bin new-plugin -- demo.hello

use std::path::PathBuf;

fn main() {
    let mut args = std::env::args().skip(1);
    let Some(id) = args.next() else {
        eprintln!("用法：new-plugin <id> [--dir <插件目录>]");
        std::process::exit(2);
    };
    let mut root = default_root();
    while let Some(flag) = args.next() {
        if flag == "--dir" {
            match args.next() {
                Some(dir) => root = PathBuf::from(dir),
                None => {
                    eprintln!("--dir 后面要跟一个路径");
                    std::process::exit(2);
                }
            }
        }
    }

    if id.trim().is_empty() || id.contains(std::path::MAIN_SEPARATOR) || id.contains("..") {
        eprintln!("插件 id 不能为空，也不能带路径分隔符");
        std::process::exit(2);
    }

    let dir = root.join(&id);
    if dir.exists() {
        eprintln!("{} 已经存在，换个 id 或者先删掉它", dir.display());
        std::process::exit(1);
    }
    if let Err(e) = std::fs::create_dir_all(&dir) {
        eprintln!("建目录失败：{e}");
        std::process::exit(1);
    }

    let manifest = format!(
        r#"[plugin]
id = "{id}"
name = "{name}"
version = "0.1.0"
entry = "index.js"

[extensions]
hooks = ["app.startup"]
ui = ["home.afterCards"]
services = []
"#,
        id = id,
        name = id,
    );

    let entry = r#"// 插件入口：宿主会调用 init(host)，把 hooks / ui / services 收回去。
export function init(host) {
  host.log("hello from plugin", host.state?.view ?? "unknown");

  return {
    hooks: {
      "app.startup": async (payload) => {
        host.log("startup", payload.startedAt ?? 0);
        return payload;
      },
    },
    ui: {
      mount: {
        "home.afterCards": (el) => {
          el.innerHTML =
            '<div class="nl-plug-card"><b>插件已挂上</b><span>这段界面来自 index.js</span></div>';
        },
      },
    },
  };
}
"#;

    let css = r#".nl-plug-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  border-radius: var(--r-md, 12px);
  background: var(--surface-2, #f4f4f6);
}
.nl-plug-card b { font-size: 13px; }
.nl-plug-card span { font-size: 12px; opacity: 0.7; }
"#;

    for (name, content) in [("plugin.toml", manifest), ("index.js", entry.to_string()), ("ui.css", css.to_string())] {
        let path = dir.join(name);
        if let Err(e) = std::fs::write(&path, content) {
            eprintln!("写 {} 失败：{e}", path.display());
            std::process::exit(1);
        }
        println!("写入 {}", path.display());
    }

    println!("\n插件 {} 已经建好，打开启动器的「插件」页点「重新扫描」就能看到。", id);
}

/// 默认放到 %APPDATA%\com.novalink.lumennext\plugins
fn default_root() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("com.novalink.lumennext").join("plugins")
}
