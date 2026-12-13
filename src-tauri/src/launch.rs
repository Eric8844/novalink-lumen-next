//! 启动游戏：拼出类路径与参数，起进程，把过程挂在全局进度上。

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::progress::Progress;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// 只有 maven 坐标的依赖（Fabric / Quilt 的 profile 就是这样）对应的库内路径
fn maven_path(lib: &Value) -> Option<String> {
    let name = lib.get("name").and_then(|v| v.as_str())?;
    let mut parts = name.split(':');
    let group = parts.next()?;
    let artifact = parts.next()?;
    let version = parts.next()?;
    Some(format!(
        "{}/{}/{}/{}-{}.jar",
        group.replace('.', "/"),
        artifact,
        version,
        artifact,
        version
    ))
}

fn offline_uuid(name: &str) -> String {
    let digest = md5::compute(format!("OfflinePlayer:{name}"));
    let mut bytes = digest.0;
    bytes[6] = (bytes[6] & 0x0f) | 0x30;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let h = hex::encode(bytes);
    format!(
        "{}-{}-{}-{}-{}",
        &h[0..8],
        &h[8..12],
        &h[12..16],
        &h[16..20],
        &h[20..32]
    )
}

fn rule_hits(rule: &Value) -> bool {
    // features 是启动器自己开关的（quickPlay / has_custom_resolution 等），
    // 这里没有对应功能就直接不匹配，否则会把三个 quickPlay 参数同时传进去。
    if rule.get("features").is_some() {
        return false;
    }
    let Some(os) = rule.get("os") else {
        return true;
    };
    if let Some(name) = os.get("name").and_then(|v| v.as_str()) {
        if name != "windows" {
            return false;
        }
    }
    if let Some(arch) = os.get("arch").and_then(|v| v.as_str()) {
        if arch != "x86_64" && arch != "amd64" && arch != "x86" {
            return false;
        }
    }
    true
}

fn allows(entry: &Value) -> bool {
    match entry.get("rules").and_then(|r| r.as_array()) {
        None => true,
        Some(rules) => {
            let mut allow = false;
            for rule in rules {
                if rule_hits(rule) {
                    allow = rule.get("action").and_then(|a| a.as_str()) == Some("allow");
                }
            }
            allow
        }
    }
}

fn values(list: &Value, tokens: &[(String, String)]) -> Vec<String> {
    let mut out = Vec::new();
    let Some(items) = list.as_array() else {
        return out;
    };
    for item in items {
        match item {
            Value::String(s) => out.push(fill(s, tokens)),
            Value::Object(_) => {
                if !allows(item) {
                    continue;
                }
                if let Some(inner) = item.get("value") {
                    match inner {
                        Value::String(s) => out.push(fill(s, tokens)),
                        Value::Array(arr) => {
                            for v in arr {
                                if let Some(s) = v.as_str() {
                                    out.push(fill(s, tokens));
                                }
                            }
                        }
                        _ => {}
                    }
                }
            }
            _ => {}
        }
    }
    out
}

fn fill(text: &str, tokens: &[(String, String)]) -> String {
    let mut out = text.to_string();
    for (key, value) in tokens {
        out = out.replace(&format!("${{{key}}}"), value);
    }
    out
}

pub fn log_path(game: &Path, id: &str) -> PathBuf {
    game.join("versions").join(id).join("lumen-last.log")
}

pub fn tail(game: &Path, id: &str, lines: usize) -> String {
    let text = std::fs::read_to_string(log_path(game, id)).unwrap_or_default();
    let all: Vec<&str> = text.lines().collect();
    all[all.len().saturating_sub(lines)..].join("\n")
}

pub struct LaunchPlan {
    pub java: PathBuf,
    pub args: Vec<String>,
    pub cwd: PathBuf,
    /// 插件通过 kernel.launchArgs 加进来的环境变量（当前没有也留好位置）
    pub env: std::collections::BTreeMap<String, String>,
}

/// 谁在启动游戏：离线只有名字，外置登录和正版还带令牌
pub struct Identity {
    pub name: String,
    pub uuid: String,
    pub token: String,
    pub kind: String,
    /// 外置登录要让游戏自己去皮肤服务器取皮肤，得挂上这个代理（jar 路径 + 服务器地址）
    pub agent: Option<(PathBuf, String)>,
}

pub fn plan(
    game: &Path,
    id: &str,
    json: &Value,
    java_path: &Path,
    who: &Identity,
    isolated: bool,
) -> Result<LaunchPlan, String> {
    let vdir = crate::gamedirs::version_dir(game, id);
    let jar = vdir.join(format!("{id}.jar"));
    if !jar.is_file() {
        return Err(format!("{id} 的核心文件不在，先补全再启动"));
    }

    // 隔离的版本把存档、模组、日志都关在自己的版本目录里；
    // 依赖和资源是所有版本共用的，永远留在根目录。
    let game_directory = if isolated {
        vdir.clone()
    } else {
        game.to_path_buf()
    };

    let mut classpath: Vec<String> = Vec::new();
    if let Some(libs) = json.get("libraries").and_then(|v| v.as_array()) {
        for lib in libs {
            if !allows(lib) {
                continue;
            }
            if let Some(path) = lib.pointer("/downloads/artifact/path").and_then(|v| v.as_str()) {
                let p = game.join("libraries").join(path);
                if p.is_file() {
                    classpath.push(p.to_string_lossy().to_string());
                }
            } else if let Some(p) = maven_path(lib) {
                // Fabric / Quilt 的 profile 只给 maven 坐标，按坐标找到同一个包
                let p = game.join("libraries").join(p);
                if p.is_file() {
                    classpath.push(p.to_string_lossy().to_string());
                }
            }
        }
    }
    classpath.push(jar.to_string_lossy().to_string());

    let natives = vdir.join("natives");
    let uuid = if who.uuid.is_empty() {
        offline_uuid(&who.name)
    } else {
        who.uuid.clone()
    };
    let token = if who.token.is_empty() { "0".to_string() } else { who.token.clone() };
    let legacy = who.kind == "offline";
    let tokens: Vec<(String, String)> = vec![
        ("auth_player_name".into(), who.name.clone()),
        ("version_name".into(), id.to_string()),
        ("game_directory".into(), game_directory.to_string_lossy().to_string()),
        ("assets_root".into(), game.join("assets").to_string_lossy().to_string()),
        ("game_assets".into(), game.join("assets").join("virtual").join("legacy").to_string_lossy().to_string()),
        ("assets_index_name".into(), json
            .pointer("/assetIndex/id")
            .and_then(|v| v.as_str())
            .unwrap_or("legacy")
            .to_string()),
        ("auth_uuid".into(), uuid.clone()),
        ("auth_access_token".into(), token.clone()),
        ("auth_session".into(), format!("token:{token}:{uuid}")),
        ("user_type".into(), if legacy { "legacy".to_string() } else { "msa".to_string() }),
        // 1.8 这一代把这一项交给游戏自己解析 JSON；老启动器漏掉它，游戏会拿字面量
        // `${user_properties}` 去 fromJson，直接 JSON 语法错。空对象就够。
        ("user_properties".into(), "{}".to_string()),
        ("version_type".into(), json.get("type").and_then(|v| v.as_str()).unwrap_or("release").to_string()),
        ("natives_directory".into(), natives.to_string_lossy().to_string()),
        ("launcher_name".into(), "NovaLinkLumenNext".into()),
        ("launcher_version".into(), "0.1.0".into()),
        ("classpath".into(), classpath.join(";")),
        ("library_directory".into(), game.join("libraries").to_string_lossy().to_string()),
        ("classpath_separator".into(), ";".into()),
        ("clientid".into(), String::new()),
        ("auth_xuid".into(), String::new()),
        ("resolution_width".into(), "1280".into()),
        ("resolution_height".into(), "720".into()),
    ];

    let mut args: Vec<String> = Vec::new();
    let has_modern = json.get("arguments").is_some();
    if has_modern {
        if let Some(jvm) = json.pointer("/arguments/jvm") {
            args.extend(values(jvm, &tokens));
        } else {
            args.push(format!("-Djava.library.path={}", natives.to_string_lossy()));
            args.push("-cp".into());
            args.push(classpath.join(";"));
        }
    } else {
        args.push(format!("-Djava.library.path={}", natives.to_string_lossy()));
        args.push("-cp".into());
        args.push(classpath.join(";"));
    }

    // 外置登录（LittleSkin）进游戏后要按它自己的账号去取皮肤，
    // 没有这个代理，客户端只会去官方地址找一个不存在的角色，人物就是默认皮肤。
    if let Some((jar, server)) = &who.agent {
        args.insert(
            0,
            format!("-javaagent:{}={server}", jar.to_string_lossy()),
        );
    }

    // 主类必须夹在 JVM 参数和游戏参数之间，否则 --username 这类会被当成虚拟机选项
    args.push(
        json.get("mainClass")
            .and_then(|v| v.as_str())
            .unwrap_or("net.minecraft.client.main.Main")
            .to_string(),
    );

    if has_modern {
        if let Some(game_args) = json.pointer("/arguments/game") {
            args.extend(values(game_args, &tokens));
        }
    } else if let Some(legacy) = json.get("minecraftArguments").and_then(|v| v.as_str()) {
        for piece in legacy.split(' ') {
            if !piece.is_empty() {
                args.push(fill(piece, &tokens));
            }
        }
    }

    // 内存与编码：给一组通用参数，玩家机器普遍够用
    if !args.iter().any(|a| a.starts_with("-Xmx")) {
        args.insert(0, "-Xmx2G".to_string());
        args.insert(0, "-Xms512M".to_string());
    }

    // 进游戏之前就把「别弹欢迎屏、用中文」定好，第一次进也是主菜单
    ensure_options(&game_directory);

    Ok(LaunchPlan {
        java: java_path.to_path_buf(),
        args,
        // 工作目录跟着游戏目录走：相对路径（崩溃报告、截图）落在同一个地方
        cwd: game_directory,
        env: std::collections::BTreeMap::new(),
    })
}

/// 第一次进一个版本时，游戏会先停在「要不要开朗读」的欢迎屏，语言也还是英文。
/// 这两件事都能在 options.txt 里提前定好；玩家已经自己选过的设置一律照旧，
/// 只有根本没做过选择（欢迎屏没同意过、语言还是默认英文）时才替他定下来。
fn ensure_options(dir: &Path) {
    let path = dir.join("options.txt");
    let original = std::fs::read_to_string(&path).unwrap_or_default();

    // 同意过欢迎屏，游戏就会把这一项写成 false
    let onboarding_done = original
        .lines()
        .any(|line| line.trim_end() == "onboardAccessibility:false");
    let has_lang = original.lines().any(|line| line.starts_with("lang:"));
    let has_onboard = original.lines().any(|line| line.starts_with("onboardAccessibility:"));

    let mut lines: Vec<String> = Vec::new();
    for line in original.lines() {
        if line.starts_with("onboardAccessibility:") {
            lines.push("onboardAccessibility:false".to_string());
        } else if line.starts_with("lang:") {
            let default_english = line.trim_end() == "lang:en_us" && !onboarding_done;
            lines.push(if default_english { "lang:zh_cn".to_string() } else { line.to_string() });
        } else {
            lines.push(line.to_string());
        }
    }
    if !has_lang {
        lines.push("lang:zh_cn".to_string());
    }
    if !has_onboard {
        lines.push("onboardAccessibility:false".to_string());
    }

    let mut text = lines.join("\n");
    text.push('\n');
    if text == original {
        return;
    }
    // 写不进去也不算启动失败：顶多退回游戏的默认流程
    if std::fs::create_dir_all(dir).is_ok() {
        let _ = std::fs::write(&path, text);
    }
}
pub fn spawn(plan: &LaunchPlan, game: &Path, id: &str) -> Result<std::process::Child, String> {
    if let Some(parent) = log_path(game, id).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let log = std::fs::File::create(log_path(game, id)).map_err(|e| format!("建不出运行日志：{e}"))?;
    let log_err = log.try_clone().map_err(|e| format!("建不出运行日志：{e}"))?;

    let mut cmd = Command::new(&plan.java);
    cmd.args(&plan.args);
    cmd.current_dir(&plan.cwd);
    if !plan.env.is_empty() {
        cmd.envs(&plan.env);
    }
    cmd.stdin(Stdio::null());
    cmd.stdout(Stdio::from(log));
    cmd.stderr(Stdio::from(log_err));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn()
        .map_err(|e| format!("Java 没有起来：{e}"))
}

pub async fn launch(
    progress: Arc<Progress>,
    game: PathBuf,
    id: String,
    plan: LaunchPlan,
) -> Result<std::process::Child, String> {
    let task = format!("launch:{id}");
    progress.begin(&task, &format!("启动 {id}"));
    progress.phase(&task, "准备运行环境");
    // 加载多久只有游戏自己知道，条子按时间缓慢往前爬，不做假承诺
    progress.total(&task, 100);

    let mut child = match spawn(&plan, &game, &id) {
        Ok(c) => c,
        Err(e) => {
            progress.fail(&task);
            return Err(e);
        }
    };
    let pid = child.id();
    progress.phase(&task, "客户端正在启动");

    // 以前这里只看几秒就收工，窗口还没出来进度就没了。
    // 现在一直盯着：进程没了就是崩了，窗口在就是真进去了，用户点停下就把进程收掉。
    let start = Instant::now();
    let mut waited = false;
    let mut ticks = 0u64;
    loop {
        if progress.is_cancelled(&task) {
            let _ = child.kill();
            let _ = child.wait();
            let tail = tail(&game, &id, 4);
            progress.fail(&task);
            return Err(if tail.trim().is_empty() {
                "已停下".to_string()
            } else {
                format!("已停下：{tail}")
            });
        }

        match child.try_wait() {
            Ok(Some(status)) => {
                let tail = tail(&game, &id, 6);
                progress.fail(&task);
                let code = status.code().unwrap_or(-1);
                return Err(if tail.trim().is_empty() {
                    format!("游戏启动后立刻退出了（代码 {code}）")
                } else {
                    format!("游戏启动后立刻退出了（代码 {code}）：{tail}")
                });
            }
            Ok(None) => {}
            Err(e) => {
                progress.fail(&task);
                return Err(format!("没跟上游戏进程：{e}"));
            }
        }

        if has_window(pid) {
            progress.phase(&task, "游戏窗口已经出来了");
            progress.finish(&task);
            // 句柄交回去，启动器还要靠它盯着进程、按需强关
            return Ok(child);
        }

        ticks += 1;
        if !waited && start.elapsed() > Duration::from_secs(4) {
            progress.phase(&task, "正在等游戏窗口出来");
            waited = true;
        }
        if ticks % 8 == 0 {
            progress.bump(&task, 1);
        }
        // 有的整合包首启动要加载好几分钟，到点就不再占着进度条，游戏照常跑
        if start.elapsed() > Duration::from_secs(180) {
            progress.phase(&task, "游戏还在加载，先进游戏看看");
            progress.finish(&task);
            return Ok(child);
        }

        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

/// 进程有没有已经开出可见窗口。Minecraft 的窗口由游戏自己创建，
/// 只有窗口真的在了才算「进去了」，否则进度条会骗人。
#[cfg(windows)]
fn has_window(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::{HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindow, GetWindowThreadProcessId, IsWindowVisible, GW_OWNER,
    };

    unsafe extern "system" fn visit(window: HWND, param: LPARAM) -> i32 {
        let hit = &mut *(param as *mut (u32, bool));
        if !hit.1 && !window.is_null() {
            let mut owner = 0u32;
            GetWindowThreadProcessId(window, &mut owner);
            // 只要顶层、看得见的窗口：托盘/隐藏/子窗口都不算
            if owner == hit.0 && IsWindowVisible(window) != 0 && GetWindow(window, GW_OWNER).is_null() {
                hit.1 = true;
            }
        }
        if hit.1 { 0 } else { 1 }
    }

    let mut hit: (u32, bool) = (pid, false);
    unsafe {
        EnumWindows(Some(visit), &mut hit as *mut (u32, bool) as LPARAM);
    }
    hit.1
}

#[cfg(not(windows))]
fn has_window(_pid: u32) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nl-options-test-{name}"));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn read(dir: &Path) -> String {
        std::fs::read_to_string(dir.join("options.txt")).unwrap_or_default()
    }

    #[test]
    fn fresh_version_gets_chinese_and_no_welcome_screen() {
        let dir = scratch("fresh");
        ensure_options(&dir);
        let text = read(&dir);
        assert!(text.contains("lang:zh_cn"));
        assert!(text.contains("onboardAccessibility:false"));
    }

    #[test]
    fn existing_settings_are_kept_and_only_missing_keys_are_added() {
        let dir = scratch("existing");
        std::fs::write(dir.join("options.txt"), "fov:0.5\nonboardAccessibility:false\nlang:ja_jp\n").unwrap();
        ensure_options(&dir);
        let text = read(&dir);
        // 玩家自己选过日语、也同意过欢迎屏：不动他的选择
        assert!(text.contains("fov:0.5"));
        assert!(text.contains("lang:ja_jp"));
        assert!(text.contains("onboardAccessibility:false"));
        assert!(!text.contains("lang:zh_cn"));
    }

    #[test]
    fn default_english_with_unfinished_welcome_screen_becomes_chinese() {
        let dir = scratch("stuck");
        std::fs::write(dir.join("options.txt"), "lang:en_us\nonboardAccessibility:true\n").unwrap();
        ensure_options(&dir);
        let text = read(&dir);
        assert!(text.contains("lang:zh_cn"));
        assert!(text.contains("onboardAccessibility:false"));
        assert!(!text.contains("lang:en_us"));
    }

    #[test]
    fn littleskin_gets_the_skin_agent_before_the_main_class() {
        let root = scratch("agent");
        let id = "1.20.1";
        let vdir = root.join("versions").join(id);
        std::fs::create_dir_all(&vdir).unwrap();
        std::fs::write(vdir.join(format!("{id}.jar")), b"jar").unwrap();
        let json = serde_json::json!({
            "mainClass": "net.minecraft.client.main.Main",
            "arguments": { "jvm": ["-Djava.library.path=${natives_directory}"], "game": ["--username", "${auth_player_name}"] }
        });
        let who = Identity {
            name: "someone".into(),
            uuid: "069a79f444e94726a5befca90e38aaf5".into(),
            token: "token".into(),
            kind: "littleskin".into(),
            agent: Some((root.join("authlib-injector.jar"), "https://littleskin.cn/api/yggdrasil".into())),
        };
        let built = plan(&root, id, &json, &root.join("java.exe"), &who, false).unwrap();
        let agent = built.args.iter().position(|a| a.starts_with("-javaagent:") && a.ends_with("/api/yggdrasil"));
        let main = built.args.iter().position(|a| a == "net.minecraft.client.main.Main");
        assert!(agent.is_some(), "外置登录要挂上皮肤代理");
        assert!(agent < main, "代理是虚拟机参数，必须排在主类前面");
        // 正版账号不挂：官方皮肤由游戏自己取
        let vanilla = Identity { agent: None, ..who };
        let plain = plan(&root, id, &json, &root.join("java.exe"), &vanilla, false).unwrap();
        assert!(!plain.args.iter().any(|a| a.starts_with("-javaagent:")));
    }
}