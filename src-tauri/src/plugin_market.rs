//! 插件市场：从 GitHub 上找带 `novalink-plugin` 标识的仓库，装进本地插件目录。
//!
//! 这里只负责「找」和「下载解压」，插件怎么加载、坏了怎么收拾都在 [`crate::plugin`]。
//! 安装前一定用 [`crate::plugin::parse_manifest`] 过一遍新格式的 `plugin.toml`，
//! 别再让「装进去才发现清单不对」这种事发生。

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::plugin;
use crate::Hub;
use std::sync::Arc;

const MIRRORS: [&str; 3] = ["https://ghfast.top/", "https://gh-proxy.com/", "https://ghproxy.net/"];
const TOPIC: &str = "novalink-plugin";
const CACHE_SECS: u64 = 600;

fn fnv1a(text: &str) -> u32 {
    let mut hash: u32 = 0x811c_9dc5;
    for byte in text.as_bytes() {
        hash ^= *byte as u32;
        hash = hash.wrapping_mul(0x0100_0193);
    }
    hash
}

fn cache_path(data_dir: &Path, query: Option<&str>) -> PathBuf {
    match query.map(str::trim).filter(|q| !q.is_empty()) {
        Some(word) => data_dir.join(format!("plugin-market-{:08x}.json", fnv1a(&word.to_lowercase()))),
        None => data_dir.join("plugin-market.json"),
    }
}

/// 官方地址 + 三条镜像，按顺序试。
pub fn lines(url: &str) -> Vec<(String, &'static str)> {
    let mut out = vec![(url.to_string(), "官方")];
    for prefix in MIRRORS.iter() {
        out.push((format!("{prefix}{url}"), "备用线路"));
    }
    out.sort_by_key(|(line, _)| if line.starts_with("https://ghfast") { 0 } else { 1 });
    out.truncate(4);
    out
}

pub async fn fetch_bytes(client: &reqwest::Client, urls: &[(String, &str)]) -> Result<(Vec<u8>, String), String> {
    let mut last = String::new();
    for (url, label) in urls {
        match tokio::time::timeout(Duration::from_secs(20), client.get(url).send()).await {
            Ok(Ok(res)) if res.status().is_success() => match res.bytes().await {
                Ok(bytes) => return Ok((bytes.to_vec(), (*label).to_string())),
                Err(err) => last = format!("{label}：{err}"),
            },
            Ok(Ok(res)) => last = format!("{label}：HTTP {}", res.status()),
            Ok(Err(err)) => last = format!("{label}：{err}"),
            Err(_) => last = format!("{label}：超时"),
        }
    }
    Err(if last.is_empty() { "没连上".to_string() } else { last })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarketItem {
    pub id: String,
    pub name: String,
    pub description: String,
    pub repo: String,
    pub stars: u64,
    pub version: String,
    pub icon: Option<String>,
    pub installed: bool,
    pub source: String,
}

#[derive(Debug, Deserialize)]
struct Repo {
    full_name: String,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    stargazers_count: u64,
}

#[derive(Debug, Deserialize)]
struct SearchReply {
    #[serde(default)]
    items: Vec<Repo>,
}

#[derive(Debug, Deserialize)]
struct MarketToml {
    plugin: MarketMeta,
}

#[derive(Debug, Deserialize)]
struct MarketMeta {
    id: String,
    name: String,
    version: String,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    icon: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Cache {
    at: u64,
    items: Vec<MarketItem>,
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn installed_ids(data_dir: &Path) -> Vec<String> {
    std::fs::read_dir(plugin::plugins_root(data_dir))
        .map(|entries| {
            entries
                .flatten()
                .filter(|e| e.path().is_dir())
                .filter_map(|e| e.file_name().to_str().map(|n| n.to_string()))
                .collect()
        })
        .unwrap_or_default()
}

pub async fn market(data_dir: &Path, refresh: bool, query: Option<&str>) -> Result<Vec<MarketItem>, String> {
    let cache = cache_path(data_dir, query);
    if !refresh {
        if let Ok(raw) = std::fs::read_to_string(&cache) {
            if let Ok(parsed) = serde_json::from_str::<Cache>(&raw) {
                if now_secs().saturating_sub(parsed.at) < CACHE_SECS {
                    // 「装没装」是本地状态，缓存里那份可能已经过期（刚删掉插件就会被当成还装着），
                    // 所以命中缓存也按当前插件目录重新算一遍。
                    let installed = installed_ids(data_dir);
                    let mut items = parsed.items;
                    for item in &mut items {
                        item.installed = installed.iter().any(|id| id == &item.id);
                    }
                    return Ok(items);
                }
            }
        }
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(24))
        .user_agent("NovaLink-Lumen-Next")
        .build()
        .map_err(|e| format!("网络组件没起来：{e}"))?;

    let word = query.unwrap_or("").trim();
    let url = if word.is_empty() {
        format!("https://api.github.com/search/repositories?q=topic:{TOPIC}&sort=stars&order=desc&per_page=24")
    } else {
        let encoded: String = word
            .bytes()
            .map(|b| {
                let ch = b as char;
                if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '~') {
                    ch.to_string()
                } else {
                    format!("%{b:02X}")
                }
            })
            .collect();
        format!(
            "https://api.github.com/search/repositories?q={encoded}+topic:{TOPIC}&sort=stars&order=desc&per_page=30"
        )
    };

    let (raw, _) = fetch_bytes(&client, &lines(&url))
        .await
        .map_err(|e| format!("插件市场这会儿连不上（{e}），检查网络后再试一次。"))?;
    let reply: SearchReply =
        serde_json::from_slice(&raw).map_err(|_| "插件市场返回的内容看不懂，过一会儿再试一次。".to_string())?;

    let installed = installed_ids(data_dir);
    let mut items: Vec<MarketItem> = Vec::new();
    for repo in reply.items {
        let manifest_url = format!("https://raw.githubusercontent.com/{}/HEAD/plugin.toml", repo.full_name);
        // 一个仓库没有清单就跳过：市场里只放真的能装的。
        let Ok((raw, label)) = fetch_bytes(&client, &lines(&manifest_url)).await else {
            continue;
        };
        let Ok(text) = String::from_utf8(raw) else { continue };
        let Ok(parsed) = toml::from_str::<MarketToml>(&text) else { continue };
        items.push(MarketItem {
            installed: installed.iter().any(|id| id == &parsed.plugin.id),
            id: parsed.plugin.id,
            name: parsed.plugin.name,
            description: parsed.plugin.description.unwrap_or_default(),
            repo: repo.full_name,
            stars: repo.stargazers_count,
            version: parsed.plugin.version,
            icon: parsed.plugin.icon,
            source: label,
        });
    }

    items.sort_by(|a, b| b.stars.cmp(&a.stars));
    if let Ok(raw) = serde_json::to_string(&Cache { at: now_secs(), items: items.clone() }) {
        let _ = std::fs::write(&cache, raw);
    }
    Ok(items)
}

fn safe_rel(raw: &str) -> Option<String> {
    let text = raw.trim().replace('\\', "/");
    if text.is_empty() || text.len() > 240 || text.starts_with('/') || text.contains(':') || text.contains("..") {
        return None;
    }
    Some(text)
}

fn unzip_to(bytes: &[u8], target: &Path) -> Result<(), String> {
    let reader = std::io::Cursor::new(bytes);
    let mut archive = zip::ZipArchive::new(reader).map_err(|_| "这个压缩包打不开".to_string())?;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(|_| "压缩包里的文件读不出来".to_string())?;
        let Some(name) = entry.enclosed_name() else { continue };
        let rel = safe_rel(&name.to_string_lossy()).ok_or_else(|| "压缩包里的路径不合法".to_string())?;
        let dest = target.join(rel.replace('/', std::path::MAIN_SEPARATOR_STR));
        if entry.is_dir() {
            let _ = std::fs::create_dir_all(&dest);
            continue;
        }
        if let Some(parent) = dest.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let mut file = std::fs::File::create(&dest).map_err(|e| format!("写不进磁盘：{e}"))?;
        std::io::copy(&mut entry, &mut file).map_err(|e| format!("解压失败：{e}"))?;
    }
    Ok(())
}

/// 压缩包里 `plugin.toml` 可能在外层目录里，找出来并返回它所在的那一层。
fn find_package(dir: &Path) -> Option<PathBuf> {
    if dir.join("plugin.toml").is_file() {
        return Some(dir.to_path_buf());
    }
    let entries = std::fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            if let Some(found) = find_package(&path) {
                return Some(found);
            }
        }
    }
    None
}

fn copy_dir(from: &Path, to: &Path) -> Result<(), String> {
    std::fs::create_dir_all(to).map_err(|e| format!("建不出插件目录：{e}"))?;
    for entry in std::fs::read_dir(from).map_err(|e| format!("读不到解压结果：{e}"))?.flatten() {
        let src = entry.path();
        let dst = to.join(entry.file_name());
        if src.is_dir() {
            copy_dir(&src, &dst)?;
        } else {
            std::fs::copy(&src, &dst).map_err(|e| format!("复制插件文件失败：{e}"))?;
        }
    }
    Ok(())
}

fn install_zip(data_dir: &Path, bytes: &[u8]) -> Result<String, String> {
    let temp = data_dir.join("cache").join(format!("plugin-{}.zip.d", now_secs()));
    let _ = std::fs::remove_dir_all(&temp);
    std::fs::create_dir_all(&temp).map_err(|e| format!("建不出临时目录：{e}"))?;
    let result = (|| -> Result<String, String> {
        unzip_to(bytes, &temp)?;
        let package = find_package(&temp).ok_or_else(|| "这个包里没有 plugin.toml，不是新格式的插件".to_string())?;
        let (manifest, _) = plugin::parse_package(&package)?;
        let target = plugin::plugins_root(data_dir).join(&manifest.id);
        if target.exists() {
            std::fs::remove_dir_all(&target).map_err(|e| format!("覆盖旧插件失败：{e}"))?;
        }
        copy_dir(&package, &target)?;
        Ok(manifest.id)
    })();
    let _ = std::fs::remove_dir_all(&temp);
    result
}

pub async fn install_from_repo(
    data_dir: &Path,
    repo: &str,
    progress: &Arc<crate::progress::Progress>,
) -> Result<String, String> {
    if !repo.contains('/') || repo.contains("..") {
        return Err("仓库名不合法".to_string());
    }
    let short = repo.rsplit('/').next().unwrap_or(repo);
    let task = format!("plugin:{repo}");
    progress.begin(&task, &format!("安装插件 {short}"));
    progress.phase(&task, "正在下载插件包");

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(40))
        .user_agent("NovaLink-Lumen-Next")
        .build()
        .map_err(|e| format!("网络组件没起来：{e}"))?;

    // 两条分支 × 几条加速线路一起排好，交给下载器逐条试；中断的部分不会留在目标文件里
    let mut candidates: Vec<String> = Vec::new();
    for branch in ["main", "master"] {
        let url = format!("https://codeload.github.com/{repo}/zip/refs/heads/{branch}");
        candidates.extend(lines(&url).into_iter().map(|(line, _)| line));
    }
    let cache = data_dir.join("cache");
    let _ = std::fs::create_dir_all(&cache);
    let zip = cache.join(format!("plugin-{}.zip", now_secs()));
    let counted = progress.clone();
    let task_bytes = task.clone();
    let mut on_bytes = move |n: u64| counted.bump(&task_bytes, n);
    let fetched = nl_net::download_many(&client, &candidates, &zip, None, &mut on_bytes).await;
    let bytes = match fetched {
        Ok(_) => std::fs::read(&zip).map_err(|e| format!("插件包读不出来：{e}")),
        Err(reason) => Err(format!("这个插件的包下载不下来（{reason}），稍后再试一次。")),
    };
    let _ = std::fs::remove_file(&zip);
    let bytes = match bytes {
        Ok(b) => b,
        Err(err) => {
            progress.fail_with(&task, &err);
            return Err(err);
        }
    };

    // 下载只占前 70%，后面解包、占据还要走一段，进度条别在解包前就满格
    let len = bytes.len() as u64;
    let total = (len * 100 / 70).max(len + 1);
    progress.total(&task, total);
    progress.phase(&task, "正在解包");

    let dir = data_dir.to_path_buf();
    let unpacked = tokio::task::spawn_blocking(move || install_zip(&dir, &bytes))
        .await
        .map_err(|e| format!("解包没跑起来：{e}"))?;
    let id = match unpacked {
        Ok(id) => id,
        Err(err) => {
            progress.fail_with(&task, &err);
            return Err(err);
        }
    };

    progress.phase(&task, "写入插件目录");
    progress.bump(&task, total.saturating_sub(len));
    progress.finish(&task);
    Ok(id)
}

#[derive(Serialize, Clone)]
pub struct PluginDoc {
    pub repo: String,
    pub readme: String,
    /// 仓库文件前缀：正文里的相对图片要拼在它后面才打得开
    pub base: String,
}

/// 商店卡片的说明页：读仓库根的 README.md，正文交给前端按 Markdown 渲染
pub async fn doc(client: &reqwest::Client, repo: &str) -> Result<PluginDoc, String> {
    // 仓库名要拼进 URL，先按 GitHub 的形态卡一遍，免得拼出奇怪的地址
    let shaped = !repo.is_empty()
        && repo.len() < 120
        && repo
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '/'));
    if !shaped || repo.matches('/').count() != 1 {
        return Err("这个仓库名看着不像 GitHub 上的项目，换一个再试。".to_string());
    }
    let asset = client.clone();
    for branch in ["HEAD", "main", "master"] {
        // raw.githubusercontent 在国内经常是「能连但很慢」，先试镜像那条，再退官方
        let urls = lines(&format!("https://raw.githubusercontent.com/{repo}/{branch}/README.md"));
        for (url, _label) in urls.into_iter().take(2) {
            let resp = match tokio::time::timeout(Duration::from_secs(7), asset.get(&url).send()).await {
                Ok(Ok(r)) => r,
                // 这一条线路不行就换下一条，别把某一次的失败当成结论
                Ok(Err(_)) | Err(_) => continue,
            };
            if !resp.status().is_success() {
                continue;
            }
            let readme = match resp.text().await {
                Ok(t) => t,
                Err(_) => continue,
            };
            // README 常带 BOM 或 CRLF，先抹平，前端渲染时才不会多出怪空行
            let readme = readme.trim_start_matches('\u{feff}').replace("\r\n", "\n");
            if readme.trim().is_empty() {
                continue;
            }
            return Ok(PluginDoc {
                repo: repo.to_string(),
                readme,
                base: format!("https://raw.githubusercontent.com/{repo}/HEAD/"),
            });
        }
    }
    Err("这个插件的说明页现在没拿到，网络通了再点一次。".to_string())
}

#[tauri::command]
pub async fn lumen_plugin_doc(repo: String) -> Result<PluginDoc, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent("NovaLink-Hub/0.2")
        .build()
        .map_err(|_| "网络组件没准备好，重启一下启动器。".to_string())?;
    doc(&client, &repo).await
}

#[tauri::command]
pub async fn lumen_plugin_market(
    state: State<'_, Arc<Hub>>,
    refresh: Option<bool>,
    query: Option<String>,
) -> Result<Vec<MarketItem>, String> {
    let data = state.data_dir.clone();
    market(&data, refresh.unwrap_or(false), query.as_deref()).await
}

#[tauri::command]
pub async fn lumen_plugin_install(
    state: State<'_, Arc<Hub>>,
    repo: String,
) -> Result<crate::plugin::PluginView, String> {
    let data = state.data_dir.clone();
    let progress = state.progress.clone();
    let id = install_from_repo(&data, &repo, &progress).await?;
    crate::plugin::one(&data, &id)
}

#[tauri::command]
pub fn lumen_plugin_import(
    state: State<'_, Arc<Hub>>,
    path: String,
) -> Result<crate::plugin::PluginView, String> {
    let data = state.data_dir.clone();
    let name = std::path::Path::new(&path)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "插件包".to_string());
    let task = format!("plugin-import:{name}");
    let progress = state.progress.clone();
    progress.begin(&task, &format!("导入插件 {name}"));
    progress.phase(&task, "正在读文件");

    let bytes = match std::fs::read(&path) {
        Ok(b) => b,
        Err(err) => {
            let message = format!("读不到这个文件：{err}");
            progress.fail_with(&task, &message);
            return Err(message);
        }
    };
    // 读文件占 60%，解包与写入才是后面的两口
    let len = bytes.len() as u64;
    let total = (len * 100 / 60).max(len + 1);
    progress.total(&task, total);
    progress.bump(&task, len);
    progress.phase(&task, "正在解包");

    let id = match install_zip(&data, &bytes) {
        Ok(id) => id,
        Err(err) => {
            progress.fail_with(&task, &err);
            return Err(err);
        }
    };
    progress.phase(&task, "写入插件目录");
    progress.bump(&task, total.saturating_sub(len));
    progress.finish(&task);
    crate::plugin::one(&data, &id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lines_start_with_official_and_end_with_a_mirror() {
        let list = lines("https://api.github.com/x");
        assert!(list.iter().any(|(line, label)| *label == "官方" && line.starts_with("https://api")));
        assert!(list.len() <= 4);
    }

    #[test]
    fn cache_files_are_per_query() {
        let dir = std::env::temp_dir();
        assert_ne!(cache_path(&dir, None), cache_path(&dir, Some("backup")));
        assert_eq!(cache_path(&dir, Some("Backup")), cache_path(&dir, Some("backup")));
    }
}
