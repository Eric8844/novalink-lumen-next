//! 版本内容管理：模组、材质包、光影、数据包、存档。
//!
//! 这里只做“文件这一层”的事：列出目录内容、把用户挑的东西搬进来、删掉点名要删的东西。
//! 不碰版本、不碰启动，界面上看到的那几栏就是这个模块直接吐出去的数据。

use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::UNIX_EPOCH;

use base64::Engine as _;
use serde::Serialize;

use crate::gamedirs::contents_root;

/// 一个内容条目最多扫这么多条目录项。
/// 存档动辄几万个小文件，全量统计会让界面等上好几秒；到量就停，给个够用的近似值。
const SCAN_LIMIT: usize = 2000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentItem {
    /// 文件名或目录名，删除时原样回传即可
    pub name: String,
    /// 字节数；目录取其中内容的总和
    pub size: u64,
    /// 毫秒时间戳
    pub modified: i64,
    pub dir: bool,
    /// 包里自带的图标，data URL（image/png）；没有就是 None
    pub icon: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Contents {
    pub mods: Vec<ContentItem>,
    pub resourcepacks: Vec<ContentItem>,
    pub shaderpacks: Vec<ContentItem>,
    pub datapacks: Vec<ContentItem>,
    pub saves: Vec<ContentItem>,
    /// 游戏目录绝对路径，界面要显示
    pub root: String,
}

/// 五个分类各自的目录名，同时也是 `kind` 的合法取值。
const KINDS: [&str; 5] = ["mods", "resourcepacks", "shaderpacks", "datapacks", "saves"];

fn folder(game: &Path, kind: &str) -> Option<PathBuf> {
    if KINDS.contains(&kind) {
        Some(game.join(kind))
    } else {
        None
    }
}

/// 出错时给用户看的分类名，别把 kind 这种内部叫法直接甩出去。
fn label(kind: &str) -> &'static str {
    match kind {
        "mods" => "模组",
        "resourcepacks" => "材质包",
        "shaderpacks" => "光影",
        "datapacks" => "数据包",
        "saves" => "存档",
        _ => "内容",
    }
}

fn unknown_kind(kind: &str) -> String {
    format!("分不清「{kind}」是哪一类内容，刷新一下再试。")
}

fn ms(time: std::io::Result<std::time::SystemTime>) -> i64 {
    time.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// 文件取自身大小，目录把里面的文件加起来。
/// 只看普通文件与普通目录：软链接不跟进去，免得绕成一圈或算到别人的文件上。
fn size_of(meta: &std::fs::Metadata, path: &Path) -> u64 {
    if meta.is_file() {
        return meta.len();
    }
    if !meta.is_dir() {
        return 0;
    }
    let mut total = 0u64;
    let mut budget = SCAN_LIMIT;
    let mut stack = vec![path.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if budget == 0 {
                return total;
            }
            budget -= 1;
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() {
                stack.push(entry.path());
            } else if kind.is_file() {
                total += entry.metadata().map(|m| m.len()).unwrap_or(0);
            }
        }
    }
    total
}

/* ---------------- 条目图标 ---------------- */

/// 图标是拿来在列表里显示的小图，超过这个体积基本可以断定拿错了文件；
/// 而且 base64 之后还要再大三分之一，塞进列表会让界面每次刷新都白等。
const ICON_LIMIT: u64 = 256 * 1024;
/// 内容目录上千条很常见，到量就整体清空：图标只是锦上添花，不值得为它维护复杂的 LRU。
const ICON_CACHE_LIMIT: usize = 800;
/// 在包里找 `assets/<命名空间>/icon.png` 时最多看这么多条，大模组里也不至于拖慢刷新。
const ASSET_SCAN_LIMIT: usize = 200;
/// 只认 PNG：界面按 `image/png` 解码，把别的格式硬报成 PNG 只会显示成破图。
const PNG_MAGIC: &[u8] = b"\x89PNG";

/// 界面每次刷新都会重列全部内容，而图标必须从压缩包里解压出来；
/// 不缓存的话，一个装满模组的目录每次刷新都要重新解压几百个 jar。
/// key 用绝对路径，value 里的（修改时间, 大小）用来判断还是不是同一份文件。
/// （`HashMap::new` 不是 const，只能让它第一次用到时再建。）
static ICONS: LazyLock<Mutex<HashMap<String, (i64, u64, Option<String>)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn png_url(bytes: &[u8]) -> Option<String> {
    if bytes.is_empty() || bytes.len() as u64 > ICON_LIMIT || !bytes.starts_with(PNG_MAGIC) {
        return None;
    }
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Some(format!("data:image/png;base64,{encoded}"))
}

/// 解压后的内容（目录形态）直接按包内相对路径读文件。
fn png_file(path: &Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    // 先看大小再读，免得为一个错误候选把几十 MB 的文件整个读进内存
    if !meta.is_file() || meta.len() > ICON_LIMIT {
        return None;
    }
    png_url(&std::fs::read(path).ok()?)
}

type Archive = zip::ZipArchive<std::fs::File>;

fn zip_entry(archive: &mut Archive, name: &str) -> Option<Vec<u8>> {
    let mut entry = archive.by_name(name).ok()?;
    if entry.size() > ICON_LIMIT {
        return None;
    }
    let mut bytes = Vec::new();
    // 条目头部声明的长度由压缩包自己写，可能是假的；读取时也封顶，避免被撑爆内存
    (&mut entry)
        .take(ICON_LIMIT + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() as u64 > ICON_LIMIT {
        return None;
    }
    Some(bytes)
}

/// 压缩包里的名字区分大小写，但玩家自己打包时经常随手写，所以按不区分大小写找。
fn entry_named<'a>(names: &'a [String], wanted: &str) -> Option<&'a str> {
    names
        .iter()
        .find(|name| name.eq_ignore_ascii_case(wanted))
        .map(String::as_str)
}

fn zip_png(archive: &mut Archive, names: &[String], wanted: &[&str]) -> Option<String> {
    for want in wanted {
        let Some(name) = entry_named(names, want) else {
            continue;
        };
        // 单个候选坏了（压缩格式不认识、条目被截断）不该连累后面的候选
        if let Some(url) = zip_entry(archive, name).as_deref().and_then(png_url) {
            return Some(url);
        }
    }
    None
}

/// `fabric.mod.json` / `quilt.mod.json` 的 `icon`：要么是字符串路径，
/// 要么是 `{ "1x": "..." }` 这类分尺寸写法，取其中第一个字符串即可。
fn manifest_icon_path(bytes: &[u8]) -> Option<String> {
    let value: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let raw = match value.get("icon")? {
        serde_json::Value::String(path) => path.clone(),
        serde_json::Value::Object(sizes) => sizes.values().find_map(|v| v.as_str())?.to_string(),
        _ => return None,
    };
    // 清单来自第三方内容，只接受包内相对路径，别让它把读取引到包外面去
    let path = raw.trim().replace('\\', "/");
    let path = path.trim_start_matches("./").trim_start_matches('/');
    if path.is_empty() || path.contains("..") || path.contains(':') {
        return None;
    }
    Some(path.to_string())
}

fn mod_icon_dir(dir: &Path) -> Option<String> {
    for manifest in ["fabric.mod.json", "quilt.mod.json"] {
        let Ok(bytes) = std::fs::read(dir.join(manifest)) else {
            continue;
        };
        let Some(relative) = manifest_icon_path(&bytes) else {
            continue;
        };
        if let Some(url) = png_file(&dir.join(&relative)) {
            return Some(url);
        }
    }
    for name in ["icon.png", "logo.png", "pack.png"] {
        if let Some(url) = png_file(&dir.join(name)) {
            return Some(url);
        }
    }
    // 模组常把图标放在自己命名空间目录下；只翻一层，避免为了图标去遍历整个包
    let Ok(entries) = std::fs::read_dir(dir.join("assets")) else {
        return None;
    };
    for entry in entries.flatten().take(ASSET_SCAN_LIMIT) {
        let namespace = entry.path();
        for name in ["icon.png", "logo.png"] {
            if let Some(url) = png_file(&namespace.join(name)) {
                return Some(url);
            }
        }
    }
    None
}

fn mod_icon_zip(path: &Path) -> Option<String> {
    let file = std::fs::File::open(path).ok()?;
    let mut archive = zip::ZipArchive::new(file).ok()?;
    // 先把名字收成自己的字符串，后面才能在读条目的同时按名字找下一个
    let names: Vec<String> = archive.file_names().map(str::to_string).collect();
    for manifest in ["fabric.mod.json", "quilt.mod.json"] {
        let Some(name) = entry_named(&names, manifest) else {
            continue;
        };
        let Some(bytes) = zip_entry(&mut archive, name) else {
            continue;
        };
        let Some(relative) = manifest_icon_path(&bytes) else {
            continue;
        };
        let Some(name) = entry_named(&names, &relative) else {
            continue;
        };
        if let Some(url) = zip_entry(&mut archive, name).as_deref().and_then(png_url) {
            return Some(url);
        }
    }
    if let Some(url) = zip_png(&mut archive, &names, &["icon.png", "logo.png", "pack.png"]) {
        return Some(url);
    }
    // assets/<命名空间>/icon.png，只需要正好三层；先看前 200 条，避免大包被整包扫一遍
    for name in names.iter().take(ASSET_SCAN_LIMIT) {
        let mut parts = name.split('/');
        let (Some(top), Some(_), Some(last), None) =
            (parts.next(), parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        if !top.eq_ignore_ascii_case("assets") {
            continue;
        }
        if !last.eq_ignore_ascii_case("icon.png") && !last.eq_ignore_ascii_case("logo.png") {
            continue;
        }
        if let Some(url) = zip_entry(&mut archive, name).as_deref().and_then(png_url) {
            return Some(url);
        }
    }
    None
}

fn pack_icon(path: &Path, is_dir: bool) -> Option<String> {
    let wanted: [&str; 3] = ["pack.png", "icon.png", "logo.png"];
    if is_dir {
        return wanted.iter().find_map(|name| png_file(&path.join(name)));
    }
    let file = std::fs::File::open(path).ok()?;
    let mut archive = zip::ZipArchive::new(file).ok()?;
    let names: Vec<String> = archive.file_names().map(str::to_string).collect();
    zip_png(&mut archive, &names, &wanted)
}

/// 存档的图标是游戏自己生成的世界缩略图，名字固定，没有就是没有。
fn save_icon(path: &Path, is_dir: bool) -> Option<String> {
    if is_dir {
        png_file(&path.join("icon.png"))
    } else {
        None
    }
}

/// 缓存 key 必须是绝对路径：相对路径会因为调用方的工作目录不同指向别处，
/// 而这里要判断的正是“同一个文件有没有变”。
fn absolute_key(path: &Path) -> String {
    let path = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::path::absolute(path).unwrap_or_else(|_| path.to_path_buf())
    };
    path.to_string_lossy().into_owned()
}

fn icon_for(path: &Path, kind: &str, is_dir: bool, modified: i64, size: u64) -> Option<String> {
    let key = absolute_key(path);
    if let Ok(cache) = ICONS.lock() {
        if let Some((cached_modified, cached_size, icon)) = cache.get(&key) {
            if *cached_modified == modified && *cached_size == size {
                return icon.clone();
            }
        }
    }
    let icon = match kind {
        "mods" => {
            if is_dir {
                mod_icon_dir(path)
            } else {
                mod_icon_zip(path)
            }
        }
        "saves" => save_icon(path, is_dir),
        _ => pack_icon(path, is_dir),
    };
    // 锁中毒说明别的线程已经 panic 过；这时当没有缓存就好，不能让列表也跟着崩
    if let Ok(mut cache) = ICONS.lock() {
        if cache.len() >= ICON_CACHE_LIMIT {
            cache.clear();
        }
        cache.insert(key, (modified, size, icon.clone()));
    }
    icon
}

fn items_in(dir: &Path, kind: &str) -> Vec<ContentItem> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut list: Vec<ContentItem> = Vec::new();
    for entry in entries.flatten() {
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let is_dir = meta.is_dir();
        // 快捷方式和各种非文件条目不算内容，列出来也删不动，干脆不显示
        if !is_dir && !meta.is_file() {
            continue;
        }
        let path = entry.path();
        let size = size_of(&meta, &path);
        let modified = ms(meta.modified());
        // 取图标失败（不是压缩包、包坏了、没权限）只意味着这一项没有图标，列表照常出
        let icon = icon_for(&path, kind, is_dir, modified, size);
        list.push(ContentItem {
            name: entry.file_name().to_string_lossy().to_string(),
            size,
            modified,
            dir: is_dir,
            icon,
        });
    }
    // 目录排前面，同组按名字不分大小写排，中文名也照这个规则走
    list.sort_by(|a, b| {
        b.dir
            .cmp(&a.dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.name.cmp(&b.name))
    });
    list
}

/// `root` 是 .minecraft 根目录；`isolated` 为真时内容放在版本目录里，
/// 这与游戏启动时给它的 `game_directory` 是同一个位置。
pub fn list(root: &Path, id: Option<&str>, isolated: bool) -> Contents {
    let game = contents_root(root, id, isolated);
    let mut contents = Contents {
        mods: Vec::new(),
        resourcepacks: Vec::new(),
        shaderpacks: Vec::new(),
        datapacks: Vec::new(),
        saves: Vec::new(),
        root: game.to_string_lossy().to_string(),
    };
    for kind in KINDS {
        let Some(dir) = folder(&game, kind) else {
            continue;
        };
        let list = items_in(&dir, kind);
        match kind {
            "mods" => contents.mods = list,
            "resourcepacks" => contents.resourcepacks = list,
            "shaderpacks" => contents.shaderpacks = list,
            "datapacks" => contents.datapacks = list,
            "saves" => contents.saves = list,
            _ => {}
        }
    }
    contents
}

/* ---------------- 加内容 ---------------- */

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

/// 同名旧东西先清掉，再放新的；否则复制会失败，界面看起来就像“点了没反应”。
fn replace(path: &Path) -> Result<(), ()> {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return Ok(());
    };
    if meta.is_dir() {
        std::fs::remove_dir_all(path).map_err(|_| ())
    } else {
        std::fs::remove_file(path).map_err(|_| ())
    }
}

fn pick(kind: &str) -> Option<Vec<PathBuf>> {
    let dialog = rfd::FileDialog::new().set_title(format!("挑要放进「{}」的文件", label(kind)));
    // 存档本来就是一整个文件夹，挑文件没有意义
    if kind == "saves" {
        dialog.pick_folders()
    } else {
        dialog.pick_files()
    }
}

/// 用户完全可能把“本来就在里面”的东西再挑一遍（对话框会停在内容目录里）。
/// 这时绝不能先删旧的：源和目标是同一个文件，删掉就等于把用户的文件扔了。
pub(crate) fn overlapping(source: &Path, target: &Path) -> bool {
    let (Ok(src), Ok(dst)) = (
        std::fs::canonicalize(source),
        std::fs::canonicalize(target),
    ) else {
        return false;
    };
    src == dst || dst.starts_with(&src)
}

pub fn add(
    root: &Path,
    kind: &str,
    id: Option<&str>,
    isolated: bool,
) -> Result<u32, String> {
    let game = contents_root(root, id, isolated);
    let dir = folder(&game, kind).ok_or_else(|| unknown_kind(kind))?;
    std::fs::create_dir_all(&dir)
        .map_err(|_| format!("放{}的目录建不出来，检查一下游戏目录的读写权限。", label(kind)))?;

    let Some(picked) = pick(kind) else {
        return Ok(0);
    };

    let mut copied = 0u32;
    let mut failed = 0u32;
    for source in picked {
        let Some(name) = source.file_name() else {
            failed += 1;
            continue;
        };
        let target = dir.join(name);
        if overlapping(&source, &target) {
            continue; // 已经在里面了，不算复制，更不能删
        }
        let is_dir = source.is_dir();
        let done = replace(&target).and_then(|_| {
            if is_dir {
                copy_dir(&source, &target).map_err(|_| ())
            } else {
                std::fs::copy(&source, &target).map(|_| ()).map_err(|_| ())
            }
        });
        match done {
            Ok(()) => copied += 1,
            Err(_) => failed += 1,
        }
    }

    if copied == 0 && failed > 0 {
        return Err(format!(
            "一个都没能放进{}，检查一下文件是不是正被别的程序占用、磁盘还有没有空间。",
            label(kind)
        ));
    }
    Ok(copied)
}

/* ---------------- 删内容 ---------------- */

/// 名字必须是“目录里的一个名字”，不能是路径，也不能借 `..` 跳到别处。
/// Windows 还会悄悄吃掉名字结尾的点和空格，那种名字实际指向的是另一个文件，也一并拒绝。
fn check_name(name: &str) -> Result<&str, String> {
    let raw = name.trim();
    let bad = raw.is_empty()
        || raw == "."
        || raw.contains("..")
        || raw.ends_with('.')
        || raw.ends_with(' ')
        || raw.chars().any(|c| matches!(c, '/' | '\\' | ':'))
        || raw.chars().any(|c| (c as u32) < 0x20);
    if bad {
        return Err(format!(
            "「{name}」这个名字不对劲，为了文件安全，这次不动它。"
        ));
    }
    Ok(raw)
}

/// 逐段校验之外再核对一次真实位置：即便名字看着干净，也要确认它就在这个目录下面。
fn resolve(dir: &Path, raw: &str) -> Result<PathBuf, String> {
    let target = dir.join(raw);
    if target.parent() != Some(dir) {
        return Err(format!(
            "「{raw}」这个名字不对劲，为了文件安全，这次不动它。"
        ));
    }
    let Ok(meta) = std::fs::symlink_metadata(&target) else {
        return Ok(target); // 本来就不在了，交给调用方按“已消失”处理
    };
    if meta.file_type().is_symlink() {
        return Err(format!("「{raw}」是个快捷方式，这次不动它。"));
    }
    let canon_dir =
        std::fs::canonicalize(dir).map_err(|_| "内容目录打不开了，刷新一下再看看。".to_string())?;
    let canon_target = std::fs::canonicalize(&target)
        .map_err(|_| format!("「{raw}」找不到了，刷新一下再看看。"))?;
    if canon_target.parent() != Some(canon_dir.as_path()) {
        return Err(format!(
            "「{raw}」跑到别的地方去了，为了文件安全，这次不动它。"
        ));
    }
    Ok(target)
}

pub fn remove(
    root: &Path,
    kind: &str,
    names: &[String],
    id: Option<&str>,
    isolated: bool,
) -> Result<u32, String> {
    let game = contents_root(root, id, isolated);
    let dir = folder(&game, kind).ok_or_else(|| unknown_kind(kind))?;
    if names.is_empty() {
        return Ok(0);
    }

    // 先整批校验再动手：混进一个坏名字就整批拒绝，避免删了一半才发现不对
    let mut targets = Vec::with_capacity(names.len());
    for name in names {
        let raw = check_name(name)?;
        targets.push((raw.to_string(), resolve(&dir, raw)?));
    }

    let mut removed = 0u32;
    let mut last_error = String::new();
    for (raw, target) in targets {
        let Ok(meta) = std::fs::symlink_metadata(&target) else {
            continue; // 已经不在了，不算失败
        };
        let result = if meta.is_dir() {
            std::fs::remove_dir_all(&target)
        } else {
            std::fs::remove_file(&target)
        };
        match result {
            Ok(()) => removed += 1,
            Err(_) => {
                last_error = format!(
                    "「{raw}」删不掉，可能正被游戏或别的程序占用，先关掉它们再试。"
                )
            }
        }
    }

    if removed == 0 && !last_error.is_empty() {
        return Err(last_error);
    }
    Ok(removed)
}

/* ---------------- 打开目录 ---------------- */

pub fn reveal(root: &Path, kind: &str, id: Option<&str>, isolated: bool) -> Result<(), String> {
    let game = contents_root(root, id, isolated);
    let dir = folder(&game, kind).ok_or_else(|| unknown_kind(kind))?;
    std::fs::create_dir_all(&dir)
        .map_err(|_| format!("放{}的目录建不出来，检查一下游戏目录的读写权限。", label(kind)))?;
    std::process::Command::new("explorer")
        .arg(&dir)
        .spawn()
        .map(|_| ())
        .map_err(|_| "资源管理器没能打开，稍等一下再试一次。".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    /// 真正的最小 1x1 透明 PNG（68 字节，CRC 齐全）。前端拿到它不会破图，
    /// 用一个随便开头几字节的假 PNG 会让“取到了能用的图标”这条断言失去意义。
    const PNG_1X1: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44,
        0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F,
        0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0B, 0x49, 0x44, 0x41, 0x54, 0x78, 0xDA, 0x63, 0x60,
        0x00, 0x02, 0x00, 0x00, 0x05, 0x00, 0x01, 0xE9, 0xFA, 0xDC, 0xD8, 0x00, 0x00, 0x00, 0x00,
        0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ];

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "novalink-content-icons-{}-{tag}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("建测试目录");
        dir
    }

    fn jar_with(path: &Path, files: &[(&str, &[u8])]) {
        let file = std::fs::File::create(path).expect("建测试 jar");
        let mut zip = zip::ZipWriter::new(file);
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for (name, bytes) in files {
            zip.start_file(*name, options).expect("写入 jar 条目");
            zip.write_all(bytes).expect("写入条目内容");
        }
        zip.finish().expect("收尾 jar");
    }

    fn clear_icons() {
        if let Ok(mut cache) = ICONS.lock() {
            cache.clear();
        }
    }

    fn icon_of(items: &[ContentItem], name: &str) -> Option<String> {
        items
            .iter()
            .find(|item| item.name == name)
            .unwrap_or_else(|| panic!("列表里应该有「{name}」"))
            .icon
            .clone()
    }

    #[test]
    fn jar_icon_becomes_data_url() {
        let root = temp_dir("jar");
        let mods = root.join("mods");
        std::fs::create_dir_all(&mods).expect("建 mods");
        jar_with(&mods.join("带图标.jar"), &[("icon.png", PNG_1X1)]);
        jar_with(&mods.join("plain.jar"), &[("a.txt", b"hello")]);
        // 有 icon.png 但内容不是 PNG 的包，也不能硬编出一张破图
        jar_with(&mods.join("bad.jar"), &[("icon.png", b"not a png")]);

        clear_icons();
        let items = items_in(&mods, "mods");
        let icon = icon_of(&items, "带图标.jar").expect("应取到图标");
        assert!(icon.starts_with("data:image/png;base64,"));
        assert!(icon_of(&items, "plain.jar").is_none());
        assert!(icon_of(&items, "bad.jar").is_none());

        // 第二次走缓存，结果必须一致（缓存不能把图标弄丢或弄错）
        let again = items_in(&mods, "mods");
        assert_eq!(icon_of(&again, "带图标.jar").as_deref(), Some(icon.as_str()));

        clear_icons();
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn fabric_manifest_icon_is_used() {
        let root = temp_dir("fabric");
        let mods = root.join("mods");
        std::fs::create_dir_all(&mods).expect("建 mods");
        let manifest = br#"{"id":"demo","version":"1","icon":{"1x":"assets/demo/icon.png"}}"#;
        jar_with(
            &mods.join("manifest.jar"),
            &[
                ("fabric.mod.json", manifest),
                ("assets/demo/icon.png", PNG_1X1),
            ],
        );

        clear_icons();
        let items = items_in(&mods, "mods");
        let icon = icon_of(&items, "manifest.jar").expect("清单里的图标应被采用");
        assert!(icon.starts_with("data:image/png;base64,"));

        clear_icons();
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn unpacked_pack_directory_uses_pack_png() {
        let root = temp_dir("dir");
        let packs = root.join("resourcepacks");
        let pack = packs.join("解压的材质包");
        std::fs::create_dir_all(&pack).expect("建材质包目录");
        std::fs::write(pack.join("pack.png"), PNG_1X1).expect("写 pack.png");

        clear_icons();
        let items = items_in(&packs, "resourcepacks");
        let icon = icon_of(&items, "解压的材质包").expect("目录形态也要取到图标");
        assert!(icon.starts_with("data:image/png;base64,"));

        clear_icons();
        let _ = std::fs::remove_dir_all(&root);
    }
}