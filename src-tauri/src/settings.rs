//! 本机设置：游戏目录、用哪份 Java、启动用名字、界面外观。

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub game_dir: String,
    /// 认得的 .minecraft 文件夹（绝对路径）。当前那个一定在里头，
    /// 由 gamedirs::reconcile 在每次读完设置后补上。
    pub game_dirs: Vec<String>,
    /// 新建 / 下载的版本默认是否隔离
    pub isolated_default: bool,
    /// 显式设成「隔离」的版本 id
    pub isolated_versions: Vec<String>,
    /// 显式设成「共用」的版本 id
    pub shared_versions: Vec<String>,
    pub java_path: Option<String>,
    /// auto = 每次启动按需要自己挑一份；path = 只用 java_path 这份
    pub java_mode: String,
    pub username: String,
    /// 上次在主页选中的版本，下次打开还认它
    pub last_version: Option<String>,
    /// 正版登录用的应用 ID（设备码登录需要）
    pub ms_client_id: String,
    /// 界面外观（主题 / 强调色 / 背景）
    pub appearance: Appearance,
    /// 背景音乐播放列表
    pub music: Vec<Track>,
    /// 更新通道：stable（正式版） | preview（测试版）
    pub update_channel: String,
    /// 启动器打开时去问一次有没有新版
    pub auto_check_update: bool,
    /// 上一次启动时看到的版本号；和本机版本不一致说明刚更新过（或第一次打开）
    pub last_seen_version: String,
    /// 下载前要不要先问一句「放哪儿」。默认不问，直接落到对应的资源文件夹，
    /// 想自己挑位置的人在设置里打开它。
    pub ask_download_dir: bool,
    /// 启动时自动播背景音乐（有音乐才播）
    pub music_autoplay: bool,
    /// 内存让启动器按版本和机器自己定
    pub memory_auto: bool,
    /// 自定义内存上限（MB），memory_auto 为 false 时生效
    pub memory_mb: u32,
    /// 下载线程数：0 = 自动（按文件大小切片），1–512 = 强制上限
    pub download_threads: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            game_dir: default_game_dir().to_string_lossy().to_string(),
            game_dirs: vec![default_game_dir().to_string_lossy().to_string()],
            isolated_default: true,
            isolated_versions: Vec::new(),
            shared_versions: Vec::new(),
            java_path: None,
            java_mode: "auto".to_string(),
            username: default_username(),
            last_version: None,
            ms_client_id: String::new(),
            appearance: Appearance::default(),
            music: Vec::new(),
            update_channel: "stable".to_string(),
            auto_check_update: true,
            last_seen_version: String::new(),
            ask_download_dir: false,
            music_autoplay: true,
            memory_auto: true,
            memory_mb: 4096,
            download_threads: 0,
        }
    }
}

/// 界面外观：主题、强调色、背景。
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Appearance {
    /// "light" | "dark"
    pub theme: String,
    /// 强调色，`#RRGGBB`；空串表示用默认的薄荷绿
    pub accent: String,
    /// "none" | "image" | "video"
    pub bg_kind: String,
    /// 背景文件的绝对路径（bg_kind 为 none 时为空）
    pub bg_path: String,
    /// 背景压暗程度 0–100，用来保证界面文字始终看得清
    pub bg_dim: u8,
}

impl Default for Appearance {
    fn default() -> Self {
        Self {
            theme: "light".to_string(),
            accent: String::new(),
            bg_kind: "none".to_string(),
            bg_path: String::new(),
            bg_dim: 38,
        }
    }
}

/// 播放列表里的一首歌（路径指向数据目录 media 下复制好的副本）。
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub path: String,
    pub name: String,
    #[serde(default)]
    pub duration_ms: Option<u64>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Env {
    pub game_dir: String,
    pub game_dirs: Vec<crate::gamedirs::GameDirInfo>,
    pub isolated_default: bool,
    pub isolated_versions: Vec<String>,
    pub shared_versions: Vec<String>,
    pub java_mode: String,
    pub java_path: Option<String>,
    pub java_version: Option<String>,
    pub username: String,
    pub javas: Vec<crate::java::JavaInfo>,
    pub last_version: Option<String>,
    pub ms_client_id: String,
    pub account: Option<crate::account::Account>,
    pub appearance: Appearance,
    pub music: Vec<Track>,
    /// 本机版本号：界面显示、更新比较都用它，避免前端自己再写一份
    pub version: String,
    pub update_channel: String,
    pub auto_check_update: bool,
    pub last_seen_version: String,
    pub ask_download_dir: bool,
    pub music_autoplay: bool,
    pub memory_auto: bool,
    pub memory_mb: u32,
    pub download_threads: u32,
}

/// 启动器自己所在的目录。便携版把游戏目录和用户配置都放在它旁边，
/// 换台电脑把整个文件夹拷走就能继续用。
pub fn launcher_dir() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."))
}

pub fn default_game_dir() -> PathBuf {
    launcher_dir().join(".minecraft")
}

/// 数据目录：启动器目录下的 `userdata`。
/// 从旧版（配置放在 %APPDATA%）升级上来的人，第一次打开时把老目录整个搬过来；
/// 搬不动（比如没有写权限）就继续用老目录，宁可不成便携版，也不能让存档和账号消失。
pub fn prepare_data_dir(legacy: Option<&Path>) -> PathBuf {
    let portable = launcher_dir().join("userdata");
    if std::fs::create_dir_all(&portable).is_err() || !writable(&portable) {
        return legacy.map(|p| p.to_path_buf()).unwrap_or_else(|| PathBuf::from("."));
    }
    if !file(&portable).exists() {
        if let Some(old) = legacy {
            if old != portable && file(old).exists() {
                migrate(old, &portable);
                if !file(&portable).exists() {
                    return old.to_path_buf();
                }
            }
        }
    }
    portable
}

fn writable(dir: &Path) -> bool {
    let probe = dir.join(".write-probe");
    match std::fs::write(&probe, b"ok") {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

/// 一次性搬迁：robocopy 带 /MOVE，搬完老目录就空了；失败时保留老目录。
#[cfg(windows)]
fn migrate(old: &Path, new: &Path) {
    use std::os::windows::process::CommandExt;
    let _ = std::process::Command::new("robocopy")
        .arg(old)
        .arg(new)
        .args([
            "/E", "/MOVE", "/NFL", "/NDL", "/NJH", "/NJS", "/R:0", "/W:0", "/MT:16",
        ])
        .creation_flags(0x0800_0000)
        .status();
}

#[cfg(not(windows))]
fn migrate(_old: &Path, _new: &Path) {}

/// 这个版本要不要隔离：显式列表优先，其次看默认值。
pub fn version_isolated(settings: &Settings, id: &str) -> bool {
    if settings.isolated_versions.iter().any(|v| v == id) {
        return true;
    }
    if settings.shared_versions.iter().any(|v| v == id) {
        return false;
    }
    settings.isolated_default
}

fn default_username() -> String {
    std::env::var("USERNAME")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "Player".to_string())
}

pub fn file(dir: &Path) -> PathBuf {
    dir.join("settings.json")
}

pub fn load(dir: &Path) -> Settings {
    let path = file(dir);
    let existed = path.exists();
    let mut value = match std::fs::read_to_string(&path) {
        Ok(text) => serde_json::from_str(&text).unwrap_or_default(),
        Err(_) => Settings::default(),
    };
    // 老版本的 settings.json 没有目录列表这些字段，serde 的 default 已经补好；
    // 这里再把「当前用的那个一定在列表里」落实下来。
    crate::gamedirs::reconcile(&mut value);
    // 装过旧版的人升级上来时没有「上次看过哪个版本」这一项：拿当前版本填上，
    // 免得被当成第一次打开、看到一张「第一次见面」的说明。
    if existed && value.last_seen_version.is_empty() {
        value.last_seen_version = crate::update::VERSION.to_string();
    }
    // 数据目录从 %APPDATA% 搬到启动器旁边之后，早先存的音乐还是老绝对路径：
    // 文件就在新目录的 media 下，只是路径没跟着搬，听起来像「点了没声音」。
    for track in value.music.iter_mut() {
        if std::path::Path::new(&track.path).exists() {
            continue;
        }
        let Some(name) = std::path::Path::new(&track.path)
            .file_name()
            .and_then(|n| n.to_str())
            .map(str::to_string)
        else {
            continue;
        };
        let media = crate::files::media_dir(dir);
        let direct = media.join(&name);
        if direct.exists() {
            track.path = direct.to_string_lossy().to_string();
            track.name = name.clone();
            continue;
        }
        // 旧文件名的中文有可能被写坏过（不同代码页），退一步按「ASCII 前缀」找同名文件：
        // 例如 "Baby - Justin Bieber、Ludacris.flac" 只剩 "Baby - Justin Bieber" 是可信的。
        let ascii_len = name.char_indices().find(|(_, c)| !c.is_ascii()).map(|(i, _)| i).unwrap_or(name.len());
        let stem = name[..ascii_len].to_ascii_lowercase();
        if stem.len() < 6 {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(&media) else { continue };
        if let Some(found) = entries.flatten().map(|e| e.path()).find(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.to_ascii_lowercase().starts_with(&stem))
                .unwrap_or(false)
        }) {
            track.name = found.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| name.to_string());
            track.path = found.to_string_lossy().to_string();
        }
    }
    value
}

pub fn save(dir: &Path, value: &Settings) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("建不出数据目录：{e}"))?;
    let text = serde_json::to_string_pretty(value).map_err(|e| format!("设置没法保存：{e}"))?;
    let tmp = dir.join("settings.json.tmp");
    std::fs::write(&tmp, text).map_err(|e| format!("设置没法保存：{e}"))?;
    std::fs::rename(&tmp, file(dir)).map_err(|e| format!("设置没法保存：{e}"))
}

/// 背景与实际文件对不上时（用户删掉了那个文件）就退回纯色背景。
pub fn tidy_appearance(mut value: Appearance) -> Appearance {
    if value.theme != "dark" && value.theme != "light" {
        value.theme = "light".to_string();
    }
    if !value.accent.is_empty() && !is_hex_color(&value.accent) {
        value.accent.clear();
    }
    if value.bg_kind != "image" && value.bg_kind != "video" {
        value.bg_kind = "none".to_string();
        value.bg_path.clear();
    } else if value.bg_path.trim().is_empty() || !std::path::Path::new(&value.bg_path).is_file() {
        value.bg_kind = "none".to_string();
        value.bg_path.clear();
    }
    if value.bg_dim > 90 {
        value.bg_dim = 90;
    }
    value
}

fn is_hex_color(text: &str) -> bool {
    let bytes = text.as_bytes();
    if bytes.len() != 7 || bytes[0] != b'#' {
        return false;
    }
    bytes[1..].iter().all(|b| b.is_ascii_hexdigit())
}

#[cfg(test)]
mod portable_tests {
    use super::*;

    /// 便携安装的默认游戏目录就在启动器旁边，文件不会被带进用户漫游目录
    #[test]
    fn default_dir_sits_next_to_the_launcher() {
        assert_eq!(default_game_dir(), launcher_dir().join(".minecraft"));
        assert!(default_game_dir().ends_with(".minecraft"));
    }
}
