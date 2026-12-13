//! 插件系统：扫描 → 解析 `plugin.toml` → 前端注入 `index.js` → `init(host)` → 注册扩展点。
//!
//! 这里只管「磁盘上的插件是什么、能不能加载、坏了怎么收拾」，不用管界面长什么样。
//! 真正的注入与钩子调度在前端 `src/pluginRuntime.ts`：插件的 JS 必须跑在有 DOM 的页面里，
//! Rust 侧能做的只有读清单、算文件地址、写禁用标记与日志。
//!
//! 自愈的分工：前端捕获到某个环节的错误后调用 [`lumen_plugin_heal`]，这里负责
//! 「写禁用标记 → 记一条结构化日志 → 告诉前端该不该重启」，熔断窗口内不再重启，
//! 避免一个坏插件把启动器带进无限重启。

use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::Hub;

/// 允许声明的钩子。名字进白名单才算数，写错的钩子会被丢掉并在报告里说一声。
pub const HOOKS: [&str; 6] = [
    "app.startup",
    "app.routeChanged",
    "ui.themeChanged",
    "kernel.launchArgs",
    "kernel.afterLaunch",
    "kernel.gameExit",
];

/// 界面锚点。插件只能往这些位置挂东西，位置由启动器决定，插件不能自己造。
pub const MOUNTS: [&str; 9] = [
    "home.afterHero",
    "home.afterCards",
    "versions.afterList",
    "downloads.afterTabs",
    "settings.afterGeneral",
    "settings.afterGame",
    "settings.afterLook",
    "settings.afterAccount",
    "nav.footer",
];

const MANIFEST_FILE: &str = "plugin.toml";
const DISABLED_FILE: &str = ".disabled";
const LOG_FILE: &str = "plugin.log";
const HEAL_FILE: &str = "plugin-heal.json";
const LOG_LIMIT_BYTES: u64 = 512 * 1024;
/// 同一个插件在这么短的时间里再次出错，就认为它「重启也没救」，只记日志不再重启。
const FUSE_WINDOW_MS: u64 = 120_000;

#[derive(Debug, Deserialize)]
struct RawFile {
    plugin: RawMeta,
    #[serde(default)]
    extensions: RawExt,
}

#[derive(Debug, Deserialize)]
struct RawMeta {
    id: String,
    name: String,
    version: String,
    #[serde(default)]
    entry: Option<String>,
    #[serde(default)]
    author: Option<String>,
    #[serde(default)]
    description: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct RawExt {
    #[serde(default)]
    hooks: Vec<String>,
    #[serde(default)]
    ui: Vec<String>,
    #[serde(default)]
    services: Vec<String>,
}

/// 解析干净的插件清单：所有字段都过了一遍校验，前端拿到就能直接用。
#[derive(Debug, Clone)]
pub struct Manifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: Option<String>,
    pub description: Option<String>,
    pub entry: String,
    pub hooks: Vec<String>,
    pub ui: Vec<String>,
    pub services: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginView {
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: Option<String>,
    pub description: Option<String>,
    pub hooks: Vec<String>,
    pub ui: Vec<String>,
    pub services: Vec<String>,
    /// 入口脚本的地址；清单坏了的时候是空串。
    pub entry_url: String,
    pub css_url: Option<String>,
    pub enabled: bool,
    pub disabled_reason: Option<String>,
    pub heal_count: u32,
    /// 清单有问题但还没被禁用的插件，前端会只把它列出来、不去加载。
    pub broken: Option<String>,
    pub dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scene {
    pub plugins: Vec<PluginView>,
    pub hooks: Vec<String>,
    pub mounts: Vec<String>,
    pub log_path: String,
    /// 这次扫描刚禁用了插件，前端应提示并重启一次。
    pub restart_recommended: bool,
    /// 给人看的一句话总结（写进界面顶部）。
    pub report: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealResult {
    /// restart = 已经禁用，应该重启；fused = 熔断中，只记了日志；disabled = 标记已写好但不用重启。
    pub action: String,
    pub fused: bool,
    pub marker_ok: bool,
    pub count: u32,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub at: u64,
    pub plugin: String,
    pub kind: String,
    pub message: String,
    #[serde(default)]
    pub stack: Option<String>,
    #[serde(default)]
    pub fused: bool,
}

#[derive(Debug, Default, Deserialize, Serialize)]
struct HealState {
    #[serde(default)]
    counts: BTreeMap<String, HealCount>,
}

#[derive(Debug, Default, Deserialize, Serialize)]
struct HealCount {
    #[serde(default)]
    last: u64,
    #[serde(default)]
    count: u32,
}

pub fn plugins_root(data_dir: &Path) -> PathBuf {
    data_dir.join("plugins")
}

pub fn log_path(data_dir: &Path) -> PathBuf {
    data_dir.join(LOG_FILE)
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn valid_id(id: &str) -> bool {
    let id = id.trim();
    if id.is_empty() || id.len() > 64 || id == "." || id == ".." {
        return false;
    }
    id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '_' || c == '-')
}

/// 插件里的相对路径一律当字符串处理：不许带盘符、不许绝对路径、不许 `..`。
fn safe_rel(raw: &str) -> Option<String> {
    let text = raw.trim().replace('\\', "/");
    if text.is_empty() || text.len() > 240 || text.starts_with('/') || text.contains(':') {
        return None;
    }
    let mut stack: Vec<&str> = Vec::new();
    for piece in text.split('/') {
        match piece {
            "" | "." => continue,
            ".." => return None,
            other => stack.push(other),
        }
    }
    if stack.is_empty() {
        return None;
    }
    Some(stack.join("/"))
}

fn inside(dir: &Path, rel: &str) -> Option<PathBuf> {
    let rel = safe_rel(rel)?;
    let mut path = dir.to_path_buf();
    for piece in rel.split('/') {
        path.push(piece);
    }
    // 兜底：解析后必须还在插件目录里（防符号链接之类的花样）。
    let mut depth = 0i32;
    for comp in path.components() {
        match comp {
            Component::Normal(_) => depth += 1,
            Component::ParentDir => {
                depth -= 1;
                if depth < 0 {
                    return None;
                }
            }
            Component::RootDir | Component::Prefix(_) => {}
            Component::CurDir => {}
        }
    }
    Some(path)
}

/// 把本地文件变成前端能 import 的地址。Tauri 的 asset 协议要逐字节编码路径，
/// 中文和空格不编码就会 404。
fn asset_url(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    let mut out = String::from("http://asset.localhost/");
    for byte in text.as_bytes() {
        let ch = *byte as char;
        if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '~' | '/') {
            out.push(ch);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// 解析并校验清单。返回的 `Vec<String>` 是「不影响加载但值得说一句」的提示。
pub fn parse_manifest(dir: &Path) -> Result<(Manifest, Vec<String>), String> {
    parse_manifest_at(dir, true)
}

/// 从压缩包/仓库安装时用这个：外层目录名是仓库名（`xxx-main`），与清单 id 不必一致，
/// 装进 `plugins/<id>` 之后目录名自然就对上了。
pub fn parse_package(dir: &Path) -> Result<(Manifest, Vec<String>), String> {
    parse_manifest_at(dir, false)
}

fn parse_manifest_at(dir: &Path, strict_dir: bool) -> Result<(Manifest, Vec<String>), String> {
    let path = dir.join(MANIFEST_FILE);
    let raw = fs::read_to_string(&path).map_err(|e| format!("读不到 {MANIFEST_FILE}：{e}"))?;
    let parsed: RawFile = toml::from_str(&raw).map_err(|e| format!("{MANIFEST_FILE} 写得不对：{e}"))?;
    let mut notes: Vec<String> = Vec::new();

    let dir_id = dir
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default()
        .to_string();
    if !valid_id(&parsed.plugin.id) {
        return Err("id 只能用小写字母、数字、点、下划线、连字符，且不超过 64 个字符".to_string());
    }
    if strict_dir && parsed.plugin.id != dir_id {
        return Err(format!("id 是 {}，但文件夹叫 {dir_id}（两者必须一致）", parsed.plugin.id));
    }
    if parsed.plugin.name.trim().is_empty() {
        return Err("name 不能是空的".to_string());
    }
    if !parsed.plugin.version.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false) {
        return Err("version 得是像 1.0.0 这样的版本号".to_string());
    }

    let entry = parsed
        .plugin
        .entry
        .clone()
        .unwrap_or_else(|| "index.js".to_string());
    let entry_rel = safe_rel(&entry).ok_or_else(|| "entry 指向了插件目录之外".to_string())?;
    if !entry_rel.ends_with(".js") {
        return Err("entry 必须是 .js 文件".to_string());
    }
    let entry_path = dir.join(entry_rel.split('/').collect::<PathBuf>());
    if !entry_path.is_file() {
        return Err(format!("entry 指向的 {} 不存在", entry_rel));
    }

    let mut hooks = Vec::new();
    for hook in &parsed.extensions.hooks {
        let hook = hook.trim();
        if HOOKS.contains(&hook) {
            if !hooks.iter().any(|h: &String| h == hook) {
                hooks.push(hook.to_string());
            }
        } else {
            notes.push(format!("钩子 {hook} 不在扩展点表里，已忽略"));
        }
    }
    let mut ui = Vec::new();
    for mount in &parsed.extensions.ui {
        let mount = mount.trim();
        if MOUNTS.contains(&mount) {
            if !ui.iter().any(|m: &String| m == mount) {
                ui.push(mount.to_string());
            }
        } else {
            notes.push(format!("锚点 {mount} 不在扩展点表里，已忽略"));
        }
    }
    let mut services = Vec::new();
    for service in &parsed.extensions.services {
        let service = service.trim();
        let ok = !service.is_empty()
            && service.len() <= 48
            && service
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_');
        if ok {
            let name = service.to_lowercase();
            if !services.contains(&name) {
                services.push(name);
            }
        } else {
            notes.push(format!("服务名 {service} 不合法，已忽略"));
        }
    }

    Ok((
        Manifest {
            id: parsed.plugin.id,
            name: parsed.plugin.name.trim().to_string(),
            version: parsed.plugin.version.trim().to_string(),
            author: parsed.plugin.author.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()),
            description: parsed
                .plugin
                .description
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty()),
            entry: entry_rel,
            hooks,
            ui,
            services,
        },
        notes,
    ))
}

fn read_heal(data_dir: &Path) -> HealState {
    let path = data_dir.join(HEAL_FILE);
    fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<HealState>(&raw).ok())
        .unwrap_or_default()
}

fn write_heal(data_dir: &Path, state: &HealState) {
    let path = data_dir.join(HEAL_FILE);
    if let Ok(raw) = serde_json::to_string_pretty(state) {
        let _ = fs::write(path, raw);
    }
}

fn heal_count(data_dir: &Path, id: &str) -> u32 {
    read_heal(data_dir).counts.get(id).map(|c| c.count).unwrap_or(0)
}

fn fuse_tripped(data_dir: &Path, id: &str) -> bool {
    read_heal(data_dir)
        .counts
        .get(id)
        .map(|c| now_ms().saturating_sub(c.last) < FUSE_WINDOW_MS)
        .unwrap_or(false)
}

fn bump_heal(data_dir: &Path, id: &str) -> u32 {
    let mut state = read_heal(data_dir);
    let entry = state.counts.entry(id.to_string()).or_default();
    entry.last = now_ms();
    entry.count += 1;
    let count = entry.count;
    write_heal(data_dir, &state);
    count
}

/// 写一条结构化日志。日志是给人排查用的，写失败就算了，不能因为日志坏了再炸一次。
pub fn append_log(data_dir: &Path, entry: &LogEntry) {
    let path = log_path(data_dir);
    if let Ok(meta) = fs::metadata(&path) {
        if meta.len() > LOG_LIMIT_BYTES {
            let _ = fs::rename(&path, data_dir.join("plugin.log.1"));
        }
    }
    let line = serde_json::to_string(entry).unwrap_or_default();
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(file, "{line}");
    }
}

pub fn read_log(data_dir: &Path, limit: usize) -> Vec<LogEntry> {
    let mut lines: Vec<LogEntry> = fs::read_to_string(log_path(data_dir))
        .map(|raw| {
            raw.lines()
                .filter_map(|line| serde_json::from_str::<LogEntry>(line).ok())
                .collect()
        })
        .unwrap_or_default();
    let keep = limit.max(1);
    if lines.len() > keep {
        lines = lines.split_off(lines.len() - keep);
    }
    lines.reverse();
    lines
}

fn disabled_marker(dir: &Path) -> PathBuf {
    dir.join(DISABLED_FILE)
}

fn disabled_reason(dir: &Path) -> Option<String> {
    let raw = fs::read_to_string(disabled_marker(dir)).ok()?;
    let value: serde_json::Value = serde_json::from_str(&raw).ok()?;
    value
        .get("reason")
        .and_then(|v| v.as_str())
        .map(|v| v.to_string())
}

fn mark_disabled(dir: &Path, reason: &str) -> bool {
    let body = serde_json::json!({ "reason": reason, "at": now_ms() });
    fs::write(disabled_marker(dir), body.to_string()).is_ok()
}

fn clear_disabled(dir: &Path) -> Result<(), String> {
    match fs::remove_file(disabled_marker(dir)) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("解除禁用失败：{err}")),
    }
}

fn view_of(dir: &Path, manifest: &Manifest, enabled: bool, reason: Option<String>, heal: u32) -> PluginView {
    let entry_path = inside(dir, &manifest.entry).unwrap_or_else(|| dir.join("index.js"));
    let css = dir.join("ui.css");
    PluginView {
        id: manifest.id.clone(),
        name: manifest.name.clone(),
        version: manifest.version.clone(),
        author: manifest.author.clone(),
        description: manifest.description.clone(),
        hooks: manifest.hooks.clone(),
        ui: manifest.ui.clone(),
        services: manifest.services.clone(),
        entry_url: asset_url(&entry_path),
        css_url: if css.is_file() { Some(asset_url(&css)) } else { None },
        enabled,
        disabled_reason: reason,
        heal_count: heal,
        broken: None,
        dir: dir.to_string_lossy().to_string(),
    }
}

fn broken_view(dir: &Path, dir_name: &str, error: &str, enabled: bool, reason: Option<String>) -> PluginView {
    PluginView {
        id: dir_name.to_string(),
        name: dir_name.to_string(),
        version: "-".to_string(),
        author: None,
        description: None,
        hooks: Vec::new(),
        ui: Vec::new(),
        services: Vec::new(),
        entry_url: String::new(),
        css_url: None,
        enabled,
        disabled_reason: reason,
        heal_count: 0,
        broken: Some(error.to_string()),
        dir: dir.to_string_lossy().to_string(),
    }
}

pub fn scan(data_dir: &Path) -> Scene {
    let root = plugins_root(data_dir);
    let _ = fs::create_dir_all(&root);
    let mut plugins: Vec<PluginView> = Vec::new();
    let mut report: Vec<String> = Vec::new();
    let mut restart_recommended = false;

    let entries = match fs::read_dir(&root) {
        Ok(entries) => entries,
        Err(err) => {
            return Scene {
                plugins: Vec::new(),
                hooks: HOOKS.iter().map(|h| h.to_string()).collect(),
                mounts: MOUNTS.iter().map(|m| m.to_string()).collect(),
                log_path: log_path(data_dir).to_string_lossy().to_string(),
                restart_recommended: false,
                report: vec![format!("插件目录打不开：{err}")],
            };
        }
    };

    for entry in entries.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let dir_name = match entry.file_name().to_str() {
            Some(name) => name.to_string(),
            None => continue,
        };
        if dir_name.starts_with('.') || !valid_id(&dir_name) {
            continue;
        }

        let already_disabled = disabled_marker(&dir).is_file();
        let reason = disabled_reason(&dir);
        // 只是躺在 plugins 目录里的旧东西（比如早先格式的插件）：没有清单就当它不存在
        if !dir.join(MANIFEST_FILE).exists() {
            continue;
        }

        match parse_manifest(&dir) {
            Ok((manifest, notes)) => {
                for note in notes {
                    report.push(format!("{}：{note}", manifest.id));
                }
                let heal = heal_count(data_dir, &manifest.id);
                plugins.push(view_of(&dir, &manifest, !already_disabled, reason, heal));
            }
            Err(err) => {
                if already_disabled {
                    // 上一轮已经收拾过了，这一轮只把它摆出来，不再记日志、不再重启。
                    plugins.push(broken_view(&dir, &dir_name, &err, false, reason));
                    continue;
                }
                let fused = fuse_tripped(data_dir, &dir_name);
                let marked = mark_disabled(&dir, &format!("清单解析失败：{err}"));
                let count = bump_heal(data_dir, &dir_name);
                append_log(
                    data_dir,
                    &LogEntry {
                        at: now_ms(),
                        plugin: dir_name.clone(),
                        kind: "manifest".to_string(),
                        message: err.clone(),
                        stack: None,
                        fused,
                    },
                );
                report.push(format!("{dir_name}：清单解析失败，已禁用（第 {count} 次）"));
                if !fused {
                    restart_recommended = true;
                } else {
                    report.push(format!("{dir_name}：熔断中，这次只记日志不重启"));
                }
                let _ = marked;
                plugins.push(broken_view(&dir, &dir_name, &err, false, Some(format!("清单解析失败：{err}"))));
            }
        }
    }

    plugins.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    Scene {
        plugins,
        hooks: HOOKS.iter().map(|h| h.to_string()).collect(),
        mounts: MOUNTS.iter().map(|m| m.to_string()).collect(),
        log_path: log_path(data_dir).to_string_lossy().to_string(),
        restart_recommended,
        report,
    }
}

/// 刚装好的那一个插件：按 id 读一遍，给商店页回一份完整视图。
pub fn one(data_dir: &Path, id: &str) -> Result<PluginView, String> {
    let dir = plugin_dir(data_dir, id)?;
    let (manifest, _notes) = parse_manifest(&dir)?;
    let enabled = !disabled_marker(&dir).is_file();
    let reason = disabled_reason(&dir);
    let heal = heal_count(data_dir, &manifest.id);
    Ok(view_of(&dir, &manifest, enabled, reason, heal))
}

fn plugin_dir(data_dir: &Path, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err("插件编号不合法".to_string());
    }
    let dir = plugins_root(data_dir).join(id);
    if !dir.is_dir() {
        return Err(format!("找不到插件 {id}"));
    }
    Ok(dir)
}

fn hub_data(state: &State<'_, Arc<Hub>>) -> PathBuf {
    state.data_dir.clone()
}

#[tauri::command]
pub fn lumen_plugins_scan(state: State<'_, Arc<Hub>>) -> Result<Scene, String> {
    Ok(scan(&hub_data(&state)))
}

#[tauri::command]
pub fn lumen_plugin_set_enabled(state: State<'_, Arc<Hub>>, id: String, enabled: bool) -> Result<(), String> {
    let data = hub_data(&state);
    let dir = plugin_dir(&data, &id)?;
    if enabled {
        parse_manifest(&dir)?;
        clear_disabled(&dir)?;
        append_log(
            &data,
            &LogEntry {
                at: now_ms(),
                plugin: id,
                kind: "enable".to_string(),
                message: "手动重新启用".to_string(),
                stack: None,
                fused: false,
            },
        );
        Ok(())
    } else {
        mark_disabled(&dir, "手动停用");
        append_log(
            &data,
            &LogEntry {
                at: now_ms(),
                plugin: id,
                kind: "disable".to_string(),
                message: "手动停用".to_string(),
                stack: None,
                fused: false,
            },
        );
        Ok(())
    }
}

#[tauri::command]
pub fn lumen_plugin_remove(state: State<'_, Arc<Hub>>, id: String) -> Result<(), String> {
    let data = hub_data(&state);
    let dir = plugin_dir(&data, &id)?;
    fs::remove_dir_all(&dir).map_err(|e| format!("删不掉插件目录：{e}"))?;
    append_log(
        &data,
        &LogEntry {
            at: now_ms(),
            plugin: id,
            kind: "remove".to_string(),
            message: "插件已移除".to_string(),
            stack: None,
            fused: false,
        },
    );
    Ok(())
}

/// 入口脚本源码。前端优先直接 import asset 地址，失败时才走这里拿文本（blob 兜底）。
#[tauri::command]
pub fn lumen_plugin_source(state: State<'_, Arc<Hub>>, id: String) -> Result<String, String> {
    let data = hub_data(&state);
    let dir = plugin_dir(&data, &id)?;
    let (manifest, _) = parse_manifest(&dir)?;
    let path = inside(&dir, &manifest.entry).ok_or_else(|| "入口路径不合法".to_string())?;
    fs::read_to_string(&path).map_err(|e| format!("读不到入口脚本：{e}"))
}

#[tauri::command]
pub fn lumen_plugin_style(state: State<'_, Arc<Hub>>, id: String) -> Result<Option<String>, String> {
    let data = hub_data(&state);
    let dir = plugin_dir(&data, &id)?;
    let path = dir.join("ui.css");
    match fs::read_to_string(&path) {
        Ok(raw) if raw.len() <= 256 * 1024 => Ok(Some(raw)),
        Ok(_) => Ok(None),
        Err(_) => Ok(None),
    }
}

/// 自愈入口：前端任何一个环节出错都调这里。写标记 → 记日志 → 决定要不要重启。
#[tauri::command]
pub fn lumen_plugin_heal(
    state: State<'_, Arc<Hub>>,
    id: String,
    kind: String,
    message: String,
    stack: Option<String>,
) -> Result<HealResult, String> {
    let data = hub_data(&state);
    if !valid_id(&id) {
        return Err("插件编号不合法".to_string());
    }
    let dir = plugins_root(&data).join(&id);
    let fused = fuse_tripped(&data, &id);
    let marker_ok = if dir.is_dir() {
        mark_disabled(&dir, &format!("{kind} 失败：{message}"))
    } else {
        false
    };
    let count = bump_heal(&data, &id);
    append_log(
        &data,
        &LogEntry {
            at: now_ms(),
            plugin: id.clone(),
            kind: kind.clone(),
            message: message.clone(),
            stack,
            fused,
        },
    );

    let (action, text) = if fused {
        ("fused", format!("{id} 又出错了，两次太近，只记日志、不再重启（第 {count} 次）"))
    } else if marker_ok {
        ("restart", format!("{id} 在「{kind}」环节出错，已停用，正在重启启动器"))
    } else {
        ("disabled", format!("{id} 在「{kind}」环节出错，已停用（标记没写进去，下次启动可能还会加载）"))
    };
    Ok(HealResult {
        action: action.to_string(),
        fused,
        marker_ok,
        count,
        message: text,
    })
}

#[tauri::command]
pub fn lumen_plugin_log(state: State<'_, Arc<Hub>>, limit: Option<usize>) -> Vec<LogEntry> {
    read_log(&hub_data(&state), limit.unwrap_or(60))
}

#[tauri::command]
pub fn lumen_plugin_clear_log(state: State<'_, Arc<Hub>>) -> Result<(), String> {
    let path = log_path(&hub_data(&state));
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("清不掉日志：{err}")),
    }
}

/// 在插件目录里生成一套最小骨架；和 `cargo run --bin new-plugin` 用的是同一份模板。
#[tauri::command]
pub fn lumen_plugin_scaffold(
    state: State<'_, Arc<Hub>>,
    id: String,
    name: Option<String>,
) -> Result<String, String> {
    if !valid_id(&id) {
        return Err("插件编号只能用小写字母、数字、点和短横线".to_string());
    }
    let root = plugins_root(&hub_data(&state));
    let dir = root.join(&id);
    if dir.exists() {
        return Err(format!("已经有一个叫 {id} 的插件了"));
    }
    let label = name.unwrap_or_else(|| id.clone());
    let manifest = format!(
        "[plugin]\nid = \"{id}\"\nname = \"{label}\"\nversion = \"0.1.0\"\nentry = \"index.js\"\n\n[extensions]\nhooks = [\"app.startup\"]\nui = [\"home.afterCards\"]\nservices = []\n"
    );
    let script = [
        "export function init(host) {",
        "  host.log(\"init\", \"插件起来了：\" + host.id);",
        "  return {",
        "    hooks: {",
        "      \"app.startup\": async (payload, next) => next(),",
        "    },",
        "    ui: {",
        "      mount: () => {",
        "        const slot = host.getMountPoint(\"home.afterCards\");",
        "        if (!slot) return;",
        "        const card = document.createElement(\"div\");",
        "        card.className = \"set-card\";",
        "        card.style.marginTop = \"14px\";",
        "        card.textContent = \"这是新插件的骨架，接着改这一行就行\";",
        "        slot.appendChild(card);",
        "      },",
        "    },",
        "  };",
        "}",
        "",
    ]
    .join("\n");
    let css = "/* 这套样式只对这个插件生效 */\n";
    fs::create_dir_all(&dir).map_err(|e| format!("建不了插件目录：{e}"))?;
    fs::write(dir.join(MANIFEST_FILE), manifest).map_err(|e| format!("写不了 plugin.toml：{e}"))?;
    fs::write(dir.join("index.js"), script).map_err(|e| format!("写不了 index.js：{e}"))?;
    fs::write(dir.join("ui.css"), css.as_bytes()).map_err(|e| format!("写不了 ui.css：{e}"))?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
pub fn lumen_plugin_open_folder(state: State<'_, Arc<Hub>>, id: Option<String>) -> Result<(), String> {
    let data = hub_data(&state);
    let dir = match id {
        Some(id) => plugin_dir(&data, &id)?,
        None => {
            let root = plugins_root(&data);
            let _ = fs::create_dir_all(&root);
            root
        }
    };
    // 引号规则收在 shell::explorer_arg，见那里的注释。
    let _ = crate::shell::spawn_explorer(&crate::shell::open_arg(&dir));
    Ok(())
}

/// 自愈流程的重启动作单独做成一条命令：它自己绝不再触发自愈。
#[tauri::command]
pub fn lumen_app_restart(app: AppHandle) {
    let handle = app.clone();
    // 给前端 400ms 把「正在重启」的提示画出来，再真的重启。
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(400)).await;
        handle.restart();
    });
}

const SPEC_DOC: &str = include_str!("../../../PLUGIN_SPEC.md");
const EXTENSIONS_DOC: &str = include_str!("../../../EXTENSIONS.md");
const HOST_DTS: &str = include_str!("../../../plugins/host.d.ts");

/// 让用户挑一个文件夹；关掉对话框就是 None。
async fn pick_dir(title: &'static str) -> Result<Option<PathBuf>, String> {
    tauri::async_runtime::spawn_blocking(move || rfd::FileDialog::new().set_title(title).pick_folder())
        .await
        .map_err(|e| format!("选文件夹的时候出错了：{e}"))
}

/// 一个能直接加载的示例插件：拷到 plugins/<id>/ 就能被扫到。
fn example_files() -> Vec<(&'static str, String)> {
    let manifest = "[plugin]\nid = \"hello.example\"\nname = \"示例插件\"\nversion = \"0.1.0\"\nentry = \"index.js\"\ndescription = \"用来对着改的最小插件：一个钩子、一张主页卡\"\n\n[extensions]\nhooks = [\"app.startup\"]\nui = [\"home.afterCards\"]\nservices = []\n".to_string();
    let script = [
        "export function init(host) {",
        "  host.log(\"我是一个示例插件\");",
        "  return {",
        "    hooks: {",
        "      \"app.startup\": async (payload, next) => {",
        "        host.log(\"启动器起来了\");",
        "        return next();",
        "      },",
        "    },",
        "    ui: {",
        "      mount: () => {",
        "        const slot = host.getMountPoint(\"home.afterCards\");",
        "        if (!slot) return;",
        "        const card = document.createElement(\"div\");",
        "        card.className = \"set-card\";",
        "        card.style.marginTop = \"14px\";",
        "        card.innerHTML = \"<b>你好，这是示例插件</b><p style=\\\"margin:6px 0 0;color:var(--muted);font-size:13px\\\">改 index.js 里的这句话，再看主页。</p>\";",
        "        slot.appendChild(card);",
        "      },",
        "    },",
        "  };",
        "}",
        "",
    ]
    .join("\n");
    let css = "/* 示例插件的样式：注入后是全局的，类名带上插件前缀更稳妥 */\n.example-card { border-radius: 12px; }\n".to_string();
    let readme = "# 示例插件\n\n这个目录就是一份能直接加载的插件。\n\n1. 把这里的文件拷进启动器的 plugins/hello.example/ 目录，或者用插件页的「生成示例插件」。\n2. 回到主页，版本列表下面会多出一张卡。\n3. 改 index.js 里的字，重启启动器就生效。\n\n字段和扩展点见同目录下的 PLUGIN_SPEC.md。\n".to_string();
    vec![
        (MANIFEST_FILE, manifest),
        ("index.js", script),
        ("ui.css", css),
        ("README.md", readme),
    ]
}

fn write_example(root: &Path) -> Result<(), String> {
    fs::create_dir_all(root).map_err(|e| format!("建不了示例插件目录：{e}"))?;
    for (name, body) in example_files() {
        fs::write(root.join(name), body).map_err(|e| format!("写不了 {name}：{e}"))?;
    }
    Ok(())
}

/// 生成一个示例插件目录，返回写到的位置。
#[tauri::command]
pub async fn lumen_example_plugin(dir: Option<String>) -> Result<String, String> {
    let target = match dir.as_deref().map(str::trim).filter(|d| !d.is_empty()) {
        Some(d) => PathBuf::from(d),
        None => match pick_dir("选一个文件夹放示例插件").await? {
            Some(p) => p,
            None => return Ok(String::new()),
        },
    };
    let root = target.join("hello.example");
    write_example(&root)?;
    Ok(root.to_string_lossy().to_string())
}

/// 直接把示例装进本机插件目录，装完重新扫描就能看到。
#[tauri::command]
pub fn lumen_example_install(state: State<'_, Arc<Hub>>) -> Result<String, String> {
    let root = plugins_root(&hub_data(&state)).join("hello.example");
    write_example(&root)?;
    Ok("hello.example".to_string())
}

/// 把插件开发文档整份导出到指定目录，返回写到的位置。
#[tauri::command]
pub async fn lumen_export_docs(dir: Option<String>) -> Result<String, String> {
    let target = match dir.as_deref().map(str::trim).filter(|d| !d.is_empty()) {
        Some(d) => PathBuf::from(d),
        None => match pick_dir("选一个文件夹导出插件文档").await? {
            Some(p) => p,
            None => return Ok(String::new()),
        },
    };
    let root = target.join("novalink-plugin-docs");
    write_example(&root.join("examples").join("hello.example"))?;
    fs::write(root.join("PLUGIN_SPEC.md"), SPEC_DOC).map_err(|e| format!("写不了 PLUGIN_SPEC.md：{e}"))?;
    fs::write(root.join("EXTENSIONS.md"), EXTENSIONS_DOC)
        .map_err(|e| format!("写不了 EXTENSIONS.md：{e}"))?;
    fs::write(root.join("host.d.ts"), HOST_DTS).map_err(|e| format!("写不了 host.d.ts：{e}"))?;
    Ok(root.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nl-plugin-{name}-{}", now_ms()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_plugin(root: &Path, id: &str, toml: &str, entry: &str) -> PathBuf {
        let dir = root.join(id);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(MANIFEST_FILE), toml).unwrap();
        fs::write(dir.join("index.js"), entry).unwrap();
        dir
    }

    #[test]
    fn a_good_manifest_parses() {
        let root = temp_dir("good");
        let dir = write_plugin(
            &root,
            "demo.normal",
            r#"
[plugin]
id = "demo.normal"
name = "示例"
version = "1.0.0"
[extensions]
hooks = ["app.startup", "nope.hook"]
ui = ["home.afterCards", "nope.mount"]
services = ["Greeting"]
"#,
            "export async function init() { return {}; }",
        );
        let (manifest, notes) = parse_manifest(&dir).unwrap();
        assert_eq!(manifest.id, "demo.normal");
        assert_eq!(manifest.hooks, vec!["app.startup".to_string()]);
        assert_eq!(manifest.ui, vec!["home.afterCards".to_string()]);
        assert_eq!(manifest.services, vec!["greeting".to_string()]);
        assert_eq!(notes.len(), 2);
    }

    #[test]
    fn id_must_match_the_folder() {
        let root = temp_dir("mismatch");
        let dir = write_plugin(
            &root,
            "demo.a",
            "[plugin]\nid = \"demo.b\"\nname = \"x\"\nversion = \"1.0.0\"\n",
            "",
        );
        assert!(parse_manifest(&dir).unwrap_err().contains("文件夹叫 demo.a"));
    }

    #[test]
    fn a_package_from_a_zip_may_sit_in_a_repo_folder() {
        // 从 GitHub 下载的压缩包解出来是 <repo>-main/，这时只看清单本身，装进 plugins/<id> 再对齐目录名。
        let root = temp_dir("package");
        let dir = write_plugin(
            &root,
            "novalink-plugin-demo-main",
            "[plugin]\nid = \"demo.market\"\nname = \"x\"\nversion = \"1.0.0\"\n",
            "",
        );
        assert!(parse_manifest(&dir).is_err());
        let (manifest, _) = parse_package(&dir).expect("包里的清单应该能过");
        assert_eq!(manifest.id, "demo.market");
    }

    #[test]
    fn entry_cannot_escape_the_plugin() {
        let root = temp_dir("escape");
        let dir = write_plugin(
            &root,
            "demo.x",
            "[plugin]\nid = \"demo.x\"\nname = \"x\"\nversion = \"1.0.0\"\nentry = \"../evil.js\"\n",
            "",
        );
        assert!(parse_manifest(&dir).unwrap_err().contains("插件目录之外"));
    }

    #[test]
    fn a_broken_manifest_disables_the_plugin_once() {
        let root = temp_dir("broken");
        let data = root.clone();
        let plugins = plugins_root(&data);
        fs::create_dir_all(plugins.join("demo.bad")).unwrap();
        fs::write(plugins.join("demo.bad").join(MANIFEST_FILE), "这不是 TOML").unwrap();

        let first = scan(&data);
        assert!(first.restart_recommended);
        assert!(plugins.join("demo.bad").join(DISABLED_FILE).is_file());
        assert!(!read_log(&data, 10).is_empty());

        // 第二轮：已经带标记，就不该再记日志、也不该再要求重启。
        let second = scan(&data);
        assert!(!second.restart_recommended);
        assert_eq!(read_log(&data, 10).len(), 1);
    }

    #[test]
    fn healing_twice_in_a_row_trips_the_fuse() {
        let root = temp_dir("fuse");
        let data = root.clone();
        let dir = plugins_root(&data).join("demo.hot");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(MANIFEST_FILE), "[plugin]\nid = \"demo.hot\"\nname = \"x\"\nversion = \"1.0.0\"\n").unwrap();
        fs::write(dir.join("index.js"), "").unwrap();

        let count = bump_heal(&data, "demo.hot");
        assert_eq!(count, 1);
        assert!(fuse_tripped(&data, "demo.hot"));
    }
}
