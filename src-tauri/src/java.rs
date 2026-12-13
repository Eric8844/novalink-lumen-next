//! Java：把本机各处的 Java 都找出来，缺的时候自己下一份放好。

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;

use crate::progress::Progress;

const RUNTIMES: &str =
    "https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json";

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct JavaInfo {
    pub path: String,
    pub version: String,
    pub major: i64,
    /// 这台机器上在哪找到的：本机安装 / 启动器自带 / 手动指定
    pub source: String,
    pub managed: bool,
}

/// 读 java 的版本号；读不出来就当不存在。
fn probe(path: &Path) -> Option<(String, i64)> {
    if !path.is_file() {
        return None;
    }
    let mut cmd = Command::new(path);
    cmd.arg("-version")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.output().ok()?;
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    let quote = text.find('"')?;
    let rest = &text[quote + 1..];
    let end = rest.find('"')?;
    let version = rest[..end].to_string();
    let major = if let Some(legacy) = version.strip_prefix("1.") {
        legacy.split('.').next()?.parse::<i64>().ok()?
    } else {
        version.split('.').next()?.parse::<i64>().ok()?
    };
    Some((version, major))
}

fn push(out: &mut Vec<JavaInfo>, path: PathBuf, source: &str, managed: bool) {
    let key = path.to_string_lossy().to_lowercase();
    if out.iter().any(|j| j.path.to_lowercase() == key) {
        return;
    }
    if let Some((version, major)) = probe(&path) {
        out.push(JavaInfo {
            path: path.to_string_lossy().to_string(),
            version,
            major,
            source: source.to_string(),
            managed,
        });
    }
}

fn java_in_home(home: &Path) -> Option<PathBuf> {
    let candidate = home.join("bin").join("java.exe");
    candidate.is_file().then_some(candidate)
}

fn walk_bins(root: &Path, out: &mut Vec<JavaInfo>, source: &str) {
    let Ok(vendors) = std::fs::read_dir(root) else {
        return;
    };
    for vendor in vendors.flatten() {
        let Ok(editions) = std::fs::read_dir(vendor.path()) else {
            continue;
        };
        for edition in editions.flatten() {
            if let Some(bin) = java_in_home(&edition.path()) {
                push(out, bin, source, false);
            }
            // Zulu 这类会多一层 zulu-21
            if let Ok(inner) = std::fs::read_dir(edition.path()) {
                for sub in inner.flatten() {
                    if let Some(bin) = java_in_home(&sub.path()) {
                        push(out, bin, source, false);
                    }
                }
            }
        }
    }
}

/// 启动器自己管的那份运行时放在 `<data>/jre/<组件>`，游戏目录下的 runtime 也算。
fn managed_roots(data_dir: &Path, game_dir: &Path) -> Vec<PathBuf> {
    let mut roots = vec![data_dir.join("jre")];
    let runtime = game_dir.join("runtime");
    if runtime.is_dir() {
        roots.push(runtime);
    }
    roots
}

fn walk_managed(root: &Path, out: &mut Vec<JavaInfo>) {
    let Ok(components) = std::fs::read_dir(root) else {
        return;
    };
    for component in components.flatten() {
        if let Some(bin) = java_in_home(&component.path()) {
            push(out, bin, "启动器自带", true);
            continue;
        }
        // runtime/<组件>/<平台>/<组件>/bin/java.exe
        if let Ok(platforms) = std::fs::read_dir(component.path()) {
            for platform in platforms.flatten() {
                if let Ok(stages) = std::fs::read_dir(platform.path()) {
                    for stage in stages.flatten() {
                        if let Some(bin) = java_in_home(&stage.path()) {
                            push(out, bin, "启动器自带", true);
                        }
                    }
                }
            }
        }
    }
}

pub fn scan(data_dir: &Path, game_dir: &Path, preferred: &str) -> Vec<JavaInfo> {
    let mut out: Vec<JavaInfo> = Vec::new();

    if !preferred.is_empty() {
        push(&mut out, PathBuf::from(preferred), "手动指定", false);
    }
    if let Ok(home) = std::env::var("JAVA_HOME") {
        if let Some(bin) = java_in_home(Path::new(&home)) {
            push(&mut out, bin, "JAVA_HOME", false);
        }
    }
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            let bin = dir.join("java.exe");
            if bin.is_file() {
                push(&mut out, bin, "系统 PATH", false);
                break;
            }
        }
    }
    for root in ["C:\\Program Files", "C:\\Program Files (x86)"] {
        walk_bins(Path::new(root), &mut out, "本机安装");
    }
    for root in managed_roots(data_dir, game_dir) {
        walk_managed(&root, &mut out);
    }

    out.sort_by(|a, b| b.major.cmp(&a.major).then_with(|| a.path.cmp(&b.path)));
    out
}

/// 要玩的那个版本该用哪份 Java：优先刚好够用的低版本，避免 8 版游戏跑在 25 上。
pub fn pick(list: &[JavaInfo], needed: i64) -> Option<JavaInfo> {
    let fits: Vec<&JavaInfo> = list.iter().filter(|j| j.major >= needed).collect();
    fits.iter()
        .min_by_key(|j| j.major)
        .map(|j| (*j).clone())
        .or_else(|| list.iter().max_by_key(|j| j.major).cloned())
}

/// 启动游戏用的那一份：1.16 及更早的启动器靠 `URLClassLoader` 直接反射进去，
/// 换成 Java 17 以上会当场 ClassCastException，所以这一档只认 8～16；
/// 一份都没有时返回 None，让上层去下一份对应版本的 JRE，而不是硬用新 Java。
pub fn pick_for(list: &[JavaInfo], needed: i64) -> Option<JavaInfo> {
    let fits: Vec<&JavaInfo> = if needed < 17 {
        list.iter().filter(|j| j.major >= needed && j.major <= 16).collect()
    } else {
        list.iter().filter(|j| j.major >= needed).collect()
    };
    fits.iter().min_by_key(|j| j.major).map(|j| (*j).clone())
}

fn major_of(component: &str) -> i64 {
    match component {
        "jre-legacy" => 8,
        "java-runtime-alpha" => 16,
        "java-runtime-beta" => 17,
        "java-runtime-gamma" => 17,
        "java-runtime-delta" => 21,
        "java-runtime-epsilon" => 21,
        "java-runtime-zulu" => 21,
        _ => 0,
    }
}

pub fn managed_path(data_dir: &Path, component: &str) -> PathBuf {
    data_dir.join("jre").join(component).join("bin").join("java.exe")
}

/// 缺 Java 时自己下一份；界面上的进度条就是这条任务。
pub async fn ensure(
    progress: Arc<Progress>,
    client: reqwest::Client,
    data_dir: PathBuf,
    needed: i64,
) -> Result<JavaInfo, String> {
    // 这里也得用「挑剔的那一版」：老版本要 8，本机只装了 21 时不能拿 21 顶上，
    // 否则会跳过下面的下载，最后还是抛 ClassCastException。
    if let Some(found) = pick_for(&scan(&data_dir, &data_dir.join(".minecraft"), ""), needed) {
        return Ok(found);
    }
    download(progress, client, data_dir, needed).await
}

/// 不管本机有没有，直接下一份：设置里的「重新补一份」走这里。
pub async fn download(
    progress: Arc<Progress>,
    client: reqwest::Client,
    data_dir: PathBuf,
    needed: i64,
) -> Result<JavaInfo, String> {
    let task = format!("java:{needed}");
    progress.begin(&task, &format!("准备 Java {needed}"));
    let result = install_runtime(&progress, &client, &data_dir, needed, &task).await;
    match &result {
        Ok(_) => progress.finish(&task),
        Err(_) => progress.fail(&task),
    }
    result
}

async fn install_runtime(
    progress: &Arc<Progress>,
    client: &reqwest::Client,
    data_dir: &Path,
    needed: i64,
    task: &str,
) -> Result<JavaInfo, String> {
    progress.phase(task, "查找合适的运行时");
    let manifest: serde_json::Value = client
        .get(RUNTIMES)
        .timeout(Duration::from_secs(25))
        .send()
        .await
        .map_err(|_| "连不上运行时服务器，检查网络后再试一次。".to_string())?
        .error_for_status()
        .map_err(|_| "运行时清单现在拿不到，过一会儿再试。".to_string())?
        .json()
        .await
        .map_err(|_| "运行时清单格式看不懂。".to_string())?;

    let (component, manifest_url, best) = choose_runtime(&manifest, needed).ok_or_else(|| {
        format!("运行时清单里还没有能跑 Java {needed} 的版本，过几天再来看看。")
    })?;

    progress.phase(task, &format!("下载 Java {best}"));
    let files: serde_json::Value = client
        .get(&manifest_url)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(|_| "运行时资料没连上".to_string())?
        .json()
        .await
        .map_err(|_| "运行时资料读不懂".to_string())?;

    let root = data_dir.join("jre").join(&component);
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(&root).map_err(|_| "建不出运行时目录".to_string())?;

    let files = files
        .get("files")
        .and_then(|v| v.as_object())
        .ok_or("运行时资料是空的")?;
    progress.total(task, files.len() as u64);
    let mut done = 0u64;
    let mut failed = 0u32;
    for (name, meta) in files {
        if progress.is_cancelled(task) {
            return Err("已停下".to_string());
        }
        let kind = meta.get("type").and_then(|v| v.as_str()).unwrap_or("file");
        let target = root.join(name.replace('/', "\\"));
        if kind == "directory" {
            let _ = std::fs::create_dir_all(&target);
            done += 1;
            progress.bump(task, 1);
            continue;
        }
        if let Some(parent) = target.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Some(url) = meta.pointer("/downloads/raw/url").and_then(|v| v.as_str()) {
            let dest = target.clone();
            let mut on_bytes = |_n: u64| {};
            if nl_net::download(client, url, &dest, &mut on_bytes).await.is_err() {
                failed += 1;
            }
        }
        done += 1;
        progress.bump(task, 1);
        progress.detail(task, &format!("运行时文件 {done}/{}", files.len()));
    }

    // 文件缺了还去 probe，只会得到一句「用不了」，不如先说清是哪一步没拿到。
    if failed > 0 {
        return Err(format!("运行时文件有 {failed} 个没下下来，检查网络后重试一次。"));
    }

    let java = managed_path(data_dir, &component);
    let (version, major) = probe(&java).ok_or("运行时装好了但用不了")?;
    if let Some(bin) = java.parent() {
        // 装好的这一份也注册进用户 PATH：别的启动器、命令行 `where java` 才扫得到。
        // 系统级 PATH 要管理员权限，这里只动当前用户那份，失败也不影响游戏启动。
        let _ = register_user_path(bin);
    }
    Ok(JavaInfo {
        path: java.to_string_lossy().to_string(),
        version,
        major,
        source: "启动器自带".to_string(),
        managed: true,
    })
}

/// 运行时清单真正长这样：顶层是平台（`windows-x64`），第二层才是组件（`jre-legacy`、`java-runtime-gamma`…），
/// 组件下面是一个版本数组。早先只认这一种形状，换成另一种就取不到地址；
/// 这里两种都收，免得哪天清单又换一层皮。
fn runtime_candidates(manifest: &serde_json::Value) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    let take = |out: &mut Vec<(String, String)>, component: &str, entries: &serde_json::Value| {
        let url = entries
            .get(0)
            .and_then(|e| e.pointer("/manifest/url"))
            .and_then(|v| v.as_str());
        if let Some(url) = url {
            out.push((component.to_string(), url.to_string()));
        }
    };
    if let Some(windows) = manifest.get("windows-x64").and_then(|v| v.as_object()) {
        for (component, entries) in windows {
            take(&mut out, component, entries);
        }
    }
    if let Some(all) = manifest.as_object() {
        for (component, platforms) in all {
            if let Some(entries) = platforms.get("windows-x64") {
                take(&mut out, component, entries);
            }
        }
    }
    out
}

fn choose_runtime(manifest: &serde_json::Value, needed: i64) -> Option<(String, String, i64)> {
    runtime_candidates(manifest)
        .into_iter()
        .map(|(component, url)| {
            let major = major_of(&component);
            (component, url, major)
        })
        // 刚好够用的那一档优先：要 17 就别硬塞 21，显存和兼容性都更稳。
        .filter(|(_, _, major)| *major >= needed.max(1))
        .min_by_key(|(_, _, major)| *major)
}

#[cfg(windows)]
fn register_user_path(bin: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let dir = bin.to_string_lossy().replace('\'', "''");
    let script = format!(
        "$d='{dir}'; $p=[Environment]::GetEnvironmentVariable('Path','User'); if ($null -eq $p) {{ $p='' }}; if (($p -split ';') -notcontains $d) {{ [Environment]::SetEnvironmentVariable('Path', ($p.TrimEnd(';') + ';' + $d), 'User') }}"
    );
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&out.stderr).to_string())
    }
}

#[cfg(not(windows))]
fn register_user_path(_bin: &Path) -> Result<(), String> {
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;

    fn java(major: i64) -> JavaInfo {
        JavaInfo {
            path: format!("C:\\jre\\{major}\\bin\\java.exe"),
            version: format!("{major}.0.1"),
            major,
            source: "测试".into(),
            managed: false,
        }
    }

    #[test]
    fn manifest_is_platform_then_component() {
        // Mojang 线上清单：顶层 windows-x64，第二层组件名，组件值才是版本数组。
        let live: serde_json::Value = serde_json::json!({
            "gamecore": { "java-runtime-delta": [{ "manifest": { "url": "https://x/gc.json" } }] },
            "windows-x64": {
                "java-runtime-gamma": [{ "manifest": { "url": "https://x/g.json" } }],
                "java-runtime-delta": [{ "manifest": { "url": "https://x/d.json" } }],
                "jre-legacy": [{ "manifest": { "url": "https://x/l.json" } }],
                "minecraft-java-exe": [{ "manifest": { "url": "https://x/exe.json" } }]
            },
            "mac-os": { "jre-legacy": [{ "manifest": { "url": "https://x/mac.json" } }] }
        });
        assert_eq!(choose_runtime(&live, 8).map(|c| c.2), Some(8));
        assert_eq!(choose_runtime(&live, 17).map(|c| c.2), Some(17));
        assert_eq!(
            choose_runtime(&live, 21).map(|c| c.0),
            Some("java-runtime-delta".to_string())
        );
        assert!(choose_runtime(&live, 25).is_none());
    }

    #[test]
    fn compat_shape_still_works() {
        let inverted: serde_json::Value = serde_json::json!({
            "jre-legacy": { "windows-x64": [{ "manifest": { "url": "https://x/l.json" } }] },
            "java-runtime-gamma": { "windows-x64": [{ "manifest": { "url": "https://x/g.json" } }] }
        });
        assert_eq!(choose_runtime(&inverted, 8).map(|c| c.2), Some(8));
        assert_eq!(choose_runtime(&inverted, 17).map(|c| c.2), Some(17));
        assert!(choose_runtime(&inverted, 21).is_none());
    }

    #[test]
    fn old_versions_refuse_the_new_jvm() {
        // 本机只有 21 时，要 8 的版本不能拿 21 顶上去跑（launchwrapper 会 ClassCastException）。
        assert!(pick_for(&[java(21), java(25)], 8).is_none());
        assert_eq!(pick_for(&[java(8), java(21)], 8).map(|j| j.major), Some(8));
        assert_eq!(pick_for(&[java(11), java(21)], 8).map(|j| j.major), Some(11));
        assert_eq!(pick_for(&[java(21), java(25)], 21).map(|j| j.major), Some(21));
    }
}