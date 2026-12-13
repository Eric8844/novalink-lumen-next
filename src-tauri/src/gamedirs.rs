//! 多份 .minecraft 文件夹与版本隔离。
//!
//! 一个启动器可以认得好几个 .minecraft：官方的、整合包自带的、放在移动硬盘上的。
//! 同时每个版本又可以选择「隔离」——把 mods / 存档 / 资源都关在自己的版本目录里，
//! 互不打架。这里只负责「路径怎么算」「这个文件夹长什么样」，
//! 具体改设置、发事件是 lib.rs 的事。

use std::path::{Path, PathBuf};

use crate::settings::{default_game_dir, Settings};

/// 面板上列出的一个 .minecraft 文件夹。
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameDirInfo {
    pub path: String,
    /// 目录名；`.minecraft` 本身用它的父目录名 + ` · .minecraft` 区分
    pub name: String,
    /// versions/ 下的目录数
    pub version_count: usize,
    /// 这个文件夹是不是「版本隔离」的
    pub isolated: bool,
    pub current: bool,
}

/// 隔离布局会在版本目录里留下这些东西；看到任意一个就说明是分开存的。
const ISOLATION_MARKS: [&str; 4] = ["mods", "resourcepacks", "shaderpacks", "saves"];

/// 比较路径用的键：Windows 上大小写不敏感，分隔符也统一成反斜杠。
fn key(path: &Path) -> String {
    let mut text = path.to_string_lossy().replace('/', "\\").to_lowercase();
    while text.len() > 3 && text.ends_with('\\') {
        text.pop();
    }
    text
}

/// 两个路径是不是同一个位置。
pub fn same_path(a: &Path, b: &Path) -> bool {
    key(a) == key(b)
}

/// 路径末段；拿不到时退回整条路径，避免界面上出现空名字。
fn tail(path: &Path) -> String {
    path.file_name()
        .map(|s| s.to_string_lossy().to_string())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| path.to_string_lossy().to_string())
}

/// 给用户看的名字。好几份目录都叫 `.minecraft`，光看末段分不清是谁，
/// 所以官方的这种取父目录名；别的目录名（`我的整合包` 之类）本来就够区分。
fn display_name(path: &Path) -> String {
    let last = tail(path);
    if last.eq_ignore_ascii_case(".minecraft") {
        let parent = path
            .parent()
            .and_then(|p| p.file_name())
            .map(|s| s.to_string_lossy().to_string())
            .filter(|s| !s.trim().is_empty());
        return match parent {
            Some(parent) => format!("{parent} · .minecraft"),
            None => path.to_string_lossy().to_string(),
        };
    }
    last
}

/// 数 `<path>/versions/` 下「带同名 .json 的目录」有几份。
/// 读不出来就当 0：这只是个显示用的数字，不值得为它报错。
pub fn version_count(path: &Path) -> usize {
    let Ok(entries) = std::fs::read_dir(path.join("versions")) else {
        return 0;
    };
    entries
        .flatten()
        .filter(|entry| {
            if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                return false;
            }
            let id = entry.file_name().to_string_lossy().to_string();
            entry.path().join(format!("{id}.json")).is_file()
        })
        .count()
}

/// 识别这个文件夹是不是隔离布局：任意一个版本目录里已经有内容目录，
/// 或者启动器在导入时留下过标记文件。
pub fn detect_isolated(path: &Path) -> bool {
    if path.join(".lumen-isolated").is_file() {
        return true;
    }
    let Ok(entries) = std::fs::read_dir(path.join("versions")) else {
        return false;
    };
    for entry in entries.flatten() {
        if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let version = entry.path();
        if ISOLATION_MARKS.iter().any(|mark| version.join(mark).is_dir()) {
            return true;
        }
    }
    false
}

pub fn info(path: &Path, current: &Path) -> GameDirInfo {
    GameDirInfo {
        path: path.to_string_lossy().to_string(),
        name: display_name(path),
        version_count: version_count(path),
        isolated: detect_isolated(path),
        current: same_path(path, current),
    }
}

/// 把绝对路径记进已知列表（去重）。不检查目录是否存在：
/// 用户的移动硬盘可能暂时没插，列表里留着它，插回来还能用。
pub fn ensure_registered(settings: &mut Settings, path: &Path) {
    if settings.game_dirs.iter().any(|p| same_path(Path::new(p), path)) {
        return;
    }
    settings.game_dirs.push(path.to_string_lossy().to_string());
}

/// 老设置里没有新字段、或者列表被清空时，把当前目录补回去。
/// 「当前这个一定在列表里」是界面切换能成立的前提，所以每次读完设置都要过一遍。
pub fn reconcile(settings: &mut Settings) {
    settings.game_dirs.retain(|p| !p.trim().is_empty());
    if settings.game_dirs.is_empty() {
        settings
            .game_dirs
            .push(default_game_dir().to_string_lossy().to_string());
    }
    if settings.game_dir.trim().is_empty() {
        settings.game_dir = settings.game_dirs[0].clone();
    }
    let current = PathBuf::from(settings.game_dir.trim().to_string());
    ensure_registered(settings, &current);
}

/// 当前在用的 .minecraft 根目录。设置里空着就退回默认位置，
/// 免得后面所有路径都变成相对于进程工作目录。
pub fn game_root(settings: &Settings) -> PathBuf {
    let text = settings.game_dir.trim();
    if text.is_empty() {
        default_game_dir()
    } else {
        PathBuf::from(text)
    }
}

/// 版本目录：`<root>/versions/<id>`；id 为空时就是 versions 目录本身。
pub fn version_dir(root: &Path, id: &str) -> PathBuf {
    crate::versions::version_dir(root, id)
}

/// 这个版本真正使用的「内容目录」：隔离就是版本目录，共用就是根目录。
/// 隔离时顺手把版本目录建出来，免得后面每个调用方都要重复这一步。
pub fn contents_root(root: &Path, id: Option<&str>, isolated: bool) -> PathBuf {
    if !isolated {
        return root.to_path_buf();
    }
    let Some(id) = id.map(str::trim).filter(|v| !v.is_empty()) else {
        return root.to_path_buf();
    };
    let dir = version_dir(root, id);
    // 版本目录凭空造出来会让它在版本列表里变成一份「残缺的版本」，
    // 所以只在 versions 目录确实存在时才补建。
    if dir.is_dir() || root.join("versions").is_dir() {
        let _ = std::fs::create_dir_all(&dir);
        return dir;
    }
    root.to_path_buf()
}

/// 资源站的分类名 → 它在磁盘上对应的目录名。
pub fn content_folder(kind: &str) -> Result<&'static str, String> {
    match kind {
        "mod" => Ok("mods"),
        "resourcepack" => Ok("resourcepacks"),
        "shader" => Ok("shaderpacks"),
        _ => Err(format!("分不清「{kind}」是哪一类内容，刷新一下再试。")),
    }
}
