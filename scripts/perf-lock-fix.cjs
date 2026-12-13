const fs = require("fs");
const path = "src-tauri/src/lib.rs";
let m = fs.readFileSync(path, "utf8");

m = m.replace(
  [
    "    let hub = hub_of(&state);",
    "    let mut current = hub.settings.lock().unwrap();",
    "    if let Some(auto) = memory_auto {",
    "        current.memory_auto = auto;",
    "    }",
    "    if let Some(mb) = memory_mb {",
    "        current.memory_mb = mb.clamp(512, 65536);",
    "    }",
    "    if let Some(threads) = download_threads {",
    "        current.download_threads = if threads == 0 { 0 } else { threads.clamp(1, 512) };",
    "    }",
    "    let snapshot = current.clone();",
    "    drop(current);",
    "    nl_net::set_max_parallel(threads_limit(&snapshot));",
    "    settings::save(&hub.data_dir, &snapshot)?;",
    "    build_env(hub).await",
  ].join("\n"),
  [
    "    let hub = hub_of(&state);",
    "    // 锁不能跨 .await：先改完、存好，再放出去（MutexGuard 不是 Send）",
    "    let snapshot = {",
    "        let mut current = hub.settings.lock().unwrap();",
    "        if let Some(auto) = memory_auto {",
    "            current.memory_auto = auto;",
    "        }",
    "        if let Some(mb) = memory_mb {",
    "            current.memory_mb = mb.clamp(512, 65536);",
    "        }",
    "        if let Some(threads) = download_threads {",
    "            current.download_threads = if threads == 0 { 0 } else { threads.clamp(1, 512) };",
    "        }",
    "        current.clone()",
    "    };",
    "    nl_net::set_max_parallel(threads_limit(&snapshot));",
    "    settings::save(&hub.data_dir, &snapshot)?;",
    "    build_env(hub).await",
  ].join("\n"),
);

m = m.replace(
  [
    "    let hub = hub_of(&state);",
    "    let mut current = hub.settings.lock().unwrap();",
    "    current.music_autoplay = on;",
    "    let snapshot = current.clone();",
    "    drop(current);",
    "    settings::save(&hub.data_dir, &snapshot)?;",
    "    build_env(hub).await",
  ].join("\n"),
  [
    "    let hub = hub_of(&state);",
    "    let snapshot = {",
    "        let mut current = hub.settings.lock().unwrap();",
    "        current.music_autoplay = on;",
    "        current.clone()",
    "    };",
    "    settings::save(&hub.data_dir, &snapshot)?;",
    "    build_env(hub).await",
  ].join("\n"),
);

fs.writeFileSync(path, m, "utf8");
console.log("lib.rs: 锁作用域收紧");
