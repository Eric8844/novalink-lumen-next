//! 启动器自己的更新：查 GitHub Releases、下载安装包、静默装好再退出。
//!
//! 沿用旧版 NovaLink Lumen 的约定：通道靠 tag 区分（正式版纯数字，测试版带
//! `-preview` / `-beta` / `-rc`），安装包只认名字里带 `setup` 的 exe。
//! 区别在于这台机器上 GitHub 直连常被掐断，所以每条请求都走「官方 + 备用线路」。

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use tauri::Emitter;

use crate::Hub;

/// 发布仓库：只放安装包与发行说明，源码在另一个仓。
/// 换成别的仓只要改这一行；沿用的仍是旧版 NovaLink Lumen 那套「tag 分通道、
/// 资产名认安装包」的规则，所以发版流程不用重学。
const REPO: &str = "Eric8844/novalink-lumen-next";
/// 旧版启动器的发布仓：本仓还没发过版时也去那边看一眼，方便过渡期共用通道
const FALLBACK_REPO: &str = "Eric8844/novalink-lumen-releases";
/// 缓存多久算新鲜：手动检查忽略它
const CACHE_SECS: u64 = 600;
/// 发行说明留这么长就够看了，多出来的部分没必要塞进界面
const NOTES_LIMIT: usize = 8000;

/// 当前程序自己的版本号（Cargo 里的 version，界面与更新比较都用它）
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    /// 本机版本
    pub current: String,
    /// stable | preview
    pub channel: String,
    /// 通道里确实有比本机新的版本
    pub available: bool,
    /// 最新版本的显示名（tag 去掉开头的 v）
    pub latest: String,
    /// 发行说明（Markdown，界面按 Markdown 渲染）
    pub notes: String,
    pub download_url: String,
    pub size: u64,
    pub asset_name: String,
    pub published_at: String,
    /// 这份信息是从哪个仓库查来的
    pub repo: String,
    pub checked_at: u64,
    /// 没查成功时的原因（查成功为 None）
    pub error: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Cache {
    at: u64,
    info: UpdateInfo,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(format!("NovaLinkLumenNext/{VERSION}"))
        .timeout(Duration::from_secs(20))
        .build()
        .unwrap_or_default()
}

fn cache_file(data: &Path) -> PathBuf {
    data.join("update-cache.json")
}

fn read_cache(data: &Path, channel: &str) -> Option<UpdateInfo> {
    let raw = std::fs::read_to_string(cache_file(data)).ok()?;
    let cache: Cache = serde_json::from_str(&raw).ok()?;
    if cache.info.channel != channel || cache.info.error.is_some() {
        return None;
    }
    if now_ms().saturating_sub(cache.at) > CACHE_SECS * 1000 {
        return None;
    }
    Some(cache.info)
}

fn write_cache(data: &Path, info: &UpdateInfo) {
    // 查失败的不写缓存：下一次打开还能再试，而不是十分钟里一直说「查不到」
    if info.error.is_some() {
        return;
    }
    if std::fs::create_dir_all(data).is_err() {
        return;
    }
    let cache = Cache { at: now_ms(), info: info.clone() };
    if let Ok(text) = serde_json::to_string_pretty(&cache) {
        let _ = std::fs::write(cache_file(data), text);
    }
}

/// 查一次更新。网络/解析出问题不让界面崩，而是把原因放进 `error` 里照常返回。
pub async fn check(data_dir: &Path, channel: &str, force: bool) -> UpdateInfo {
    if !force {
        if let Some(hit) = read_cache(data_dir, channel) {
            return hit;
        }
    }
    let preview = channel == "preview";
    let client = client();
    let mut answered = false;

    for repo in [REPO, FALLBACK_REPO] {
        let url = format!("https://api.github.com/repos/{repo}/releases?per_page=15");
        let lines = crate::plugin_market::lines(&url);
        let raw = match crate::plugin_market::fetch_bytes(&client, &lines).await {
            Ok((raw, _)) => raw,
            Err(reason) => {
                // 仓库还没建、被限流、线路都不通，都会落到这里；原因写进日志，界面上只说人话
                debug_log(format!("{repo} 没取到：{reason}"));
                continue;
            }
        };
        let value: serde_json::Value = match serde_json::from_slice(&raw) {
            Ok(value) => value,
            Err(_) => {
                debug_log(format!("{repo} 返回的内容不是发布列表"));
                continue;
            }
        };
        answered = true;
        if let Some(release) = pick_release(&value, preview) {
            // 过渡期只在旧仓取 0.x 的版本：那是 NovaLink Lumen Next 这一代，
            // 旧版启动器自己的 1.x 不能被当成「这里有新版」。
            let tag = release.get("tag_name").and_then(|t| t.as_str()).unwrap_or("");
            if repo == FALLBACK_REPO && !numeric_version(tag).map(|v| v.starts_with("0.")).unwrap_or(false) {
                debug_log(format!("旧仓最新是 {tag}，不是这一代，跳过"));
                continue;
            }
            let info = build_info(&release, channel, repo);
            write_cache(data_dir, &info);
            return info;
        }
    }

    if answered {
        // 仓库在、只是这个通道还没发布过：这不是错误
        let info = empty_info(channel, REPO, None, "这个通道还没有发布过版本，等发了这里会说。");
        write_cache(data_dir, &info);
        return info;
    }

    let error = "更新服务器这会儿没回答，过一会儿再试一次。".to_string();
    empty_info(channel, REPO, Some(error), "")
}

fn debug_log(message: String) {
    if std::env::var("NL_NET_DEBUG").is_ok() {
        eprintln!("[update] {message}");
    }
}

fn empty_info(channel: &str, repo: &str, error: Option<String>, hint: &str) -> UpdateInfo {
    UpdateInfo {
        current: VERSION.to_string(),
        channel: channel.to_string(),
        available: false,
        latest: if hint.is_empty() { String::new() } else { VERSION.to_string() },
        notes: hint.to_string(),
        download_url: String::new(),
        size: 0,
        asset_name: String::new(),
        published_at: String::new(),
        repo: repo.to_string(),
        checked_at: now_ms(),
        error,
    }
}

/// 通道内最新的一条：正式版只认不带预览后缀的 tag，测试版只认带后缀的
fn pick_release(value: &serde_json::Value, preview: bool) -> Option<serde_json::Value> {
    let list = value.as_array()?;
    list.iter()
        .filter(|release| {
            let tag = release.get("tag_name").and_then(|t| t.as_str()).unwrap_or("");
            let marked = release.get("prerelease").and_then(|p| p.as_bool()).unwrap_or(false);
            (marked || is_preview_tag(tag)) == preview
        })
        // 草稿不要，发布顺序按时间从新到旧
        .find(|release| !release.get("draft").and_then(|d| d.as_bool()).unwrap_or(false))
        .cloned()
}

fn build_info(release: &serde_json::Value, channel: &str, repo: &str) -> UpdateInfo {
    let tag = release.get("tag_name").and_then(|t| t.as_str()).unwrap_or("").trim();
    let notes = release.get("body").and_then(|b| b.as_str()).unwrap_or("").to_string();
    let latest_version = numeric_version(tag).unwrap_or_default();
    let display = if tag.is_empty() { latest_version.clone() } else { tag.trim_start_matches(['v', 'V']).to_string() };

    let available = match compare(&latest_version, VERSION) {
        std::cmp::Ordering::Greater => true,
        std::cmp::Ordering::Equal => {
            // 同一个数值版本里，测试版靠序号往后推（preview.1 → preview.2）
            channel == "preview" && preview_ordinal(tag) > preview_ordinal(VERSION)
        }
        std::cmp::Ordering::Less => false,
    };

    let (mut url, mut name, mut size) = (String::new(), String::new(), 0u64);
    if available {
        if let Some(asset) = pick_asset(release) {
            url = asset.0;
            name = asset.1;
            size = asset.2;
        }
    }

    UpdateInfo {
        current: VERSION.to_string(),
        channel: channel.to_string(),
        available,
        latest: if display.is_empty() { VERSION.to_string() } else { display },
        notes: cut(&notes, NOTES_LIMIT),
        download_url: url,
        size,
        asset_name: name,
        published_at: release.get("published_at").and_then(|p| p.as_str()).unwrap_or("").to_string(),
        repo: repo.to_string(),
        checked_at: now_ms(),
        error: None,
    }
}

/// 安装包：只认 exe，优先名字里带 Next 的（同仓库里可能还躺着别的产物）
fn pick_asset(release: &serde_json::Value) -> Option<(String, String, u64)> {
    let list = release.get("assets")?.as_array()?;
    let mut best: Option<(u8, String, String, u64)> = None;
    for asset in list {
        let name = asset.get("name").and_then(|n| n.as_str()).unwrap_or("");
        if !name.to_lowercase().ends_with(".exe") {
            continue;
        }
        let lower = name.to_lowercase();
        let score = if lower.contains("next") {
            2
        } else if lower.contains("setup") {
            1
        } else {
            0
        };
        if score == 0 {
            continue;
        }
        let url = asset
            .get("browser_download_url")
            .and_then(|u| u.as_str())
            .unwrap_or("")
            .to_string();
        if url.is_empty() {
            continue;
        }
        let size = asset.get("size").and_then(|s| s.as_u64()).unwrap_or(0);
        if best.as_ref().map(|b| score > b.0).unwrap_or(true) {
            best = Some((score, url, name.to_string(), size));
        }
    }
    best.map(|(_, url, name, size)| (url, name, size))
}

pub async fn download(
    app: &tauri::AppHandle,
    hub: &Arc<Hub>,
    url: &str,
    name: &str,
    version: &str,
    size: u64,
) -> Result<PathBuf, String> {
    if url.trim().is_empty() {
        return Err("还没有可下载的安装包，等发布方传上来再试。".to_string());
    }
    let dir = hub.data_dir.join("updates");
    std::fs::create_dir_all(&dir).map_err(|_| "建不出下载目录，检查磁盘空间。".to_string())?;
    let file = if name.trim().is_empty() {
        format!("NovaLinkLumenNext-Setup-{version}.exe")
    } else {
        name.to_string()
    };
    let dest = dir.join(sanitize(&file));

    let task = format!("update:{version}");
    hub.progress.begin(&task, &format!("下载 NovaLink Lumen Next {version}"));
    if size > 0 {
        hub.progress.total(&task, size);
    }
    hub.progress.phase(&task, "正在取安装包");

    let client = client();
    let progress = Arc::clone(&hub.progress);
    let counted = task.clone();
    let mut on_bytes = move |bytes: u64| progress.bump(&counted, bytes);
    // 安装包也走多线路 + 分片：GitHub 直连慢的时候，前面的加速线路会顶上
    let candidates: Vec<String> = crate::plugin_market::lines(url).into_iter().map(|(url, _)| url).collect();
    let known = if size > 0 { Some(size) } else { None };
    let result = nl_net::download_many(&client, &candidates, &dest, known, &mut on_bytes).await;

    match result {
        Ok(_) => {
            hub.progress.finish(&task);
            let _ = app.emit("update://done", ());
            Ok(dest)
        }
        Err(reason) => {
            hub.progress.fail(&task);
            Err(format!("安装包没下完（{reason}），检查网络后再试一次。"))
        }
    }
}

/// 静默装好、再把自己开回来：NSIS 的 /S 是无界面安装，装完不会自己再开一份，
/// 所以交给 cmd 等安装程序退出后再拉起新版本，本进程立刻让位。
pub fn install(app: &tauri::AppHandle, path: &Path) -> Result<(), String> {
    if !path.is_file() {
        return Err("安装包不见了，重新下载一次。".to_string());
    }
    let exe = std::env::current_exe()
        .map_err(|e| format!("找不到自己装在哪（{e}），直接双击安装包试试。"))?;
    let script = format!(
        "start \"\" /wait \"{}\" /S & start \"\" \"{}\"",
        path.display(),
        exe.display()
    );
    std::process::Command::new("cmd")
        .arg("/C")
        .arg(script)
        .spawn()
        .map_err(|e| format!("安装程序没能启动（{e}），直接双击安装包试试。"))?;
    let handle = app.clone();
    std::thread::spawn(move || {
        // 给它一点时间把文件句柄拿稳，再让本进程退出
        std::thread::sleep(Duration::from_millis(1200));
        handle.exit(0);
    });
    Ok(())
}

/* ------------------------------------------------------------------ */
/* 版本比较                                                            */
/* ------------------------------------------------------------------ */

/// 只取 x.y.z 主干，`-preview.2` 这类后缀另外算
fn numeric_version(tag: &str) -> Option<String> {
    let text = tag.trim().trim_start_matches(['v', 'V']);
    let mut parts = Vec::new();
    for piece in text.split(['.', '-', '+']) {
        match piece.parse::<u64>() {
            Ok(n) => parts.push(n),
            Err(_) => break,
        }
        if parts.len() == 3 {
            break;
        }
    }
    if parts.is_empty() {
        return None;
    }
    while parts.len() < 3 {
        parts.push(0);
    }
    Some(parts.iter().map(|n| n.to_string()).collect::<Vec<_>>().join("."))
}

fn compare(a: &str, b: &str) -> std::cmp::Ordering {
    let left = numeric_version(a).unwrap_or_default();
    let right = numeric_version(b).unwrap_or_default();
    let pick = |text: &str| -> Vec<u64> {
        text.split('.')
            .map(|piece| piece.parse::<u64>().unwrap_or(0))
            .collect()
    };
    let l = pick(&left);
    let r = pick(&right);
    for i in 0..l.len().max(r.len()) {
        let x = l.get(i).copied().unwrap_or(0);
        let y = r.get(i).copied().unwrap_or(0);
        if x != y {
            return x.cmp(&y);
        }
    }
    std::cmp::Ordering::Equal
}

fn is_preview_tag(tag: &str) -> bool {
    let lower = tag.to_lowercase();
    lower.contains("-preview") || lower.contains("-beta") || lower.contains("-rc")
}

/// `1.5.0-preview.2` → 2；只写 `-preview` 没序号 → 1；不是预览版 → 0
fn preview_ordinal(tag: &str) -> u32 {
    let lower = tag.to_lowercase();
    let Some(at) = ["-preview", "-beta", "-rc"]
        .iter()
        .filter_map(|mark| lower.find(mark).map(|i| (i, mark.len())))
        .min_by_key(|(i, _)| *i)
    else {
        return 0;
    };
    let rest = &lower[at.0 + at.1..];
    let digits: String = rest
        .chars()
        .skip_while(|c| *c == '.' || *c == '-' || *c == '_')
        .take_while(|c| c.is_ascii_digit())
        .collect();
    digits.parse::<u32>().unwrap_or(1)
}

/// 下载文件名里不许出现路径分隔符这类东西
fn sanitize(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if "\\/:*?\"<>|".contains(c) { '_' } else { c })
        .collect();
    if cleaned.trim().is_empty() {
        "update.exe".to_string()
    } else {
        cleaned
    }
}

/// 按字符边界截断，别把多字节文字切坏
fn cut(text: &str, limit: usize) -> String {
    if text.chars().count() <= limit {
        return text.to_string();
    }
    text.chars().take(limit).collect::<String>() + "\n\n…（发行说明太长，剩下部分没显示）"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_compare_walks_each_segment() {
        assert_eq!(compare("0.1.0", "0.1.0"), std::cmp::Ordering::Equal);
        assert_eq!(compare("0.2.0", "0.1.9"), std::cmp::Ordering::Greater);
        assert_eq!(compare("v0.1.1", "0.1.0"), std::cmp::Ordering::Greater);
        assert_eq!(compare("0.1", "0.1.0"), std::cmp::Ordering::Equal);
    }

    #[test]
    fn preview_ordinal_reads_the_number_after_the_mark() {
        assert_eq!(preview_ordinal("1.5.0-preview.2"), 2);
        assert_eq!(preview_ordinal("1.5.0-preview"), 1);
        assert_eq!(preview_ordinal("1.5.0"), 0);
        assert_eq!(preview_ordinal("v1.5.0-rc.3"), 3);
    }

    #[test]
    fn channels_do_not_mix() {
        let releases = serde_json::json!([
            { "tag_name": "v0.2.0-preview.3", "prerelease": true, "body": "试一下" },
            { "tag_name": "v0.1.2", "prerelease": false, "body": "修了点东西" }
        ]);
        let stable = pick_release(&releases, false).expect("正式版");
        assert_eq!(stable["tag_name"], "v0.1.2");
        let preview = pick_release(&releases, true).expect("测试版");
        assert_eq!(preview["tag_name"], "v0.2.0-preview.3");
    }

    #[test]
    fn assets_prefer_the_next_installer() {
        let release = serde_json::json!({
            "assets": [
                { "name": "NovaLinkLumen-Setup-1.4.1.exe", "browser_download_url": "https://x/a.exe", "size": 10 },
                { "name": "NovaLink Lumen Next_0.2.0_x64-setup.exe", "browser_download_url": "https://x/b.exe", "size": 20 },
                { "name": "notes.md", "browser_download_url": "https://x/c.md", "size": 1 }
            ]
        });
        let picked = pick_asset(&release).expect("安装包");
        assert_eq!(picked.1, "NovaLink Lumen Next_0.2.0_x64-setup.exe");
        assert_eq!(picked.2, 20);
    }

    #[test]
    fn a_missing_asset_still_reports_available() {
        let release = serde_json::json!({ "tag_name": "v9.9.9", "body": "" });
        let info = build_info(&release, "stable", REPO);
        assert!(info.available);
        assert!(info.download_url.is_empty());
        assert_eq!(info.latest, "9.9.9");
    }

    #[test]
    fn unsafe_names_do_not_escape_the_folder() {
        assert_eq!(sanitize("../../evil.exe"), ".._.._evil.exe");
        assert_eq!(sanitize(""), "update.exe");
    }
}
