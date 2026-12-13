//! 整合包：把一个 .mrpack（或本地 .zip）装成一个能直接玩的版本。
//!
//! 为什么不自己重写一遍安装：版本文件、加载器、Java 这些坑前面的管线已经踩平了，
//! 这里只负责「整合包特有的那部分」——把包里的清单读出来、把包里的模组逐个取回来、
//! 把 overrides 里的配置文件按版本目录摆好，剩下的交给现成的安装流程。

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, State};

use crate::{gamedirs, install, java, loaders, remote, settings, versions, Hub};

/// 包清单里的一条待下载文件
pub struct PackFile {
    pub path: String,
    pub url: String,
    pub size: u64,
}

/// 包清单（modrinth.index.json）里我们关心的部分
pub struct PackIndex {
    pub name: String,
    pub mc: String,
    /// (加载器, 版本号)，比如 ("fabric", "0.16.5")
    pub loader: Option<(String, String)>,
    pub files: Vec<PackFile>,
}

/// 把清单解析成能用的数据。包里没有清单、或者清单缺关键字段时，直接给中文原因。
pub fn parse_index(raw: &str) -> Result<PackIndex, String> {
    let v: Value =
        serde_json::from_str(raw).map_err(|_| "整合包里的清单读不出来，可能没下完整。".to_string())?;
    let deps = v
        .get("dependencies")
        .and_then(|d| d.as_object())
        .ok_or_else(|| "这个包里没写清楚要哪个游戏版本。".to_string())?;
    let mc = deps
        .get("minecraft")
        .and_then(|m| m.as_str())
        .filter(|m| !m.trim().is_empty())
        .ok_or_else(|| "这个包里没写清楚要哪个游戏版本。".to_string())?
        .to_string();

    // 一个包里只会有一个加载器；顺序按「越具体越优先」排
    let loader = ["fabric-loader", "quilt-loader", "neoforge", "forge"]
        .iter()
        .find_map(|key| {
            deps.get(*key)
                .and_then(|x| x.as_str())
                .filter(|x| !x.trim().is_empty())
                .map(|ver| (key.trim_end_matches("-loader").to_string(), ver.to_string()))
        });

    let files = v
        .get("files")
        .and_then(|f| f.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|f| {
                    let path = f.get("path").and_then(|p| p.as_str())?.to_string();
                    let url = f
                        .get("downloads")
                        .and_then(|d| d.as_array())
                        .and_then(|d| d.first())
                        .and_then(|u| u.as_str())?
                        .to_string();
                    let size = f.get("fileSize").and_then(|s| s.as_u64()).unwrap_or(0);
                    Some(PackFile { path, url, size })
                })
                .collect()
        })
        .unwrap_or_default();

    let name = v
        .get("name")
        .and_then(|n| n.as_str())
        .map(|n| n.trim().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "整合包".to_string());

    Ok(PackIndex {
        name,
        mc,
        loader,
        files,
    })
}

/// 包里的路径只允许落在目标目录里面；`..`、盘符、绝对路径一律拒绝。
pub fn safe_rel(root: &Path, rel: &str) -> Option<PathBuf> {
    let rel = rel.trim().replace('\\', "/");
    if rel.is_empty() || rel.starts_with('/') || rel.contains(':') {
        return None;
    }
    let mut out = root.to_path_buf();
    for part in rel.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            return None;
        }
        out.push(part);
    }
    if out.starts_with(root) {
        Some(out)
    } else {
        None
    }
}

fn clean_label(raw: &str) -> String {
    let label: String = raw
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => ' ',
            c if c.is_control() => ' ',
            c => c,
        })
        .collect();
    label.trim().to_string()
}

/// 把一个整合包文件装成版本，返回最终版本名
pub async fn install_from_file(
    hub: &Arc<Hub>,
    file: &Path,
    name_hint: Option<String>,
    task: String,
) -> Result<String, String> {
    let client = install::http();
    let progress = Arc::clone(&hub.progress);
    let raw_label = name_hint.clone().unwrap_or_else(|| "整合包".to_string());
    let label = clean_label(&raw_label);
    let label = if label.is_empty() { "整合包".to_string() } else { label };
    progress.begin(&task, &label);

    let result = install_inner(&client, hub, file, name_hint, &task).await;
    match &result {
        Ok(_) => progress.finish(&task),
        Err(_) => progress.fail(&task),
    }
    result
}

async fn install_inner(
    client: &reqwest::Client,
    hub: &Arc<Hub>,
    file: &Path,
    name_hint: Option<String>,
    task: &str,
) -> Result<String, String> {
    let game = hub.game_dir();

    progress_phase(hub, task, "正在读整合包里的清单");
    let raw = read_index_from_zip(file)?;
    let index = parse_index(&raw)?;
    let pack_name = clean_label(
        &name_hint
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| index.name.clone()),
    );
    let pack_name = if pack_name.is_empty() {
        "整合包".to_string()
    } else {
        pack_name
    };

    if index.mc.trim().is_empty() {
        return Err("这个包没写要哪个游戏版本，装不了。".to_string());
    }

    // 1. 先把游戏本体装上（已经有了就复用，现有流程会自己跳过）
    progress_phase(hub, task, "正在准备游戏版本");
    let list = remote::list(client, &hub.data_dir).await?;
    let entry = list
        .into_iter()
        .find(|v| v.id == index.mc)
        .ok_or_else(|| format!("这个包要 {}，本机清单里没有这个版本。", index.mc))?;
    install::install(
        Arc::clone(&hub.progress),
        client.clone(),
        game.clone(),
        entry.id.clone(),
        entry.url.clone(),
    )
    .await?;

    // 2. 装加载器：合并出来的那一份就是我要往里放模组的版本
    let installed = match &index.loader {
        Some((key, version)) => {
            progress_phase(hub, task, "正在装模组加载器");
            install_loader(client, hub, &game, &entry.id, key, version).await?
        }
        None => entry.id.clone(),
    };

    // 隔不隔离要按点击那一刻的设置算，装到一半用户改了也不影响这次的结果
    let snapshot = hub
        .settings
        .lock()
        .map(|s| s.clone())
        .unwrap_or_else(|e| e.into_inner().clone());
    let isolated = settings::version_isolated(&snapshot, &installed);
    let content = gamedirs::contents_root(&game, Some(&installed), isolated);

    // 3. 包里的 overrides 是作者调好的配置，原样铺进版本目录
    progress_phase(hub, task, "正在解开包里的配置文件");
    extract_overrides(file, &content)?;

    // 4. 逐条取回清单里的模组与资源
    let total: u64 = index.files.iter().map(|f| f.size).sum();
    progress_total(hub, task, total);
    for item in &index.files {
        if hub.progress.is_cancelled(task) {
            return Err("这次安装已经取消了。".to_string());
        }
        let target = safe_rel(&content, &item.path)
            .ok_or_else(|| format!("包里的 {} 指向了不该写的位置，已经跳过。", item.path))?;
        let name = target
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| item.path.clone());
        progress_phase(hub, task, &format!("正在取 {name}"));
        if let Some(parent) = target.parent() {
            let _ = tokio::fs::create_dir_all(parent).await;
        }
        match client.get(&item.url).send().await {
            Ok(resp) if resp.status().is_success() => match resp.bytes().await {
                Ok(bytes) => {
                    if tokio::fs::write(&target, &bytes).await.is_ok() {
                        hub.progress.bump(task, bytes.len() as u64);
                    }
                }
                Err(_) => continue,
            },
            // 单个文件失败不该拖垮整包；剩下的继续装，最后汇总仍能玩
            _ => continue,
        }
        if item.size > 0 && total == 0 {
            hub.progress.bump(task, item.size);
        }
    }

    // 5. 记一下这是哪个包，下次在版本列表里能看出它不是手动装的
    progress_phase(hub, task, "最后收个尾");
    mark_pack(&game, &installed, &pack_name, &index.mc);

    // 用户名和版本名都说得出这个包叫什么，比一串加载器编号好认
    let renamed = versions::rename(&game, &installed, &pack_name).unwrap_or(installed.clone());
    Ok(renamed)
}

/// 从 zip 里取出 modrinth.index.json 的原文
fn read_index_from_zip(file: &Path) -> Result<String, String> {
    use std::io::Read;
    let handle = std::fs::File::open(file).map_err(|_| "这个文件打不开了，看看它还在不在。".to_string())?;
    let mut zip = zip::ZipArchive::new(handle)
        .map_err(|_| "这个文件不是完整的整合包，可能没下完。".to_string())?;
    let mut entry = zip
        .by_name("modrinth.index.json")
        .map_err(|_| "这个包里没有清单，可能不是整合包，或者用的是别的格式。".to_string())?;
    let mut raw = String::new();
    entry
        .read_to_string(&mut raw)
        .map_err(|_| "整合包里的清单读不出来。".to_string())?;
    Ok(raw)
}

/// 把 overrides/ 下面的东西按相对路径铺进版本目录
fn extract_overrides(file: &Path, content: &Path) -> Result<(), String> {
    let handle = std::fs::File::open(file).map_err(|_| "这个文件打不开了。".to_string())?;
    let mut zip = zip::ZipArchive::new(handle)
        .map_err(|_| "这个文件不是完整的整合包，可能没下完。".to_string())?;
    for i in 0..zip.len() {
        let Ok(mut entry) = zip.by_index(i) else { continue };
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().to_string();
        let Some(rest) = name.strip_prefix("overrides/") else { continue };
        let Some(target) = safe_rel(content, rest) else { continue };
        if let Some(parent) = target.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let mut buffer = Vec::new();
        if std::io::Read::read_to_end(&mut entry, &mut buffer).is_ok() {
            if let Ok(mut out) = std::fs::File::create(&target) {
                let _ = out.write_all(&buffer);
            }
        }
    }
    Ok(())
}

/// 在版本信息里留个记号，说明它是从哪个整合包装出来的
fn mark_pack(game: &Path, id: &str, pack_name: &str, mc: &str) {
    let dir = versions::version_dir(game, id);
    let json_path = dir.join(format!("{id}.json"));
    let Ok(raw) = std::fs::read_to_string(&json_path) else { return };
    let Ok(mut v) = serde_json::from_str::<Value>(&raw) else { return };
    if let Some(obj) = v.as_object_mut() {
        obj.insert("lumenMc".into(), json!(mc));
        obj.insert("lumenPack".into(), json!({ "name": pack_name }));
        if let Ok(text) = serde_json::to_string_pretty(&v) {
            let _ = std::fs::write(&json_path, text);
        }
    }
}

async fn install_loader(
    client: &reqwest::Client,
    hub: &Arc<Hub>,
    game: &Path,
    mc: &str,
    key: &str,
    version: &str,
) -> Result<String, String> {
    if key == "fabric" || key == "quilt" {
        let (new_id, json) = loaders::merge_fabric_like(client, game, mc, key, version).await?;
        install::install_json(
            Arc::clone(&hub.progress),
            client.clone(),
            game.to_path_buf(),
            new_id.clone(),
            json,
        )
        .await?;
        return Ok(new_id);
    }
    let data = hub.data_dir.clone();
    let javas = java::scan(&data, game, "");
    // 装 Forge/NeoForge 的安装器要一份 Java。本机没有就现场补一份，
    // 不要甩一句「找不到 Java」让玩家自己去找。
    let java = match java::pick(&javas, 8) {
        Some(j) => j,
        None => {
            java::ensure(Arc::clone(&hub.progress), client.clone(), data.clone(), 8).await?
        }
    };
    let (prefix, url) = if key == "neoforge" {
        (
            "neoforge",
            format!("https://maven.neoforged.net/releases/net/neoforged/neoforge/{version}/neoforge-{version}-installer.jar"),
        )
    } else {
        (
            "forge",
            format!(
                "https://maven.minecraftforge.net/net/minecraftforge/forge/{mc}-{version}/forge-{mc}-{version}-installer.jar"
            ),
        )
    };
    let _ = prefix;
    loaders::install_via_installer(
        Arc::clone(&hub.progress),
        client.clone(),
        game.to_path_buf(),
        PathBuf::from(java.path),
        url,
    )
    .await
}

fn progress_phase(hub: &Arc<Hub>, task: &str, text: &str) {
    hub.progress.phase(task, text);
}

fn progress_total(hub: &Arc<Hub>, task: &str, total: u64) {
    hub.progress.total(task, total);
}

/* ---------------- 对外命令 ---------------- */

/// 弹一个选择框，让用户挑一个本地整合包
#[tauri::command]
pub async fn lumen_pick_pack() -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || {
        rfd::FileDialog::new()
            .add_filter("整合包", &["mrpack", "zip"])
            .set_title("挑一个整合包")
            .pick_file()
            .map(|p| p.to_string_lossy().to_string())
    })
    .await
    .map_err(|_| "打开文件选择窗口时出了点状况，重试一次看看。".to_string())
}

/// 把一个线上整合包装成本机版本
#[tauri::command]
pub async fn lumen_pack_install(
    app: AppHandle,
    state: State<'_, Arc<Hub>>,
    project_id: String,
    version_id: String,
) -> Result<String, String> {
    let hub = Arc::clone(&state);
    let client = install::http();
    let task = format!("pack:{project_id}");

    // 先把这份整合包的下载地址问出来
    hub.progress.begin(&task, "整合包");
    hub.progress.phase(&task, "正在打听这份整合包");
    let version = match fetch_version(&client, &version_id).await {
        Ok(v) => v,
        Err(e) => {
            hub.progress.fail(&task);
            return Err(e);
        }
    };
    let url = version
        .get("files")
        .and_then(|f| f.as_array())
        .and_then(|f| f.first())
        .and_then(|f| f.get("url"))
        .and_then(|u| u.as_str())
        .ok_or_else(|| "这份整合包还没有能下载的文件。".to_string())?;
    let label = version
        .get("name")
        .and_then(|n| n.as_str())
        .unwrap_or(&project_id)
        .to_string();

    // 落到临时文件里，装完就删
    let cache = hub.data_dir.join("cache");
    let _ = tokio::fs::create_dir_all(&cache).await;
    let temp = cache.join(format!("{}.mrpack", safe_file_stem(&version_id)));
    hub.progress.phase(&task, "正在下载整合包");
    let bytes = client
        .get(url)
        .send()
        .await
        .map_err(|_| "整合包没下下来，网络好像不太好。".to_string())?
        .bytes()
        .await
        .map_err(|_| "整合包没下完整，再试一次。".to_string())?;
    tokio::fs::write(&temp, &bytes)
        .await
        .map_err(|_| "整合包存不下来，看看磁盘还有没有空间。".to_string())?;
    hub.progress.bump(&task, bytes.len() as u64);
    hub.progress.finish(&task);

    let result = install_from_file(&hub, &temp, Some(label), task.clone()).await;
    let _ = tokio::fs::remove_file(&temp).await;
    let installed = result?;
    let _ = app.emit("versions://changed", ());
    Ok(installed)
}

/// 导入本地整合包文件
#[tauri::command]
pub async fn lumen_pack_import(
    app: AppHandle,
    state: State<'_, Arc<Hub>>,
    path: String,
) -> Result<String, String> {
    let hub = Arc::clone(&state);
    let file = PathBuf::from(&path);
    if !file.is_file() {
        return Err("这个文件找不到了，可能被移走或者删掉了。".to_string());
    }
    let name = file
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "整合包".to_string());
    let task = format!("pack:import:{name}");
    let installed = install_from_file(&hub, &file, Some(name), task).await?;
    let _ = app.emit("versions://changed", ());
    Ok(installed)
}

fn safe_file_stem(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        .collect()
}

/// 资源站上这份文件的地址；主站不通就换备用线路
async fn fetch_version(client: &reqwest::Client, version_id: &str) -> Result<Value, String> {
    let bases = [
        "https://api.modrinth.com/v2/version",
        "https://mod.mcimirror.top/modrinth/v2/version",
    ];
    let mut last = "暂时问不到这份整合包的资料，过一会儿再试。".to_string();
    for base in bases {
        let url = format!("{base}/{version_id}");
        match client.get(&url).send().await {
            Ok(resp) if resp.status().is_success() => match resp.json::<Value>().await {
                Ok(v) => return Ok(v),
                Err(_) => last = "整合包的资料读不懂，可能线路有问题。".to_string(),
            },
            _ => {}
        }
    }
    Err(last)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> &'static str {
        r#"{
          "formatVersion": 1,
          "name": "更好的冒险",
          "dependencies": { "minecraft": "1.21.1", "fabric-loader": "0.16.5" },
          "files": [
            { "path": "mods/sodium.jar", "downloads": ["https://example.com/sodium.jar"], "fileSize": 1024 },
            { "path": "mods/lithium.jar", "downloads": ["https://example.com/lithium.jar"], "fileSize": 2048 }
          ]
        }"#
    }

    #[test]
    fn index_parses() {
        let index = parse_index(sample()).expect("清单应该能读");
        assert_eq!(index.mc, "1.21.1");
        assert_eq!(index.files.len(), 2);
        assert_eq!(index.name, "更好的冒险");
        let (key, version) = index.loader.expect("应该认出加载器");
        assert_eq!(key, "fabric");
        assert_eq!(version, "0.16.5");
    }

    #[test]
    fn index_without_minecraft_is_rejected() {
        let raw = r#"{ "dependencies": { "fabric-loader": "0.16.5" }, "files": [] }"#;
        assert!(parse_index(raw).is_err());
    }

    #[test]
    fn paths_cannot_escape() {
        let root = Path::new("C:/mc");
        assert!(safe_rel(root, "mods/a.jar").is_some());
        assert!(safe_rel(root, "../evil.jar").is_none());
        assert!(safe_rel(root, "mods/../../evil.jar").is_none());
        assert!(safe_rel(root, "C:/windows/system32").is_none());
        assert!(safe_rel(root, "/etc/passwd").is_none());
    }
}
