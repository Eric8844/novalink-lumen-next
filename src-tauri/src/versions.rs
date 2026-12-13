//! 读游戏目录里已经装好的版本。

use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameVersion {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub loader: Option<String>,
    /// 真正的 Minecraft 版本号；目录名可以被用户改掉，所以单独记一份
    pub mc: String,
    pub java_major: u32,
    pub size_mb: f64,
    pub ready: bool,
    pub missing: Vec<String>,
    pub last_played: Option<i64>,
    pub installed_at: i64,
}

fn ms(time: std::io::Result<std::time::SystemTime>) -> i64 {
    time.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn dir_size(path: &Path) -> u64 {
    let mut total = 0;
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        match entry.file_type() {
            Ok(t) if t.is_dir() => total += dir_size(&p),
            Ok(t) if t.is_file() => total += entry.metadata().map(|m| m.len()).unwrap_or(0),
            _ => {}
        }
    }
    total
}

/// 版本目录：<game>/versions/<id>/<id>.json + <id>.jar
fn detect_loader(json: &serde_json::Value) -> Option<String> {
    let libs = json.get("libraries")?.as_array()?;
    for lib in libs {
        let name = lib.get("name").and_then(|v| v.as_str()).unwrap_or("");
        if name.starts_with("net.fabricmc:fabric-loader") {
            return Some("Fabric".into());
        }
        if name.starts_with("org.quiltmc:quilt-loader") {
            return Some("Quilt".into());
        }
        if name.starts_with("net.neoforged:") {
            return Some("NeoForge".into());
        }
        if name.starts_with("net.minecraftforge:") {
            return Some("Forge".into());
        }
    }
    None
}

/// 这个版本「要用掉多少文件」：核心 jar + 它引用的依赖 + 它索引的资源。
/// 依赖与资源在磁盘上各只有一份、被所有版本共用，所以这个数会跨版本重复计；
/// 列表底部要的是真实占用，那就得看 `disk_mb`。
fn need_bytes(json: &serde_json::Value, game_dir: &Path) -> u64 {
    let mut total = json
        .get("downloads")
        .and_then(|d| d.get("client"))
        .and_then(|c| c.get("size"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);

    if let Some(libs) = json.get("libraries").and_then(|v| v.as_array()) {
        for lib in libs {
            if !crate::install::allows(lib) {
                continue;
            }
            if let Some(dl) = lib.get("downloads") {
                if let Some(size) = dl
                    .get("artifact")
                    .and_then(|a| a.get("size"))
                    .and_then(|v| v.as_u64())
                {
                    total += size;
                }
                if let Some(cls) = dl.get("classifiers").and_then(|c| c.as_object()) {
                    for (name, art) in cls {
                        if name.contains("natives") {
                            total += art.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
                        }
                    }
                }
            }
        }
    }

    // assetIndex.totalSize 是接口报的数字，和本机实际下载的体积有一点出入；
    // 本机有索引文件时就按索引里每个对象的大小精确求和。
    if let Some(index) = json.get("assetIndex") {
        let id = index.get("id").and_then(|v| v.as_str()).unwrap_or("");
        let local = game_dir
            .join("assets")
            .join("indexes")
            .join(format!("{id}.json"));
        let from_disk = std::fs::read_to_string(&local)
            .ok()
            .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
            .and_then(|idx| idx.get("objects").and_then(|o| o.as_object()).cloned())
            .map(|objects| {
                objects
                    .values()
                    .filter_map(|o| o.get("size").and_then(|v| v.as_u64()))
                    .sum::<u64>()
            });
        match from_disk {
            Some(n) => total += n,
            None => {
                total += index
                    .get("totalSize")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0)
            }
        }
    }

    total
}

/// 游戏目录真正占了多少磁盘（依赖与资源只算一次）。
pub fn disk_mb(game_dir: &Path) -> f64 {
    let bytes: u64 = ["versions", "libraries", "assets"]
        .iter()
        .map(|name| dir_size(&game_dir.join(name)))
        .sum();
    bytes as f64 / (1024.0 * 1024.0)
}

pub fn scan(game_dir: &Path, played: &serde_json::Map<String, serde_json::Value>) -> Vec<GameVersion> {
    let dir = game_dir.join("versions");
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Vec::new();
    };

    let mut list: Vec<GameVersion> = Vec::new();
    for entry in entries.flatten() {
        if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let folder = entry.path();
        let id = entry.file_name().to_string_lossy().to_string();
        let json_path = folder.join(format!("{id}.json"));
        let jar_path = folder.join(format!("{id}.jar"));

        let mut kind = "release".to_string();
        let mut java_major = 8;
        let mut loader: Option<String> = None;
        let mut mc = String::new();
        let mut missing: Vec<String> = Vec::new();
        let mut need: u64 = 0;

        match std::fs::read_to_string(&json_path) {
            Ok(text) => match serde_json::from_str::<serde_json::Value>(&text) {
                Ok(json) => {
                    kind = json
                        .get("type")
                        .and_then(|v| v.as_str())
                        .unwrap_or("release")
                        .to_string();
                    java_major = json
                        .get("javaVersion")
                        .and_then(|v| v.get("majorVersion"))
                        .and_then(|v| v.as_u64())
                        .unwrap_or(8) as u32;
                    // 名字可以被改掉，所以加载器按依赖库认，不按 id 猜
                    loader = detect_loader(&json);
                    need = need_bytes(&json, game_dir);
                    // 每个来源都可能是被用户改过的名字，先认出真版本号再用；认不出就换下一个
                    mc = [
                        json.get("lumenMc").and_then(|v| v.as_str()),
                        json.get("inheritsFrom").and_then(|v| v.as_str()),
                        json.get("id").and_then(|v| v.as_str()),
                    ]
                    .iter()
                    .flatten()
                    .find_map(|raw| base_version(raw))
                    .unwrap_or_default();
                }
                Err(_) => missing.push("版本信息损坏".into()),
            },
            Err(_) => missing.push("缺少版本信息".into()),
        }
        if !jar_path.is_file() {
            missing.push("缺少核心文件".into());
        }
        // json 读不出来或里面没写体积时，退回“量这个目录”
        if need == 0 {
            need = dir_size(&folder);
        }

        let last_played = played.get(&id).and_then(|v| v.as_i64());

        // json 里的来源都认不出时，最后看一眼目录名；`26.2-fabric-0.20.1` 这种也在这里削成纯版本号。
        // 仍然认不出就留空——拿整段名字去筛资源只会全都匹配不上
        if mc.is_empty() {
            mc = base_version(&id).unwrap_or_default();
        }

        list.push(GameVersion {
            id,
            kind,
            loader,
            mc,
            java_major,
            size_mb: need as f64 / (1024.0 * 1024.0),
            ready: missing.is_empty(),
            missing,
            last_played,
            installed_at: ms(entry.metadata().and_then(|m| m.modified())),
        });
    }
    list.sort_by(|a, b| b.installed_at.cmp(&a.installed_at));
    list
}

/// `26.2-fabric-0.20.1` → `26.2`；认不出来就返回 `None`
fn strip_loader_suffix(id: &str) -> Option<String> {
    for key in ["-fabric-", "-quilt-", "-neoforge-", "-forge-"] {
        if let Some(pos) = id.find(key) {
            let head = &id[..pos];
            if head.chars().next().is_some_and(|c| c.is_ascii_digit()) {
                return Some(head.to_string());
            }
        }
    }
    None
}

/// 从用户可能改过的名字里认出开头的 Minecraft 版本号。
/// 目录名、整合包名、加载器标识都可能拼在版本号后面，所以只认开头那段；
/// 认不出就返回 `None`，不拿整段名字冒充版本号。
pub fn base_version(raw: &str) -> Option<String> {
    // 版本号本身只由字母、数字和 `.` `-` 组成，遇到空格 / 中文就是名字部分了
    let head: String = raw
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-'))
        .collect();
    if head.is_empty() {
        return None;
    }

    // `26.2-fabric-0.20.1` 这种先削掉加载器段，剩下的才可能是游戏版本
    let candidate = strip_loader_suffix(&head).unwrap_or(head);
    if !starts_with_version_number(&candidate) {
        return None;
    }

    // `26.4-rc-1` / `1.20.5-pre1` 的后缀属于版本号本身，必须整段留着；
    // 其余（`26.2-my-pack`）是用户加的备注，从第一个 `-` 起都丢掉
    match candidate.split_once('-') {
        Some((version, rest)) if !is_known_version_suffix(rest) => Some(version.to_string()),
        _ => Some(candidate),
    }
}

/// `^\d+\.\d+`：必须从「数字.数字」开头，`我的整合包` 这类名字直接落选
fn starts_with_version_number(s: &str) -> bool {
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    i > 0 && i + 1 < bytes.len() && bytes[i] == b'.' && bytes[i + 1].is_ascii_digit()
}

/// 已知的版本后缀（`pre1`、`rc-1`、`snapshot`、`experimental`）不能截断
fn is_known_version_suffix(rest: &str) -> bool {
    ["pre", "rc", "snapshot", "experimental"].iter().any(|known| {
        rest.strip_prefix(known).is_some_and(|tail| {
            tail.is_empty()
                || tail.starts_with('-')
                || tail
                    .chars()
                    .next()
                    .is_some_and(|c| c.is_ascii_digit())
        })
    })
}
pub fn version_dir(game_dir: &Path, id: &str) -> PathBuf {
    game_dir.join("versions").join(id)
}
/* ---------------- 改名与复制 ---------------- */

/// 名字要能当目录名用：不许路径分隔符、不许首尾空格、不许点开头
pub fn clean_name(raw: &str) -> Result<String, String> {
    let name = raw.trim();
    if name.is_empty() {
        return Err("名字不能是空的。".to_string());
    }
    if name.chars().count() > 40 {
        return Err("名字短一点，40 个字以内就好。".to_string());
    }
    if name.starts_with('.')
        || name
            .chars()
            .any(|c| matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || (c as u32) < 0x20)
    {
        return Err("名字里不能有 / \\ : * ? \" < > | 这些符号。".to_string());
    }
    Ok(name.to_string())
}

fn unique_name(game_dir: &Path, base: &str) -> String {
    let dir = game_dir.join("versions");
    if !dir.join(base).exists() {
        return base.to_string();
    }
    for n in 2..500 {
        let candidate = format!("{base} ({n})");
        if !dir.join(&candidate).exists() {
            return candidate;
        }
    }
    base.to_string()
}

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

/// 目录名换了以后，里面的 json / jar / 内部 id 都要跟着换，否则游戏认不出来
fn repoint(folder: &Path, from: &str, to: &str) -> Result<(), String> {
    let old_json = folder.join(format!("{from}.json"));
    let new_json = folder.join(format!("{to}.json"));
    if old_json.is_file() {
        let text = std::fs::read_to_string(&old_json).map_err(|e| format!("版本信息读不了：{e}"))?;
        if let Ok(mut value) = serde_json::from_str::<serde_json::Value>(&text) {
            if let Some(obj) = value.as_object_mut() {
                // 先把真正的游戏版本号记下来，再把 id 改成新名字——否则改名之后
                // 筛选资源时就再也认不出这是哪个 Minecraft 版本了
                let real = obj
                    .get("lumenMc")
                    .and_then(|v| v.as_str())
                    .or_else(|| obj.get("inheritsFrom").and_then(|v| v.as_str()))
                    .or_else(|| obj.get("id").and_then(|v| v.as_str()))
                    .unwrap_or(from)
                    .to_string();
                obj.insert("lumenMc".to_string(), serde_json::Value::String(real));
                obj.insert("id".to_string(), serde_json::Value::String(to.to_string()));
            }
            let text = serde_json::to_string_pretty(&value).map_err(|e| format!("版本信息写不了：{e}"))?;
            std::fs::write(&new_json, text).map_err(|e| format!("版本信息写不了：{e}"))?;
            let _ = std::fs::remove_file(&old_json);
        }
    }
    let old_jar = folder.join(format!("{from}.jar"));
    if old_jar.is_file() {
        let _ = std::fs::rename(&old_jar, folder.join(format!("{to}.jar")));
    }
    Ok(())
}

pub fn rename(game_dir: &Path, from: &str, raw: &str) -> Result<String, String> {
    let to = clean_name(raw)?;
    if to == from {
        return Ok(to);
    }
    let source = version_dir(game_dir, from);
    if !source.is_dir() {
        return Err("这个版本已经不在了，刷新一下看看。".to_string());
    }
    let target = version_dir(game_dir, &to);
    if target.exists() {
        return Err("已经有同名的版本了，换一个名字。".to_string());
    }
    std::fs::rename(&source, &target).map_err(|e| format!("改名没有成功：{e}"))?;
    if let Err(err) = repoint(&target, from, &to) {
        let _ = std::fs::rename(&target, &source);
        return Err(err);
    }
    Ok(to)
}

/// 复制一份同样的版本（装两个一样的最常见用途：一个原版、一个挂了整合包）
pub fn clone_version(game_dir: &Path, from: &str) -> Result<String, String> {
    let source = version_dir(game_dir, from);
    if !source.is_dir() {
        return Err("这个版本已经不在了，刷新一下看看。".to_string());
    }
    let to = unique_name(game_dir, &format!("{from} 副本"));
    let target = version_dir(game_dir, &to);
    copy_dir(&source, &target).map_err(|e| format!("复制没有完成：{e}"))?;
    repoint(&target, from, &to)?;
    Ok(to)
}

#[cfg(test)]
mod tests {
    use super::base_version;

    #[test]
    fn finds_version_before_chinese_name() {
        assert_eq!(base_version("26.2生存").as_deref(), Some("26.2"));
        assert_eq!(base_version("我的整合包"), None);
    }

    #[test]
    fn finds_version_before_space_and_name() {
        assert_eq!(base_version("1.21.4 光影版").as_deref(), Some("1.21.4"));
    }

    #[test]
    fn strips_loader_suffix() {
        assert_eq!(base_version("26.2-fabric-0.20.1").as_deref(), Some("26.2"));
    }

    #[test]
    fn keeps_known_version_suffix() {
        assert_eq!(base_version("26.4-rc-1").as_deref(), Some("26.4-rc-1"));
        assert_eq!(base_version("1.20.5-pre1").as_deref(), Some("1.20.5-pre1"));
    }

    #[test]
    fn plain_version_returns_itself() {
        assert_eq!(base_version("1.21.4").as_deref(), Some("1.21.4"));
        assert_eq!(base_version("26.3").as_deref(), Some("26.3"));
    }

    #[test]
    fn cuts_unknown_suffix() {
        assert_eq!(base_version("26.2-my-pack").as_deref(), Some("26.2"));
    }

    #[test]
    fn rejects_names_that_do_not_start_with_version() {
        assert_eq!(base_version(""), None);
        assert_eq!(base_version("abc"), None);
        assert_eq!(base_version("2.0").as_deref(), Some("2.0"));
    }
}