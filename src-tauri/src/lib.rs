#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod account;
mod accounts;
mod auth;
mod files;
mod contents;
mod game;
mod gamedirs;
mod install;
mod java;
mod launch;
mod loaders;
mod logs;
mod mirrors;
pub mod modpack;
mod plugin;
mod plugin_market;
pub mod modrinth;
mod progress;
mod recorder;
mod update;
mod remote;
mod settings;
mod shell;
mod versions;
mod history;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::{AppHandle, Emitter, Manager, State};

use progress::{Progress, Task};

pub struct Hub {
    pub(crate) data_dir: PathBuf,
    pub(crate) progress: Arc<Progress>,
    pub(crate) settings: Mutex<settings::Settings>,
    played: Mutex<Map<String, Value>>,
    running: Arc<Mutex<Option<game::Running>>>,
    last_crash: Arc<Mutex<Option<game::Crash>>>,
}

impl Hub {
    pub(crate) fn game_dir(&self) -> PathBuf {
        self.settings.lock().unwrap().game_dir.clone().into()
    }

    fn remember_played(&self, id: &str) {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        {
            let mut played = self.played.lock().unwrap();
            played.insert(id.to_string(), Value::from(now));
            let path = self.data_dir.join("played.json");
            let _ = std::fs::create_dir_all(&self.data_dir);
            if let Ok(text) = serde_json::to_string_pretty(&Value::Object(played.clone())) {
                let _ = std::fs::write(path, text);
            }
        }
    }
}

fn hub_of(state: &State<'_, Arc<Hub>>) -> Arc<Hub> {
    Arc::clone(state.inner())
}

/// 下载线程：0 是自动（按文件大小自己切片），其余按设置夹在 1–512。
fn threads_limit(settings: &settings::Settings) -> Option<usize> {
    match settings.download_threads {
        0 => None,
        n => Some(n.clamp(1, 512) as usize),
    }
}

/// 插件自带界面里不许碰账号。凭证只要被读走一次，用户是看不出来的，
/// 所以这里按窗口名直接拒绝，而不是等插件自己守规矩。
fn from_plugin(window: &tauri::WebviewWindow) -> bool {
    window.label().starts_with("plugin-")
}

/// 每次进界面、每次启动游戏都会走这条：本机的 Java 现场扫一遍，
/// 删掉的、新装的都能立刻反映出来。
async fn scan_java(hub: &Arc<Hub>) -> Result<Vec<java::JavaInfo>, String> {
    let current = hub.settings.lock().unwrap().clone();
    let data = hub.data_dir.clone();
    let game = PathBuf::from(&current.game_dir);
    let preferred = current.java_path.clone().unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || java::scan(&data, &game, &preferred))
        .await
        .map_err(|e| format!("找 Java 的时候出错了：{e}"))
}

async fn build_env(hub: Arc<Hub>) -> Result<settings::Env, String> {
    let mut current = hub.settings.lock().unwrap().clone();
    // 老设置可能没有目录列表：先补齐，再按补齐后的样子算界面要显示的每一项
    gamedirs::reconcile(&mut current);
    let root = gamedirs::game_root(&current);
    let game_dirs = current
        .game_dirs
        .iter()
        .map(|p| gamedirs::info(std::path::Path::new(p), &root))
        .collect();
    let javas = scan_java(&hub).await?;
    let chosen = if current.java_mode == "path" {
        current
            .java_path
            .clone()
            .and_then(|p| javas.iter().find(|j| j.path == p).cloned())
    } else {
        java::pick(&javas, 21)
    };
    Ok(settings::Env {
        game_dir: root.to_string_lossy().to_string(),
        game_dirs,
        isolated_default: current.isolated_default,
        isolated_versions: current.isolated_versions.clone(),
        shared_versions: current.shared_versions.clone(),
        java_mode: current.java_mode,
        java_path: chosen.as_ref().map(|j| j.path.clone()),
        java_version: chosen.as_ref().map(|j| j.version.clone()),
        username: current.username,
        javas,
        last_version: current.last_version,
        ms_client_id: current.ms_client_id,
        account: accounts::current(&hub.data_dir),
        appearance: settings::tidy_appearance(current.appearance),
        music: current.music,
        version: update::VERSION.to_string(),
        update_channel: current.update_channel,
        auto_check_update: current.auto_check_update,
        last_seen_version: current.last_seen_version,
        ask_download_dir: current.ask_download_dir,
        music_autoplay: current.music_autoplay,
        memory_auto: current.memory_auto,
        memory_mb: current.memory_mb,
        download_threads: current.download_threads,
    })
}

/// 改主题 / 强调色 / 背景。背景文件不在就退回纯色（判断在 tidy_appearance 里）。
#[tauri::command]
fn lumen_appearance(
    state: State<'_, Arc<Hub>>,
    theme: Option<String>,
    accent: Option<String>,
    bg_kind: Option<String>,
    bg_path: Option<String>,
    bg_dim: Option<u8>,
) -> Result<settings::Appearance, String> {
    let hub = state.inner().clone();
    let mut current = hub.settings.lock().unwrap().clone();
    if let Some(theme) = theme {
        current.appearance.theme = theme;
    }
    if let Some(accent) = accent {
        current.appearance.accent = accent;
    }
    if let Some(kind) = bg_kind {
        current.appearance.bg_kind = kind;
    }
    if let Some(path) = bg_path {
        current.appearance.bg_path = path;
    }
    if let Some(dim) = bg_dim {
        current.appearance.bg_dim = dim;
    }
    current.appearance = settings::tidy_appearance(current.appearance.clone());
    settings::save(&hub.data_dir, &current)?;
    *hub.settings.lock().unwrap() = current.clone();
    Ok(current.appearance)
}

/// 覆盖背景音乐播放列表（路径已经在数据目录 media 下）。
#[tauri::command]
fn lumen_music(state: State<'_, Arc<Hub>>, list: Vec<settings::Track>) -> Result<Vec<settings::Track>, String> {
    let hub = state.inner().clone();
    let mut current = hub.settings.lock().unwrap().clone();
    current.music = list
        .into_iter()
        .filter(|t| std::path::Path::new(&t.path).is_file())
        .collect();
    settings::save(&hub.data_dir, &current)?;
    *hub.settings.lock().unwrap() = current.clone();
    Ok(current.music)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowState {
    maximized: bool,
}

#[tauri::command]
fn window_action(app: AppHandle, action: String) -> Result<WindowState, String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "窗口还没准备好".to_string())?;
    match action.as_str() {
        "min" => {
            win.minimize().map_err(|e| format!("没能最小化：{e}"))?;
        }
        "close" => {
            let _ = win.close();
        }
        "max" => {
            let maximized = win.is_maximized().unwrap_or(false);
            if maximized {
                win.unmaximize().map_err(|e| format!("没能恢复窗口：{e}"))?;
                let _ = win.set_size(tauri::LogicalSize::new(1180.0, 780.0));
                let _ = win.center();
            } else {
                win.maximize().map_err(|e| format!("没能最大化：{e}"))?;
            }
            return Ok(WindowState {
                maximized: win.is_maximized().unwrap_or(!maximized),
            });
        }
        _ => return Err("不认识的窗口动作".into()),
    }
    Ok(WindowState {
        maximized: win.is_maximized().unwrap_or(false),
    })
}

#[tauri::command]
async fn lumen_env(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<Hub>>,
) -> Result<settings::Env, String> {
    let mut env = build_env(hub_of(&state)).await?;
    // 插件界面拿这份环境是为了知道自己能不能用，账号凭证跟它无关
    if from_plugin(&window) {
        env.account = None;
        env.username = String::new();
        env.ms_client_id = String::new();
        env.music = Vec::new();
    }
    Ok(env)
}

/// 补一份 Java：设置里的「补一份 Java」和启动时缺 Java 都走这里。
/// 下载、解包、登记进用户 PATH 都在这条路径上，进度页能看见这一条。
#[tauri::command]
async fn lumen_java_ensure(
    state: State<'_, Arc<Hub>>,
    needed: Option<i64>,
    force: Option<bool>,
) -> Result<java::JavaInfo, String> {
    let hub = hub_of(&state);
    let need = needed.unwrap_or(21).clamp(8, 25);
    let progress = Arc::clone(&hub.progress);
    let client = install::http();
    let data = hub.data_dir.clone();
    if force.unwrap_or(false) {
        java::download(progress, client, data, need).await
    } else {
        java::ensure(progress, client, data, need).await
    }
}

#[tauri::command]
async fn lumen_java_scan(state: State<'_, Arc<Hub>>) -> Result<Vec<java::JavaInfo>, String> {
    scan_java(&hub_of(&state)).await
}

#[tauri::command]
async fn lumen_java_mode(
    state: State<'_, Arc<Hub>>,
    mode: String,
    path: Option<String>,
) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let mut current = hub.settings.lock().unwrap().clone();
    if mode != "auto" && mode != "path" {
        return Err("只支持自动挑或者指定一份".into());
    }
    current.java_mode = mode;
    if let Some(p) = path.filter(|p| !p.trim().is_empty()) {
        current.java_path = Some(p);
    }
    settings::save(&hub.data_dir, &current)?;
    *hub.settings.lock().unwrap() = current;
    build_env(hub).await
}

#[tauri::command]
async fn lumen_pick_java(state: State<'_, Arc<Hub>>) -> Result<Option<settings::Env>, String> {
    let hub = hub_of(&state);
    let picked = tauri::async_runtime::spawn_blocking(|| {
        rfd::FileDialog::new()
            .set_title("选一份 java.exe")
            .add_filter("Java 运行环境", &["exe"])
            .pick_file()
    })
    .await
    .map_err(|e| format!("选文件的时候出错了：{e}"))?;

    let Some(path) = picked else {
        return Ok(None);
    };
    let mut current = hub.settings.lock().unwrap().clone();
    current.java_path = Some(path.to_string_lossy().to_string());
    current.java_mode = "path".into();
    settings::save(&hub.data_dir, &current)?;
    *hub.settings.lock().unwrap() = current;
    Ok(Some(build_env(hub).await?))
}

#[tauri::command]
async fn lumen_set_username(state: State<'_, Arc<Hub>>, name: String) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let cleaned = name.trim().to_string();
    if cleaned.is_empty() || cleaned.chars().count() > 16 {
        return Err("名字要在 1 到 16 个字符之间".into());
    }
    let mut current = hub.settings.lock().unwrap().clone();
    current.username = cleaned;
    settings::save(&hub.data_dir, &current)?;
    *hub.settings.lock().unwrap() = current;
    build_env(hub).await
}

#[tauri::command]
async fn lumen_versions(state: State<'_, Arc<Hub>>) -> Result<Vec<versions::GameVersion>, String> {
    let hub = hub_of(&state);
    let game = hub.game_dir();
    let played = hub.played.lock().unwrap().clone();
    let list = tauri::async_runtime::spawn_blocking(move || versions::scan(&game, &played))
        .await
        .map_err(|e| format!("读版本列表出错了：{e}"))?;
    Ok(list)
}

/// 依赖与资源各存一份、被所有版本共用，所以「一共占了多少磁盘」得单独算。
#[tauri::command]
async fn lumen_disk(state: State<'_, Arc<Hub>>) -> Result<f64, String> {
    let game = hub_of(&state).game_dir();
    tauri::async_runtime::spawn_blocking(move || versions::disk_mb(&game))
        .await
        .map_err(|e| format!("算磁盘占用出错了：{e}"))
}

#[tauri::command]
async fn lumen_remote(state: State<'_, Arc<Hub>>) -> Result<Vec<remote::RemoteVersion>, String> {
    let hub = hub_of(&state);
    let dir = hub.data_dir.clone();
    let client = install::http();
    remote::list(&client, &dir).await
}

/* ---------------- 多份游戏目录 / 版本隔离 ---------------- */

/// 导入动画的进度：界面只拿它来画那几条会动的步骤。
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GameDirProgress {
    phase: String,
    label: String,
    done: u64,
    total: u64,
}

fn game_dir_progress(app: &AppHandle, phase: &str, label: &str, done: u64, total: u64) {
    let _ = app.emit(
        "game-dir://progress",
        GameDirProgress {
            phase: phase.to_string(),
            label: label.to_string(),
            done,
            total,
        },
    );
}

/// 用户从对话框拿到的通常是绝对路径；手打进来的相对路径按进程目录补全。
fn absolute_dir(text: &str) -> Option<PathBuf> {
    let raw = text.trim();
    if raw.is_empty() {
        return None;
    }
    let path = PathBuf::from(raw);
    if path.is_absolute() {
        Some(path)
    } else {
        std::env::current_dir().ok().map(|cwd| cwd.join(&path))
    }
}

/// 一个版本的内容该放在根目录还是它自己的版本目录。
fn contents_scope(hub: &Arc<Hub>, id: Option<&str>) -> (PathBuf, bool) {
    let current = hub.settings.lock().unwrap();
    let root = gamedirs::game_root(&current);
    let isolated = id
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(|v| settings::version_isolated(&current, v))
        .unwrap_or(false);
    (root, isolated)
}

/// assets/indexes 的文件数：给导入时的「检查资源」一个真实的总量。
fn asset_index_count(dir: &std::path::Path) -> usize {
    std::fs::read_dir(dir.join("assets").join("indexes"))
        .map(|entries| {
            entries
                .flatten()
                .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
                .count()
        })
        .unwrap_or(0)
}

/// 隔离的版本先把四个内容目录建好，玩家第一次打开界面就能往里放东西。
fn prepare_isolated_dirs(game: &std::path::Path, settings: &settings::Settings, id: &str) {
    if !settings::version_isolated(settings, id) {
        return;
    }
    let dir = gamedirs::version_dir(game, id);
    for name in ["mods", "resourcepacks", "shaderpacks", "saves"] {
        let _ = std::fs::create_dir_all(dir.join(name));
    }
}

#[tauri::command]
fn lumen_game_dirs(state: State<'_, Arc<Hub>>) -> Vec<gamedirs::GameDirInfo> {
    let hub = hub_of(&state);
    let mut snapshot = hub.settings.lock().unwrap().clone();
    gamedirs::reconcile(&mut snapshot);
    let root = gamedirs::game_root(&snapshot);
    snapshot
        .game_dirs
        .iter()
        .map(|p| gamedirs::info(std::path::Path::new(p), &root))
        .collect()
}

#[tauri::command]
fn lumen_pick_game_dir() -> Result<Option<String>, String> {
    let picked = rfd::FileDialog::new()
        .set_title("选一个 .minecraft 文件夹")
        .pick_folder();
    Ok(picked.map(|path| path.to_string_lossy().to_string()))
}

/// 导入一份别的 .minecraft：登记、切成当前，过程按步骤报给界面。
#[tauri::command]
async fn lumen_import_game_dir(
    app: AppHandle,
    state: State<'_, Arc<Hub>>,
    path: String,
) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let dir = absolute_dir(&path)
        .filter(|p| p.is_dir())
        .ok_or_else(|| "这个文件夹找不到了。".to_string())?;

    let named_like_mc = dir
        .file_name()
        .map(|name| name.to_string_lossy().eq_ignore_ascii_case(".minecraft"))
        .unwrap_or(false);
    let looks_right = dir.join("versions").is_dir()
        || dir.join("launcher_profiles.json").is_file()
        || dir.join("launcher_profiles_microsoft_store.json").is_file()
        || named_like_mc;
    if !looks_right {
        return Err("这个文件夹看起来不是 .minecraft，里面没有 versions 目录。".to_string());
    }

    // 一条条报出来：从点完对话框到界面更新之间，得让人看见确实在干活
    game_dir_progress(&app, "reading", "正在打开这个文件夹", 0, 0);
    tokio::time::sleep(Duration::from_millis(140)).await;

    let versions = gamedirs::version_count(&dir) as u64;
    game_dir_progress(&app, "versions", "正在数有多少个版本", versions, versions);
    tokio::time::sleep(Duration::from_millis(140)).await;

    let assets = asset_index_count(&dir) as u64;
    game_dir_progress(&app, "assets", "正在检查资源文件", assets, assets);
    tokio::time::sleep(Duration::from_millis(140)).await;

    let label = if gamedirs::detect_isolated(&dir) {
        "看到这个文件夹是按版本分开存的"
    } else {
        "正在整理版本之间的共用文件"
    };
    game_dir_progress(&app, "isolation", label, 1, 1);
    tokio::time::sleep(Duration::from_millis(140)).await;

    let mut updated = hub.settings.lock().unwrap().clone();
    gamedirs::ensure_registered(&mut updated, &dir);
    updated.game_dir = dir.to_string_lossy().to_string();
    settings::save(&hub.data_dir, &updated)?;
    *hub.settings.lock().unwrap() = updated;

    game_dir_progress(&app, "done", "导入完成", 1, 1);
    build_env(hub).await
}

#[tauri::command]
async fn lumen_switch_game_dir(
    state: State<'_, Arc<Hub>>,
    path: String,
) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let dir = absolute_dir(&path)
        .filter(|p| p.is_dir())
        .ok_or_else(|| "这个文件夹找不到了。".to_string())?;
    let mut updated = hub.settings.lock().unwrap().clone();
    gamedirs::ensure_registered(&mut updated, &dir);
    updated.game_dir = dir.to_string_lossy().to_string();
    settings::save(&hub.data_dir, &updated)?;
    *hub.settings.lock().unwrap() = updated;
    build_env(hub).await
}

#[tauri::command]
async fn lumen_game_dir_remove(
    state: State<'_, Arc<Hub>>,
    path: String,
) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let dir = absolute_dir(&path).ok_or_else(|| "这个文件夹找不到了。".to_string())?;
    let mut updated = hub.settings.lock().unwrap().clone();
    let root = gamedirs::game_root(&updated);
    if gamedirs::same_path(&root, &dir) {
        return Err("当前正在用的文件夹不能移除。".to_string());
    }
    // 只是从列表里忘掉，磁盘上的东西一份都不动
    updated
        .game_dirs
        .retain(|p| !gamedirs::same_path(std::path::Path::new(p), &dir));
    if updated.game_dirs.is_empty() {
        updated
            .game_dirs
            .push(settings::default_game_dir().to_string_lossy().to_string());
    }
    settings::save(&hub.data_dir, &updated)?;
    *hub.settings.lock().unwrap() = updated;
    build_env(hub).await
}

/// id 为空 → 改「新建版本默认隔离」；有 id → 只改这一个版本。
#[tauri::command]
async fn lumen_version_isolation(
    state: State<'_, Arc<Hub>>,
    id: Option<String>,
    isolated: bool,
) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let mut updated = hub.settings.lock().unwrap().clone();
    match id.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()) {
        None => {
            updated.isolated_default = isolated;
            // 跟着默认走：逐版本的例外要清掉，否则改了默认也看不出变化
            updated.isolated_versions.clear();
            updated.shared_versions.clear();
        }
        Some(id) => {
            updated.isolated_versions.retain(|v| v != &id);
            updated.shared_versions.retain(|v| v != &id);
            if isolated {
                updated.isolated_versions.push(id);
            } else {
                updated.shared_versions.push(id);
            }
        }
    }
    settings::save(&hub.data_dir, &updated)?;
    *hub.settings.lock().unwrap() = updated;
    build_env(hub).await
}

/// 资源站下载选落点：隔离的版本默认落在它自己的目录里。
#[tauri::command]
async fn lumen_pick_dir(
    state: State<'_, Arc<Hub>>,
    kind: String,
    id: Option<String>,
) -> Result<Option<String>, String> {
    let folder = gamedirs::content_folder(&kind)?;
    let hub = hub_of(&state);
    let (root, isolated) = contents_scope(&hub, id.as_deref());
    let content = gamedirs::contents_root(&root, id.as_deref(), isolated);
    let wanted = content.join(folder);
    let start = if wanted.is_dir() {
        wanted
    } else if content.is_dir() {
        content
    } else if root.is_dir() {
        root
    } else {
        PathBuf::new()
    };

    let mut dialog = rfd::AsyncFileDialog::new().set_title("选择下载位置");
    if !start.as_os_str().is_empty() {
        dialog = dialog.set_directory(&start);
    }
    let picked = dialog.pick_folder().await;
    Ok(picked.map(|handle| handle.path().to_string_lossy().to_string()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct VersionInfo {
    detail: install::VersionDetail,
    description: String,
}

#[tauri::command]
async fn lumen_version_detail(state: State<'_, Arc<Hub>>, id: String) -> Result<VersionInfo, String> {
    let hub = hub_of(&state);
    let client = install::http();
    let list = remote::list(&client, &hub.data_dir.clone()).await?;
    let entry = list
        .into_iter()
        .find(|v| v.id == id)
        .ok_or_else(|| format!("清单里没有 {id} 这个版本"))?;
    let detail = install::detail(&client, &id, &entry.url).await?;
    let description = remote::describe(
        &id,
        &entry.kind,
        &entry.released,
        detail.java_major,
        detail.total_bytes,
    );
    Ok(VersionInfo { detail, description })
}

#[tauri::command]
async fn lumen_loaders(
    state: State<'_, Arc<Hub>>,
    id: String,
    #[allow(non_snake_case)] refresh: Option<bool>,
) -> Result<Vec<loaders::LoaderOption>, String> {
    let _ = hub_of(&state);
    let client = install::http();
    Ok(loaders::options(&client, &id, refresh.unwrap_or(false)).await)
}

#[tauri::command]
async fn lumen_fabric_api(
    state: State<'_, Arc<Hub>>,
    id: String,
    loader: String,
) -> Result<Vec<loaders::ApiVersion>, String> {
    let _ = hub_of(&state);
    let client = install::http();
    loaders::fabric_api(&client, &id, &loader).await
}

/// 装一个版本：原版 →（可选）模组加载器 →（可选）Fabric API，一条进度串到底。
#[tauri::command]
async fn lumen_install(
    app: tauri::AppHandle,
    state: State<'_, Arc<Hub>>,
    id: String,
    loader: Option<String>,
    loader_version: Option<String>,
    fabric_api: Option<String>,
    wanted_name: Option<String>,
) -> Result<(), String> {
    let hub = hub_of(&state);
    let client = install::http();
    let list = remote::list(&client, &hub.data_dir.clone()).await?;
    let entry = list
        .into_iter()
        .find(|v| v.id == id)
        .ok_or_else(|| format!("清单里没有 {id} 这个版本"))?;

    if let Some(label) = hub.progress.running_prefix(&format!("install:{}", entry.id)) {
        return Err(format!("{label} 还在进行，等它装完再点一次。"));
    }

    let game = hub.game_dir();
    // 安装是在后台跑的：先把「隔不隔离」的判断依据存一份，
    // 装到一半用户又改了设置，也不会让结果前后不一致。
    let snapshot = hub.settings.lock().unwrap().clone();
    let progress = Arc::clone(&hub.progress);
    let data = hub.data_dir.clone();

    let app2 = app.clone();
    tauri::async_runtime::spawn(async move {
        let app = app2;
        // 原版只是个中间产物：加载器合并出来的版本自带完整版本信息和自己的核心文件，
        // 装完把这次临时装上的原版收掉，列表里就只留用户真正要的那一个。
        let vanilla_dir = versions::version_dir(&game, &entry.id);
        let vanilla_new = !vanilla_dir.is_dir();

        if install::install(
            Arc::clone(&progress),
            client.clone(),
            game.clone(),
            entry.id.clone(),
            entry.url.clone(),
        )
        .await
        .is_err()
        {
            return;
        }

        // 只装原版也要把隔离目录备好；下面加载器那条分支可能半路 return
        prepare_isolated_dirs(&game, &snapshot, &entry.id);

        let Some(key) = loader.clone().filter(|k| k != "vanilla" && k != "none") else {
            return;
        };
        let version = match loader_version.clone().filter(|v| !v.is_empty()) {
            Some(v) => v,
            None => match loaders::options(&client, &entry.id, false)
                .await
                .into_iter()
                .find(|o| o.key == key)
                .and_then(|o| o.recommended)
            {
                Some(v) => v,
                None => return,
            },
        };

        let installed = if key == "fabric" || key == "quilt" {
            match loaders::merge_fabric_like(&client, &game, &entry.id, &key, &version).await {
                Ok((new_id, json)) => install::install_json(
                    Arc::clone(&progress),
                    client.clone(),
                    game.clone(),
                    new_id.clone(),
                    json,
                )
                .await
                .map(|_| new_id),
                Err(e) => Err(e),
            }
        } else {
            // Forge / NeoForge 走官方安装器，得先有一份能用的 Java
            let javas = java::scan(&data, &game, "");
            let Some(java) = java::pick(&javas, 8) else {
                return;
            };
            let prefix = if key == "neoforge" { "neoforge" } else { "forge" };
            let url = if prefix == "neoforge" {
                format!("https://maven.neoforged.net/releases/net/neoforged/neoforge/{version}/neoforge-{version}-installer.jar")
            } else {
                format!("https://maven.minecraftforge.net/net/minecraftforge/forge/{}-{version}/forge-{}-{version}-installer.jar", entry.id, entry.id)
            };
            loaders::install_via_installer(
                Arc::clone(&progress),
                client.clone(),
                game.clone(),
                PathBuf::from(java.path),
                url,
            )
            .await
        };

        let Ok(installed) = installed else { return };

        // 合并版自带完整版本信息与自己的核心文件，原版目录不必留着；
        // 只有「装之前不存在」时才删，用户本来就有原版的不能被我们抹掉。
        if vanilla_new && (key == "fabric" || key == "quilt") && installed != entry.id {
            let _ = std::fs::remove_dir_all(&vanilla_dir);
            // 进度条上的「完成」比清理早一步，界面刚才读到的列表里还留着原版，
            // 清理完再喊一声，让界面重读一次。
            let _ = app.emit("versions://changed", ());
        }
        if let Some(api) = fabric_api.filter(|v| !v.is_empty()) {
            // 隔离版本要把 Fabric API 放进它自己的 mods，不能落到根目录
            let isolated = settings::version_isolated(&snapshot, &installed);
            let content = gamedirs::contents_root(&game, Some(&installed), isolated);
            let _ = install_fabric_api(&client, &content, &entry.id, &key, &api).await;
        }
        // 用户在安装详情里写了名字，就把它当版本名
        let mut final_id = installed.clone();
        if let Some(name) = wanted_name.filter(|n| !n.trim().is_empty() && n.trim() != installed) {
            if let Ok(renamed) = versions::rename(&game, &installed, &name) {
                final_id = renamed;
            }
        }
        // 改名之后目录换了位置，隔离目录要在最终这个名字底下再确认一次
        prepare_isolated_dirs(&game, &snapshot, &final_id);
    });

    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DeviceStart {
    device_code: String,
    user_code: String,
    url: String,
    /// 带验证码的完整链接，前端优先用它，省掉用户手动输入
    verification_url_complete: Option<String>,
    expires_in: u64,
    interval: u64,
}

#[tauri::command]
async fn lumen_account(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<Hub>>,
) -> Result<Option<account::Account>, String> {
    if from_plugin(&window) {
        return Err("这一页用的是主界面的账号，插件里看不到。".to_string());
    }
    Ok(accounts::current(&hub_of(&state).data_dir))
}

#[tauri::command]
async fn lumen_login_offline(
    state: State<'_, Arc<Hub>>,
    name: String,
) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let account = auth::login_offline(&name).await?;
    accounts::add(&hub.data_dir, account.clone());
    // 离线名字只由离线登录和「改名」改：正版/LittleSkin 登录不该顺手把它改掉
    {
        let mut current = hub.settings.lock().unwrap();
        current.username = account.name.clone();
        settings::save(&hub.data_dir, &current)?;
    }
    build_env(hub).await
}

#[tauri::command]
async fn lumen_login_littleskin(
    state: State<'_, Arc<Hub>>,
    server: Option<String>,
    email: String,
    password: String,
) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let account =
        auth::login_littleskin(&server.unwrap_or_default(), &email, &password).await?;
    accounts::add(&hub.data_dir, account.clone());
    build_env(hub).await
}

#[tauri::command]
async fn lumen_login_ms_start(state: State<'_, Arc<Hub>>) -> Result<DeviceStart, String> {
    let hub = hub_of(&state);
    let client_id = hub.settings.lock().unwrap().ms_client_id.clone();
    let flow = auth::device_start(&client_id).await?;
    Ok(DeviceStart {
        device_code: flow.device_code,
        user_code: flow.user_code,
        url: flow.url,
        verification_url_complete: flow.verification_url_complete,
        expires_in: flow.expires_in,
        interval: flow.interval,
    })
}

#[tauri::command]
async fn lumen_login_ms_poll(
    state: State<'_, Arc<Hub>>,
    device_code: String,
) -> Result<Option<settings::Env>, String> {
    let hub = hub_of(&state);
    let client_id = hub.settings.lock().unwrap().ms_client_id.clone();
    let auth::PollOutcome { account, poll_hint } =
        auth::device_poll(&client_id, &device_code).await?;
    // 服务端要求放慢时只留个痕迹；这个命令的返回结构保持不变，
    // 前端仍按开始登录时拿到的间隔轮询。
    if let Some(hint) = poll_hint {
        eprintln!("[lumen] 正版登录轮询建议间隔 {hint} 秒");
    }
    let Some(account) = account else {
        return Ok(None);
    };
    accounts::add(&hub.data_dir, account.clone());
    build_env(hub).await.map(Some)
}

/// 用系统默认浏览器打开一个网页：只放行普通网页地址，
/// 免得设置里的内容把本机别的程序拉起来。
#[tauri::command]
fn lumen_open_web(url: String) -> Result<(), String> {
    let target = url.trim();
    let parsed = reqwest::Url::parse(target)
        .map_err(|_| "这个地址不像网页链接，检查一下再试。".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("只能打开网页链接，这段内容不是网页地址。".to_string());
    }
    open_in_browser(parsed.as_str())
}

/// `start` 是 cmd 的内建命令：第一个空引号占住标题位，
/// 链接整体加引号，带 & 或空格的地址才不会被 cmd 拆开。
fn open_in_browser(url: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("cmd")
        .raw_arg("/c start \"\"")
        .raw_arg(format!("\"{url}\""))
        .spawn()
        .map(|_| ())
        .map_err(|_| "没能打开浏览器，手动复制链接打开试试。".to_string())
}

#[tauri::command]
async fn lumen_logout(state: State<'_, Arc<Hub>>) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    // 只把「当前在用」的这个账号从列表里拿掉；旧那份单账号文件也一并清干净
    if let Some(me) = accounts::current(&hub.data_dir) {
        accounts::remove(&hub.data_dir, &me.id);
    }
    account::clear(&hub.data_dir)?;
    build_env(hub).await
}

/// 在启动器里开一个小窗口让用户登录微软账号。登录成功后那次跳转会被拦下来，
/// 授权码通过事件送回来，窗口自己关掉。
/* ---------------- 多账号 / 皮肤 / 本地媒体 ---------------- */

#[tauri::command]
fn lumen_accounts(
    window: tauri::WebviewWindow,
    state: State<'_, Arc<Hub>>,
) -> Result<Vec<account::Account>, String> {
    if from_plugin(&window) {
        return Err("账号列表属于主界面，插件里读不到。".to_string());
    }
    Ok(accounts::load_all(&hub_of(&state).data_dir).items)
}

#[tauri::command]
async fn lumen_account_add(state: State<'_, Arc<Hub>>, name: String) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let fresh = auth::login_offline(&name).await?;
    accounts::add(&hub.data_dir, fresh.clone());
    {
        // 加完就直接用它：离线名字跟着换，启动时用的就是它
        let mut current = hub.settings.lock().unwrap();
        current.username = fresh.name.clone();
        settings::save(&hub.data_dir, &current)?;
    }
    build_env(hub).await
}

/// 这个账号下的全部角色。第一次调用会顺带把缺的皮肤补查一次。
#[tauri::command]
async fn lumen_account_profiles(
    state: State<'_, Arc<Hub>>,
    id: String,
) -> Result<Vec<account::Profile>, String> {
    let hub = hub_of(&state);
    let found = accounts::load_all(&hub.data_dir)
        .items
        .into_iter()
        .find(|one| one.id == id)
        .ok_or_else(|| "这个账号不在了，刷新一下列表再试。".to_string())?;
    if found.profiles.len() <= 1 {
        return Ok(found.profiles);
    }
    let mut list = found.profiles.clone();
    // 一次最多补 8 个：多角色号不少，别为了一次点开就打一串请求
    for one in list.iter_mut().take(8) {
        if one.skin.is_some() {
            continue;
        }
        if let Ok(Some((data, slim))) = auth::profile_skin(&found.kind, "", &one.uuid).await {
            one.skin = Some(data);
            one.slim = slim;
        }
    }
    let saved = accounts::set_profiles(&hub.data_dir, &id, list.clone())?;
    let _ = saved;
    Ok(list)
}

/// 在这个账号下换一个角色：名字、皮肤、进游戏用的身份一起换。
#[tauri::command]
async fn lumen_account_pick(
    state: State<'_, Arc<Hub>>,
    id: String,
    uuid: String,
) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let picked = accounts::pick_profile(&hub.data_dir, &id, &uuid)?;
    if picked.kind != "offline" {
        // 换过来的角色如果还没皮肤，立刻去服务器拉一张；拉不到就先用默认的
        if picked.skin.is_none() {
            if let Ok(Some((data, slim))) =
                auth::profile_skin(&picked.kind, "", &picked.uuid).await
            {
                let _ = accounts::set_skin_data(&hub.data_dir, &picked.id, &data, Some(slim));
            }
        }
    }
    build_env(hub).await
}

#[tauri::command]
async fn lumen_account_switch(state: State<'_, Arc<Hub>>, id: String) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let picked = accounts::switch(&hub.data_dir, &id)
        .ok_or_else(|| "这个账号已经不在了，刷新一下列表再试。".to_string())?;
    if picked.kind == "offline" {
        let mut current = hub.settings.lock().unwrap();
        current.username = picked.name.clone();
        settings::save(&hub.data_dir, &current)?;
    } else {
        // 一换过来就先去服务器把这个人现在的皮肤拉下来：
        // 人物模型要和服务器一致，进游戏也一样（正版由官方发、外置登录由 authlib 取）。
        // 最多等 6 秒：网络慢也不该把「换账号」这一下拖住，界面先用原来那张顶着。
        let pulled = match tokio::time::timeout(
            std::time::Duration::from_secs(6),
            auth::refresh_skin(&picked),
        )
        .await
        {
            Ok(pulled) => pulled,
            Err(_) => auth::SkinPull {
                skin: None,
                note: Some("等皮肤服务器超时".to_string()),
            },
        };
        if let Some((data, slim)) = pulled.skin {
            let _ = accounts::set_skin_data(&hub.data_dir, &picked.id, &data, slim);
        }
        if let Some(note) = pulled.note {
            // 换账号本身已经成功了，这里只把「皮肤为什么没跟着变」记下来备查
            eprintln!("[lumen] 切到 {} 之后皮肤没同步：{}", picked.name, note);
        }
    }
    build_env(hub).await
}

/// 手动刷新当前（或指定）账号的皮肤：在别处换了皮肤、或者想让模型重新跟服务器对齐时用
#[tauri::command]
async fn lumen_account_refresh_skin(
    state: State<'_, Arc<Hub>>,
    id: Option<String>,
) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let target = match id {
        Some(id) => accounts::load_all(&hub.data_dir)
            .items
            .into_iter()
            .find(|a| a.id == id),
        None => accounts::current(&hub.data_dir),
    };
    let mut missed: Option<String> = None;
    if let Some(account) = target {
        if account.kind != "offline" {
            let pulled = auth::refresh_skin(&account).await;
            let found = pulled.skin.is_some();
            if let Some((data, slim)) = pulled.skin {
                let _ = accounts::set_skin_data(&hub.data_dir, &account.id, &data, slim);
            }
            if let Some(note) = pulled.note {
                eprintln!("[lumen] 刷新 {} 的皮肤没成功：{}", account.name, note);
                if !found {
                    missed = Some(note);
                }
            }
        }
    }
    let env = build_env(hub).await?;
    // 明确告诉界面这次没对上服务器（原因只留在日志里，界面只说人话）
    match missed {
        Some(_) => Err("这次没取到服务器上的皮肤，先用本地这张。".to_string()),
        None => Ok(env),
    }
}

#[tauri::command]
async fn lumen_account_rename(
    state: State<'_, Arc<Hub>>,
    id: String,
    name: String,
) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let renamed = accounts::rename(&hub.data_dir, &id, &name)?;
    if accounts::current(&hub.data_dir).map(|a| a.id) == Some(renamed.id.clone()) && renamed.kind == "offline" {
        let mut current = hub.settings.lock().unwrap();
        current.username = renamed.name.clone();
        settings::save(&hub.data_dir, &current)?;
    }
    build_env(hub).await
}

#[tauri::command]
async fn lumen_account_remove(state: State<'_, Arc<Hub>>, id: String) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    accounts::remove(&hub.data_dir, &id);
    build_env(hub).await
}

/// 给这个账号挑一张本地 PNG 当皮肤（离线账号也能用，只影响启动器里的样子）。
#[tauri::command]
async fn lumen_account_skin(state: State<'_, Arc<Hub>>, id: String) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let picked = files::pick_media(&hub.data_dir, "skin").await?;
    let Some(pick) = picked else {
        return Err("没有挑皮肤。".to_string());
    };
    accounts::set_skin_from_path(&hub.data_dir, &id, std::path::Path::new(&pick.path), None)?;
    build_env(hub).await
}

/// 把这张皮肤也传到微软去（只有正版账号能走这一步）。
#[tauri::command]
async fn lumen_account_upload_skin(state: State<'_, Arc<Hub>>, id: String) -> Result<(), String> {
    let hub = hub_of(&state);
    let me = accounts::load_all(&hub.data_dir)
        .items
        .into_iter()
        .find(|a| a.id == id)
        .ok_or_else(|| "这个账号已经不在了。".to_string())?;
    if me.kind != "microsoft" {
        return Err("只有正版账号能把皮肤传到微软。".to_string());
    }
    if me.access_token.trim().is_empty() {
        return Err("这次的登录凭据不在了，重新登录一次再传。".to_string());
    }
    let skin = me.skin.ok_or_else(|| "先给自己挑一张皮肤，再传到微软。".to_string())?;
    let png = decode_data_url(&skin).ok_or_else(|| "本地这张皮肤读不出来，重新挑一次。".to_string())?;
    auth::upload_skin(&me.access_token, &png, me.slim).await?;
    Ok(())
}

/// `data:image/png;base64,...` → 原始字节
fn decode_data_url(url: &str) -> Option<Vec<u8>> {
    use base64::Engine;
    let (_, payload) = url.split_once(',')?;
    base64::engine::general_purpose::STANDARD.decode(payload.trim()).ok()
}

#[tauri::command]
async fn lumen_pick_media(
    state: State<'_, Arc<Hub>>,
    kind: String,
) -> Result<Option<files::MediaPick>, String> {
    files::pick_media(&hub_of(&state).data_dir, &kind).await
}

#[tauri::command]
async fn lumen_pick_music(state: State<'_, Arc<Hub>>) -> Result<Vec<files::MediaPick>, String> {
    files::pick_media_many(&hub_of(&state).data_dir, "music").await
}

/* ---------------- 报错日志分析 ---------------- */

#[tauri::command]
fn lumen_log_report(state: State<'_, Arc<Hub>>, id: Option<String>) -> logs::LogReport {
    let hub = hub_of(&state);
    logs::analyze(&hub.game_dir(), id.as_deref())
}

#[tauri::command]
fn lumen_log_sources(state: State<'_, Arc<Hub>>, id: Option<String>) -> Vec<(String, String)> {
    let hub = hub_of(&state);
    logs::available_logs(&hub.game_dir(), id.as_deref())
}

/// 建登录窗口。`visible = false` 时它就是一块预热好的 WebView：
/// 窗口一出来微软那一页已经加载完了，点登录不用再盯着白屏等几秒。
fn build_login_window(app: &AppHandle, client_id: &str, visible: bool) -> Result<(), String> {
    let url = auth::authorize_url(client_id);
    let parsed = reqwest::Url::parse(&url).map_err(|_| "登录页地址不对。".to_string())?;
    let handle = app.clone();
    let win = tauri::WebviewWindowBuilder::new(app, "ms-login", tauri::WebviewUrl::External(parsed))
        .title("登录 Microsoft")
        .inner_size(520.0, 720.0)
        .min_inner_size(420.0, 560.0)
        .center()
        .visible(visible)
        .on_navigation(move |target| {
            // 登录完成时微软会跳到一个固定地址，那次跳转就是我们的收货点
            if !auth::is_redirect(target.as_str()) {
                return true;
            }
            let payload = match auth::code_from_redirect(target.as_str()) {
                Ok(code) => json!({ "code": code, "error": "" }),
                Err(message) => json!({ "code": "", "error": message }),
            };
            let _ = handle.emit("ms-login://code", payload);
            if let Some(win) = handle.get_webview_window("ms-login") {
                let _ = win.close();
            }
            false
        })
        .build()
        .map_err(|_| "没能打开登录窗口，重试一次看看。".to_string())?;

    // 用户自己把窗口关掉时也得有个回音，不然界面上那个按钮会一直转
    let closer = app.clone();
    win.on_window_event(move |event| {
        if let tauri::WindowEvent::Destroyed = event {
            let _ = closer.emit("ms-login://closed", ());
        }
    });
    Ok(())
}

#[tauri::command]
async fn lumen_login_window(app: AppHandle, state: State<'_, Arc<Hub>>) -> Result<(), String> {
    // 预热过就直接亮出来；没有就当场建一个
    if let Some(win) = app.get_webview_window("ms-login") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }
    let client_id = hub_of(&state).settings.lock().unwrap().ms_client_id.clone();
    build_login_window(&app, &client_id, true)
}

#[tauri::command]
fn lumen_login_window_close(app: AppHandle) {
    if let Some(win) = app.get_webview_window("ms-login") {
        let _ = win.close();
    }
}

/// 把登录窗口拿到的授权码换成登录状态。
#[tauri::command]
async fn lumen_login_code(state: State<'_, Arc<Hub>>, code: String) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let client_id = hub.settings.lock().unwrap().ms_client_id.clone();
    let account = auth::login_with_code(&client_id, &code).await?;
    accounts::add(&hub.data_dir, account.clone());
    build_env(hub).await
}

#[tauri::command]
async fn lumen_ms_client(state: State<'_, Arc<Hub>>, id: String) -> Result<(), String> {
    let hub = hub_of(&state);
    let mut current = hub.settings.lock().unwrap();
    current.ms_client_id = id.trim().to_string();
    settings::save(&hub.data_dir, &current)
}

#[tauri::command]
async fn lumen_set_last_version(state: State<'_, Arc<Hub>>, id: String) -> Result<(), String> {
    let hub = hub_of(&state);
    let mut current = hub.settings.lock().unwrap();
    current.last_version = Some(id);
    settings::save(&hub.data_dir, &current)
}

#[tauri::command]
async fn lumen_rename_version(
    state: State<'_, Arc<Hub>>,
    id: String,
    name: String,
) -> Result<String, String> {
    let hub = hub_of(&state);
    let game = hub.game_dir();
    let new_id = versions::rename(&game, &id, &name)?;
    let mut current = hub.settings.lock().unwrap();
    if current.last_version.as_deref() == Some(id.as_str()) {
        current.last_version = Some(new_id.clone());
        let _ = settings::save(&hub.data_dir, &current);
    }
    {
        let mut played = hub.played.lock().unwrap();
        if let Some(value) = played.remove(&id) {
            played.insert(new_id.clone(), value);
            let path = hub.data_dir.join("played.json");
            if let Ok(text) = serde_json::to_string_pretty(&Value::Object(played.clone())) {
                let _ = std::fs::write(path, text);
            }
        }
    }
    Ok(new_id)
}

#[tauri::command]
async fn lumen_clone_version(state: State<'_, Arc<Hub>>, id: String) -> Result<String, String> {
    let hub = hub_of(&state);
    let game = hub.game_dir();
    versions::clone_version(&game, &id)
}

async fn install_fabric_api(
    client: &reqwest::Client,
    content_root: &std::path::Path,
    mc: &str,
    loader: &str,
    version: &str,
) -> Result<(), String> {
    let list = loaders::fabric_api(client, mc, loader).await?;
    let Some(entry) = list.into_iter().find(|v| v.version == version) else {
        return Err("这个 Fabric API 版本现在拿不到".into());
    };
    let dir = content_root.join("mods");
    std::fs::create_dir_all(&dir).map_err(|_| "建不出 mods 目录".to_string())?;
    let dest = dir.join(format!("fabric-api-{version}.jar"));
    let mut on_bytes = |_n: u64| {};
    nl_net::download(client, &entry.url, &dest, &mut on_bytes).await.map(|_| ())
}

#[tauri::command]
async fn lumen_repair(state: State<'_, Arc<Hub>>, id: String) -> Result<(), String> {
    let hub = hub_of(&state);
    let game = hub.game_dir();
    let progress = Arc::clone(&hub.progress);
    let client = install::http();
    tauri::async_runtime::spawn(async move {
        let _ = install::repair(progress, client, game, id).await;
    });
    Ok(())
}

/// 插件钩子 kernel.launchArgs 算出来的启动补丁：多几个 JVM 参数、多几个游戏参数、多几个环境变量。
#[derive(Debug, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct LaunchPatch {
    #[serde(default)]
    jvm: Vec<String>,
    #[serde(default)]
    game: Vec<String>,
    #[serde(default)]
    env: std::collections::BTreeMap<String, String>,
}

/// 启动：先确定 Java（没有就下一份），再拉起客户端，最后把进程句柄留在启动器里。
#[tauri::command]
async fn lumen_launch(state: State<'_, Arc<Hub>>, id: String, patch: Option<LaunchPatch>) -> Result<(), String> {
    let hub = hub_of(&state);
    if hub.running.lock().unwrap().is_some() {
        return Err("已经有一个游戏在运行了".into());
    }
    let game = hub.game_dir();
    let isolated = {
        let current = hub.settings.lock().unwrap();
        settings::version_isolated(&current, &id)
    };
    // 内存分配：自动就按版本走默认值，自定义就换成用户填的那个数
    let memory = {
        let current = hub.settings.lock().unwrap();
        (current.memory_auto, current.memory_mb)
    };
    let json_path = versions::version_dir(&game, &id).join(format!("{id}.json"));
    let text = std::fs::read_to_string(&json_path)
        .map_err(|_| format!("{id} 的版本信息不见了，先重新安装"))?;
    let json: Value = serde_json::from_str(&text).map_err(|_| format!("{id} 的版本信息损坏了，先重新安装"))?;

    let needed = json
        .pointer("/javaVersion/majorVersion")
        .and_then(|v| v.as_u64())
        .unwrap_or(8) as i64;
    // 外置登录要挂 authlib-injector，游戏才会去 LittleSkin 取这个人当前的皮肤
    let authlib = match accounts::current(&hub.data_dir) {
        Some(a) if a.kind == "littleskin" => auth::ensure_authlib(&hub.data_dir)
            .await
            .map(|jar| (jar, auth::LITTLESKIN_SERVER.to_string())),
        _ => None,
    };
    let who = match accounts::current(&hub.data_dir) {
        Some(a) => launch::Identity {
            name: a.name,
            uuid: a.uuid,
            token: a.access_token,
            kind: a.kind,
            agent: authlib,
        },
        None => {
            let name = hub.settings.lock().unwrap().username.clone();
            launch::Identity {
                name: name.clone(),
                uuid: account::offline_uuid(&name),
                token: String::new(),
                kind: "offline".to_string(),
                agent: None,
            }
        }
    };
    let mode = hub.settings.lock().unwrap().java_mode.clone();
    let preferred = hub.settings.lock().unwrap().java_path.clone();
    let data = hub.data_dir.clone();
    let progress = Arc::clone(&hub.progress);
    let running = Arc::clone(&hub.running);
    *hub.last_crash.lock().unwrap() = None;
    let crash_for_task = Arc::clone(&hub.last_crash);
    hub.remember_played(&id);

    tauri::async_runtime::spawn(async move {
        let client = install::http();
        let found = match mode.as_str() {
            "path" => preferred
                .clone()
                .and_then(|p| std::path::Path::new(&p).is_file().then_some(p))
                .and_then(|p| {
                    java::scan(&data, &game, &p)
                        .into_iter()
                        .find(|j| j.path == p)
                        .map(|j| java::JavaInfo {
                            path: j.path,
                            version: j.version,
                            major: j.major,
                            source: j.source,
                            managed: j.managed,
                        })
                })
                .or_else(|| java::pick_for(&java::scan(&data, &game, ""), needed)),
            _ => java::pick_for(&java::scan(&data, &game, ""), needed),
        };

        let found = match found {
            Some(j) if j.major >= needed && (needed >= 17 || j.major <= 16) => j,
            _ => match java::ensure(Arc::clone(&progress), client, data.clone(), needed).await {
                Ok(j) => j,
                Err(e) => {
                    *crash_for_task.lock().unwrap() = Some(game::Crash {
                        kind: "缺少 Java".into(),
                        summary: e,
                        report: String::new(),
                    });
                    return;
                }
            },
        };

        // 手动指定了太新的 Java 时，游戏自己会抛一句看不懂的 ClassCastException；
        // 在这里先说清楚是哪一步不对。
        if needed < 17 && found.major > 16 {
            *crash_for_task.lock().unwrap() = Some(game::Crash {
                kind: "Java 版本不对".into(),
                summary: format!(
                    "这个版本要用 Java 8～16 跑，现在挑中的是 Java {}。去设置里换一份，或者把它交给自己挑。",
                    found.major
                ),
                report: String::new(),
            });
            return;
        }

        let mut plan = match launch::plan(
            &game,
            &id,
            &json,
            std::path::Path::new(&found.path),
            &who,
            isolated,
        ) {
            Ok(p) => p,
            Err(e) => {
                *crash_for_task.lock().unwrap() = Some(game::Crash {
                    kind: "启动参数不对".into(),
                    summary: e,
                    report: String::new(),
                });
                return;
            }
        };

        // 用户自己定了内存上限：替换掉默认那一对，别让两份 -Xmx 打架
        let (auto_memory, mb) = memory;
        if !auto_memory {
            plan.args.retain(|a| !a.starts_with("-Xmx") && !a.starts_with("-Xms"));
            plan.args.insert(0, format!("-Xmx{mb}M"));
            plan.args.insert(1, format!("-Xms{}M", (mb / 2).max(512)));
        }

        // 插件钩子 kernel.launchArgs 的结果由前端算好再传进来：插件的 JS 跑在页面里，
        // 只有那边能同步地把整条钩子链走完，这里只负责把补丁合并进计划。
        if let Some(patch) = patch {
            if !patch.jvm.is_empty() {
                // JVM 参数必须在主类之前，否则会被当成游戏参数。
                for (at, extra) in patch.jvm.into_iter().enumerate() {
                    plan.args.insert(at, extra);
                }
            }
            plan.args.extend(patch.game);
            plan.env.extend(patch.env);
        }
        let started = game::started_at();
        match launch::launch(progress, game.clone(), id.clone(), plan).await {
            Ok(child) => {
                *running.lock().unwrap() = Some(game::Running {
                    child,
                    version: id,
                    started,
                });
            }
            Err(e) => {
                // 用户自己按了停下，不是崩溃，别弹崩溃横幅
                if e.starts_with("已停下") {
                    return;
                }
                let crash = game::read_crash(&game, started).unwrap_or(game::Crash {
                    kind: "游戏没能起来".into(),
                    summary: e,
                    report: String::new(),
                });
                *crash_for_task.lock().unwrap() = Some(crash);
            }
        }
    });

    Ok(())
}

#[tauri::command]
fn lumen_game_state(state: State<'_, Arc<Hub>>) -> game::GameState {
    let hub = hub_of(&state);
    let game = hub.game_dir();
    let mut slot = hub.running.lock().unwrap();
    let mut current = game::state(&mut slot, &game, "");
    if !current.running {
        if let Some(crash) = hub.last_crash.lock().unwrap().clone() {
            current.crash = Some(crash);
            current.exited = true;
        }
    }
    current
}

#[tauri::command]
fn lumen_game_kill(state: State<'_, Arc<Hub>>) -> Result<(), String> {
    let hub = hub_of(&state);
    let mut slot = hub.running.lock().unwrap();
    game::kill(&mut slot)
}

#[tauri::command]
fn lumen_game_log(state: State<'_, Arc<Hub>>, id: String) -> String {
    let hub = hub_of(&state);
    game::log_tail(&game::crash_log_path(&hub.game_dir(), &id), 60)
}

#[tauri::command]
fn lumen_remove(
    state: State<'_, Arc<Hub>>,
    id: String,
    trash: Option<bool>,
) -> Result<(), String> {
    let hub = hub_of(&state);
    if hub.running.lock().unwrap().is_some() {
        return Err("游戏还在运行，先关掉再移除".into());
    }
    let dir = versions::version_dir(&hub.game_dir(), &id);
    if !dir.exists() {
        return Err(format!("{id} 已经不在列表里了"));
    }
    // 默认进回收站：删版本是件大事，留一条后悔的路；只有用户明确要求「彻底删除」才真抹掉。
    if trash.unwrap_or(true) {
        shell::to_recycle_bin(&dir)
    } else {
        std::fs::remove_dir_all(&dir).map_err(|e| format!("这个版本正被占用，关掉游戏再试：{e}"))
    }
}

#[tauri::command]
fn lumen_reveal(state: State<'_, Arc<Hub>>, id: Option<String>) -> Result<(), String> {
    let hub = hub_of(&state);
    let target = match id.as_deref() {
        Some(v) if !v.is_empty() => versions::version_dir(&hub.game_dir(), v),
        _ => hub.game_dir(),
    };
    std::fs::create_dir_all(&target).ok();
    let arg = if target.is_dir() {
        format!("/select,{}", target.to_string_lossy())
    } else {
        target.to_string_lossy().to_string()
    };
    std::process::Command::new("explorer")
        .arg(arg)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("打不开这个目录：{e}"))
}

#[tauri::command]
fn lumen_contents(
    state: State<'_, Arc<Hub>>,
    id: Option<String>,
) -> Result<contents::Contents, String> {
    let hub = hub_of(&state);
    let (root, isolated) = contents_scope(&hub, id.as_deref());
    Ok(contents::list(&root, id.as_deref(), isolated))
}

/// 挑文件、复制文件都可能卡住界面，所以整段丢到后台线程里做。
#[tauri::command]
async fn lumen_add_contents(
    state: State<'_, Arc<Hub>>,
    kind: String,
    id: Option<String>,
) -> Result<u32, String> {
    let hub = hub_of(&state);
    let (root, isolated) = contents_scope(&hub, id.as_deref());
    tauri::async_runtime::spawn_blocking(move || {
        contents::add(&root, &kind, id.as_deref(), isolated)
    })
    .await
    .map_err(|_| "搬文件的时候出了点状况，重试一次看看。".to_string())?
}

#[tauri::command]
fn lumen_remove_contents(
    state: State<'_, Arc<Hub>>,
    kind: String,
    names: Vec<String>,
    id: Option<String>,
) -> Result<u32, String> {
    let hub = hub_of(&state);
    let (root, isolated) = contents_scope(&hub, id.as_deref());
    contents::remove(&root, &kind, &names, id.as_deref(), isolated)
}

#[tauri::command]
fn lumen_reveal_contents(
    state: State<'_, Arc<Hub>>,
    kind: String,
    id: Option<String>,
) -> Result<(), String> {
    let hub = hub_of(&state);
    let (root, isolated) = contents_scope(&hub, id.as_deref());
    contents::reveal(&root, &kind, id.as_deref(), isolated)
}

/// 资源该落到哪个文件夹：按「当前版本 + 是否隔离」算出来的游戏目录，加上这一类资源自己的目录。
/// 顺手把目录建出来，免得用户第一次下载时又看见一个「文件夹不存在」。
#[tauri::command]
fn lumen_download_dir(
    state: State<'_, Arc<Hub>>,
    kind: String,
    id: Option<String>,
) -> Result<String, String> {
    let hub = hub_of(&state);
    let folder = modrinth::folder_of(&kind)?;
    let (root, isolated) = contents_scope(&hub, id.as_deref());
    let game = gamedirs::contents_root(&root, id.as_deref(), isolated);
    let dir = game.join(folder);
    std::fs::create_dir_all(&dir).map_err(|e| format!("建不出这个文件夹：{e}"))?;
    Ok(dir.to_string_lossy().to_string())
}

/// 下载前要不要先问一句「放哪儿」。
#[tauri::command]
async fn lumen_download_prefs(
    state: State<'_, Arc<Hub>>,
    ask: Option<bool>,
) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    if let Some(ask) = ask {
        let mut current = hub.settings.lock().unwrap();
        current.ask_download_dir = ask;
        let snapshot = current.clone();
        drop(current);
        settings::save(&hub.data_dir, &snapshot)?;
    }
    build_env(hub).await
}

/// 性能设置：内存与下载线程。改完立刻作用到下一次下载 / 下一次启动。
#[tauri::command]
async fn lumen_perf_prefs(
    state: State<'_, Arc<Hub>>,
    memory_auto: Option<bool>,
    memory_mb: Option<u32>,
    download_threads: Option<u32>,
) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    // 锁不能跨 .await：先改完、存好，再放出去（MutexGuard 不是 Send）
    let snapshot = {
        let mut current = hub.settings.lock().unwrap();
        if let Some(auto) = memory_auto {
            current.memory_auto = auto;
        }
        if let Some(mb) = memory_mb {
            current.memory_mb = mb.clamp(512, 65536);
        }
        if let Some(threads) = download_threads {
            current.download_threads = if threads == 0 { 0 } else { threads.clamp(1, 512) };
        }
        current.clone()
    };
    nl_net::set_max_parallel(threads_limit(&snapshot));
    settings::save(&hub.data_dir, &snapshot)?;
    build_env(hub).await
}

/// 启动时自动播背景音乐：默认开，用户可以在外观里关掉。
#[tauri::command]
async fn lumen_music_autoplay(
    state: State<'_, Arc<Hub>>,
    on: bool,
) -> Result<settings::Env, String> {
    let hub = hub_of(&state);
    let snapshot = {
        let mut current = hub.settings.lock().unwrap();
        current.music_autoplay = on;
        current.clone()
    };
    settings::save(&hub.data_dir, &snapshot)?;
    build_env(hub).await
}

/// 资源筛选里能选的全部游戏版本。启动器一打开就来取一次，缓存半天。
#[tauri::command]
async fn lumen_game_versions(
    state: State<'_, Arc<Hub>>,
) -> Result<Vec<modrinth::GameVersionOption>, String> {
    let data = state.data_dir.clone();
    Ok(modrinth::game_versions(&data).await)
}

#[tauri::command]
fn task_list(state: State<'_, Arc<Hub>>) -> Vec<Task> {
    hub_of(&state).progress.snapshot()
}

#[tauri::command]
fn task_cancel(state: State<'_, Arc<Hub>>, id: String) {
    hub_of(&state).progress.cancel(&id);
}

/* ------------------------------------------------------------------ */
/* 启动器自己的更新                                                    */
/* ------------------------------------------------------------------ */

/// 查一次更新。`force` 为真时忽略十分钟缓存（对应界面上那颗「立即检查」）。
#[tauri::command]
async fn lumen_update_check(
    state: State<'_, Arc<Hub>>,
    force: Option<bool>,
) -> Result<update::UpdateInfo, String> {
    let hub = hub_of(&state);
    let channel = hub.settings.lock().unwrap().update_channel.clone();
    Ok(update::check(&hub.data_dir, &channel, force.unwrap_or(false)).await)
}

#[tauri::command]
fn lumen_update_prefs(
    state: State<'_, Arc<Hub>>,
    channel: Option<String>,
    auto: Option<bool>,
) -> Result<UpdatePrefs, String> {
    let hub = hub_of(&state);
    let mut current = hub.settings.lock().unwrap().clone();
    if let Some(channel) = channel {
        if channel == "stable" || channel == "preview" {
            current.update_channel = channel;
        }
    }
    if let Some(auto) = auto {
        current.auto_check_update = auto;
    }
    settings::save(&hub.data_dir, &current)?;
    *hub.settings.lock().unwrap() = current.clone();
    Ok(UpdatePrefs {
        version: update::VERSION.to_string(),
        channel: current.update_channel,
        auto: current.auto_check_update,
        last_seen: current.last_seen_version,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdatePrefs {
    version: String,
    channel: String,
    auto: bool,
    last_seen: String,
}

/// 下载安装包：进度挂在底部那条任务条上，和其它安装任务共用一套。
#[tauri::command]
async fn lumen_update_download(
    app: AppHandle,
    state: State<'_, Arc<Hub>>,
    url: String,
    name: Option<String>,
    version: String,
    size: Option<u64>,
) -> Result<String, String> {
    let hub = hub_of(&state);
    let path = update::download(
        &app,
        &hub,
        &url,
        name.as_deref().unwrap_or(""),
        &version,
        size.unwrap_or(0),
    )
    .await?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn lumen_update_install(app: AppHandle, path: String) -> Result<(), String> {
    update::install(&app, std::path::Path::new(&path))
}

/// 记下「这个版本已经给用户看过了」，下次启动就不再弹欢迎/更新说明。
#[tauri::command]
fn lumen_welcome_done(state: State<'_, Arc<Hub>>, version: String) -> Result<(), String> {
    let hub = hub_of(&state);
    let mut current = hub.settings.lock().unwrap().clone();
    current.last_seen_version = version;
    settings::save(&hub.data_dir, &current)?;
    *hub.settings.lock().unwrap() = current;
    Ok(())
}

// ── 进度中心 / 游戏录制 ─────────────────────────────────────────────

#[tauri::command]
fn lumen_history(
    state: tauri::State<'_, Arc<Hub>>,
    offset: Option<usize>,
    limit: Option<usize>,
) -> history::HistoryPage {
    let hub = hub_of(&state);
    history::page(&hub.data_dir, offset.unwrap_or(0), limit.unwrap_or(40))
}

#[tauri::command]
fn lumen_history_clear(state: tauri::State<'_, Arc<Hub>>) -> Result<(), String> {
    let hub = hub_of(&state);
    history::clear(&hub.data_dir)
}

#[tauri::command]
fn history_note(
    state: tauri::State<'_, Arc<Hub>>,
    kind: String,
    title: String,
    detail: Option<String>,
    ok: Option<bool>,
    ms: Option<u64>,
) -> Result<(), String> {
    let hub = hub_of(&state);
    let at = history::now_ms();
    history::append(
        &hub.data_dir,
        &history::HistoryEvent {
            id: history::new_id(at),
            at,
            kind,
            title,
            detail: detail.unwrap_or_default(),
            ok,
            ms,
        },
    )
}

#[tauri::command]
async fn lumen_record_start(
    state: tauri::State<'_, Arc<Hub>>,
    settings: recorder::RecordSettings,
) -> Result<String, String> {
    recorder::start(hub_of(&state), settings).await
}

#[tauri::command]
async fn lumen_record_stop() -> Result<String, String> {
    recorder::stop().await
}

#[tauri::command]
fn lumen_record_state() -> recorder::RecState {
    recorder::state()
}

/// 这台电脑现在能录哪些声音。插件页要按它决定「系统声音 / 麦克风」能不能选。
#[tauri::command]
async fn lumen_record_devices(
    state: tauri::State<'_, Arc<Hub>>,
) -> Result<recorder::AudioDevices, String> {
    Ok(recorder::audio_devices(&hub_of(&state)).await)
}

/// 上次用的那套录制设置，插件页打开时先照着它画
#[tauri::command]
fn lumen_record_settings(state: tauri::State<'_, Arc<Hub>>) -> recorder::RecordSettings {
    recorder::load_settings(&hub_of(&state).data_dir)
}

#[tauri::command]
async fn lumen_record_pick_dir() -> Option<String> {
    rfd::AsyncFileDialog::new()
        .set_title("挑一个放录像的文件夹")
        .pick_folder()
        .await
        .map(|f| f.path().to_string_lossy().to_string())
}

pub fn run() {
    let builder = tauri::Builder::default();

    builder
        .setup(|app| {
            // 便携布局：配置和游戏目录默认都放在启动器旁边；
            // 从旧版升级上来的人会把 %APPDATA% 里的老目录整个搬过来。
            let legacy = app.path().app_data_dir().ok();
            let data_dir = settings::prepare_data_dir(legacy.as_deref());
            let _ = std::fs::create_dir_all(&data_dir);

            let loaded = settings::load(&data_dir);
            // 下载线程数在设置里改了要马上生效，所以启动时先按设置装一次
            nl_net::set_max_parallel(threads_limit(&loaded));
            let played: Map<String, Value> = std::fs::read_to_string(data_dir.join("played.json"))
                .ok()
                .and_then(|t| serde_json::from_str(&t).ok())
                .unwrap_or_default();

            let progress = Arc::new(Progress::new(app.handle().clone(), data_dir.clone()));
            let hub = Arc::new(Hub {
                data_dir,
                progress,
                settings: Mutex::new(loaded),
                played: Mutex::new(played),
                running: Arc::new(Mutex::new(None)),
                last_crash: Arc::new(Mutex::new(None)),
            });
            app.manage(hub.clone());

            // 背景图、背景音乐、皮肤都放在数据目录的 media 下，播放/显示走的是 asset 协议。
            // 配置文件里那条 scope 用的是 $APPDATA 模板，解析出来的目录不一定跟这里一致
            // （表现为资源请求一律 403、点了没反应），所以直接按真实目录放开。
            let media = files::media_dir(&hub.data_dir);
            let _ = std::fs::create_dir_all(&media);
            let _ = app.asset_protocol_scope().allow_directory(&media, true);

            // 插件的界面要能读到它自己那一份文件，但只放开插件目录这一层
            let plugin_root = plugin::plugins_root(&hub.data_dir);
            let _ = std::fs::create_dir_all(&plugin_root);
            let _ = app.asset_protocol_scope().allow_directory(&plugin_root, true);

            // 预热正版登录页：先建一个不显示的窗口把微软那一页加载好，
            // 用户点「正版登录」时直接亮出来，不用再等 WebView 从零加载。
            {
                let handle = app.handle().clone();
                let client_id = hub.settings.lock().unwrap().ms_client_id.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                    if handle.get_webview_window("ms-login").is_none() {
                        let _ = build_login_window(&handle, &client_id, false);
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            window_action,
            lumen_env,
            lumen_java_scan,
            lumen_java_mode,
            lumen_pick_java,
            lumen_set_username,
            lumen_appearance,
            lumen_music,
            lumen_versions,
            lumen_disk,
            lumen_remote,
            lumen_game_dirs,
            lumen_pick_game_dir,
            lumen_import_game_dir,
            lumen_switch_game_dir,
            lumen_game_dir_remove,
            lumen_version_isolation,
            lumen_version_detail,
            lumen_loaders,
            lumen_fabric_api,
            lumen_install,
            lumen_account,
            lumen_login_offline,
            lumen_login_littleskin,
            lumen_login_ms_start,
            lumen_login_ms_poll,
            lumen_open_web,
            lumen_logout,
            lumen_ms_client,
            lumen_login_window,
            lumen_accounts,
            lumen_account_add,
            lumen_account_switch,
            lumen_account_profiles,
            lumen_account_pick,
            lumen_account_rename,
            lumen_account_remove,
            lumen_account_skin,
            lumen_account_refresh_skin,
            lumen_update_check,
            lumen_update_prefs,
            lumen_update_download,
            lumen_update_install,
            lumen_welcome_done,
            lumen_account_upload_skin,
            lumen_pick_media,
            lumen_pick_music,
            lumen_log_report,
            lumen_log_sources,
            lumen_login_window_close,
            lumen_login_code,
            lumen_set_last_version,
            lumen_rename_version,
            lumen_clone_version,
            lumen_repair,
            lumen_launch,
            lumen_java_ensure,
            lumen_game_state,
            lumen_game_kill,
            lumen_game_log,
            lumen_remove,
            lumen_reveal,
            lumen_contents,
            lumen_add_contents,
            lumen_remove_contents,
            lumen_reveal_contents,
            lumen_download_dir,
            lumen_download_prefs,
            lumen_perf_prefs,
            lumen_music_autoplay,
            lumen_game_versions,
            task_list,
            task_cancel,
            modrinth::lumen_res_search,
            modrinth::lumen_res_search_mr,
            modrinth::lumen_res_ping,
            modrinth::lumen_res_project,
            modrinth::lumen_res_versions,
            modrinth::lumen_res_download,
            lumen_pick_dir,
            modrinth::lumen_check_dir,
            modrinth::lumen_translate,
            modpack::lumen_pick_pack,
            modpack::lumen_pack_install,
            modpack::lumen_pack_import,
            plugin::lumen_plugins_scan,
            plugin::lumen_plugin_set_enabled,
            plugin::lumen_plugin_remove,
            plugin::lumen_plugin_source,
            plugin::lumen_plugin_style,
            plugin::lumen_plugin_heal,
            plugin::lumen_plugin_log,
            plugin::lumen_plugin_clear_log,
            plugin::lumen_plugin_open_folder,
            plugin::lumen_plugin_scaffold,
            plugin::lumen_example_plugin,
            plugin::lumen_example_install,
            plugin::lumen_export_docs,
            plugin::lumen_app_restart,
            plugin_market::lumen_plugin_doc,
    plugin_market::lumen_plugin_market,
            plugin_market::lumen_plugin_install,
            plugin_market::lumen_plugin_import,
            lumen_history,
            lumen_history_clear,
            history_note,
            lumen_record_start,
            lumen_record_stop,
            lumen_record_state,
            lumen_record_devices,
            lumen_record_settings,
            lumen_record_pick_dir
        ])
        .run(tauri::generate_context!())
        .expect("NovaLink Lumen Next 没能启动");
}