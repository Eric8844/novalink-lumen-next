//! 本地媒体：挑皮肤、挑背景图 / 视频、挑音乐。
//!
//! 要长期用的东西复制进数据目录的 `media` 下，用户随手删掉原文件也不影响启动器；
//! 皮肤只把字节读出来交给界面预览，本身很小，不另外占一份磁盘。

use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::account;
use crate::auth;

/// 皮肤图的合理上限：超过这个大小基本是挑错文件了。
const SKIN_MAX_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaPick {
    /// 复制进数据目录后的绝对路径；皮肤保留用户选的原路径，因为不复制
    pub path: String,
    /// 文件名，界面直接显示这个
    pub name: String,
    pub bytes: u64,
    /// 只有皮肤会带：data:image/png;base64，界面拿来直接画方块人
    pub data_url: Option<String>,
    /// 音频时长暂时不解析，留给界面自己读，省得为了一个数字拖一套解码逻辑进来
    pub duration_ms: Option<u64>,
}

/// 媒体落在哪：`%APPDATA%\com.novalink.lumennext\media`
pub fn media_dir(app_dir: &Path) -> PathBuf {
    app_dir.join("media")
}

/* ---------------- 对话框 ---------------- */

/// 每一类给一句人话标题和一串后缀；`kind` 不认识就返回 None。
fn dialog(kind: &str) -> Option<rfd::FileDialog> {
    let (title, label, extensions): (&str, &str, &[&str]) = match kind {
        "skin" => ("挑一张 PNG 皮肤", "PNG 皮肤", &["png"]),
        "image" => ("挑一张图片", "图片", &["png", "jpg", "jpeg", "webp", "gif"]),
        "video" => ("挑一段视频", "视频", &["mp4", "webm", "mov", "mkv"]),
        "audio" | "music" => ("挑音频文件", "音频", &["mp3", "flac", "wav", "ogg", "m4a"]),
        _ => return None,
    };
    Some(rfd::FileDialog::new().set_title(title).add_filter(label, extensions))
}

fn unknown(kind: &str) -> String {
    format!("分不清「{kind}」是哪一类文件，刷新一下再试。")
}

/* ---------------- 对外入口 ---------------- */

/// 单选：皮肤、图片、视频、音频。
///
/// 用户取消时返回 None；挑到文件后按 `kind` 决定是复制进来还是只读字节。
pub async fn pick_media(app_dir: &Path, kind: &str) -> Result<Option<MediaPick>, String> {
    if kind == "music" {
        // 音乐是一次挑好几首的，走 pick_media_many
        return Err("音乐一次可以挑好几首，重开一次选择窗口再挑。".to_string());
    }
    let dir = app_dir.to_path_buf();
    let kind = kind.to_string();
    tokio::task::spawn_blocking(move || -> Result<Option<MediaPick>, String> {
        let Some(path) = dialog(&kind).ok_or_else(|| unknown(&kind))?.pick_file() else {
            return Ok(None);
        };
        import_media(&dir, &path, &kind).map(Some)
    })
    .await
    .map_err(|_| "打开文件选择窗口时出了点状况，重试一次看看。".to_string())?
}

/// 多选：主要是音乐（一次挑好几首），别的类别也接，按单选处理。
pub async fn pick_media_many(app_dir: &Path, kind: &str) -> Result<Vec<MediaPick>, String> {
    let dir = app_dir.to_path_buf();
    let kind = kind.to_string();
    tokio::task::spawn_blocking(move || -> Result<Vec<MediaPick>, String> {
        let dialog = dialog(&kind).ok_or_else(|| unknown(&kind))?;
        let picked: Vec<PathBuf> = if kind == "skin" {
            // 皮肤只认一张，多选入口也按单选走
            dialog.pick_file().into_iter().collect()
        } else {
            dialog.pick_files().unwrap_or_default()
        };
        if picked.is_empty() {
            return Ok(Vec::new());
        }
        let mut picks = Vec::new();
        let mut first_error = None;
        for source in picked {
            match import_media(&dir, &source, &kind) {
                Ok(pick) => picks.push(pick),
                // 一首坏了不该拖累整张播放列表
                Err(message) => {
                    if first_error.is_none() {
                        first_error = Some(message);
                    }
                }
            }
        }
        // 全都没成时要让界面知道原因，别只回一个空列表
        match first_error {
            Some(message) if picks.is_empty() => Err(message),
            _ => Ok(picks),
        }
    })
    .await
    .map_err(|_| "打开文件选择窗口时出了点状况，重试一次看看。".to_string())?
}

/// 把已经在磁盘上的文件收进来：拖拽、或者界面拿到路径后再补一次导入都走这里。
/// 皮肤不复制，只读出字节并转成 data URL。
pub fn import_media(app_dir: &Path, source: &Path, kind: &str) -> Result<MediaPick, String> {
    if !matches!(kind, "skin" | "image" | "video" | "audio" | "music") {
        return Err(unknown(kind));
    }
    if kind == "skin" {
        return skin_pick(source);
    }

    let dir = media_dir(app_dir);
    std::fs::create_dir_all(&dir)
        .map_err(|_| "存放媒体的目录建不出来，检查一下磁盘还剩多少空间。".to_string())?;
    let name = file_name(source);
    if name.is_empty() {
        return Err("这个文件没有名字，换一个再试。".to_string());
    }
    let meta = std::fs::metadata(source)
        .map_err(|_| format!("「{name}」读不出来，看看文件还在不在。"))?;
    if !meta.is_file() {
        return Err(format!("「{name}」不是一个文件，挑个具体的文件试试。"));
    }

    // 用户把数据目录里的文件又挑了一遍：就用那一份，别复制成「(2)」
    if same_dir(source.parent(), &dir) {
        return Ok(pick_of(source, meta.len(), None));
    }

    let target = unique_path(&dir, &name);
    std::fs::copy(source, &target).map_err(|_| {
        format!("「{name}」没能复制进来，检查一下文件是不是正被别的程序占用、磁盘还有没有空间。")
    })?;
    let bytes = std::fs::metadata(&target).map(|m| m.len()).unwrap_or(meta.len());
    Ok(pick_of(&target, bytes, None))
}

/* ---------------- 内部实现 ---------------- */

fn skin_pick(path: &Path) -> Result<MediaPick, String> {
    let meta = std::fs::metadata(path).map_err(|_| "这张皮肤读不出来，换一张试试。".to_string())?;
    if meta.len() > SKIN_MAX_BYTES {
        return Err("这张皮肤文件太大了，挑一张 64×64 的 PNG 皮肤。".to_string());
    }
    let bytes = std::fs::read(path).map_err(|_| "这张皮肤读不出来，换一张试试。".to_string())?;
    // 前端会拿这个 data URL 直接画方块人，不是真 PNG 的话画出来是一片空白
    if !account::is_png(&bytes) {
        return Err("这个文件不是 PNG 图片，换一张皮肤再试。".to_string());
    }
    Ok(pick_of(path, bytes.len() as u64, Some(auth::data_url(&bytes))))
}

fn pick_of(path: &Path, bytes: u64, data_url: Option<String>) -> MediaPick {
    MediaPick {
        path: path.to_string_lossy().to_string(),
        name: file_name(path),
        bytes,
        data_url,
        duration_ms: None,
    }
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_default()
}

fn same_dir(a: Option<&Path>, b: &Path) -> bool {
    match (a.map(std::fs::canonicalize), std::fs::canonicalize(b)) {
        (Some(Ok(a)), Ok(b)) => a == b,
        _ => false,
    }
}

/// 同名文件不覆盖：名字后面加 (2)、(3) 一路往后找一个空位。
fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let path = Path::new(name);
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| name.to_string());
    let extension = path
        .extension()
        .map(|e| e.to_string_lossy().to_string())
        .filter(|e| !e.is_empty());
    for index in 2..1000 {
        let candidate = match &extension {
            Some(extension) => format!("{stem} ({index}).{extension}"),
            None => format!("{stem} ({index})"),
        };
        let path = dir.join(candidate);
        if !path.exists() {
            return path;
        }
    }
    // 一千个重名基本不可能，真到了这一步就用原名，让复制自己报错
    first
}
