//! 游戏录制：把游戏窗口（拿不到窗口时退回整块屏幕）连同声音交给 ffmpeg 编码成 mp4。
//!
//! 这一层只做四件事：认准要录哪扇窗、挑一条能用的录音设备、把参数拼对、把子进程看住。
//! 抓屏、采集声音和编码都是 ffmpeg 擅长的，不去重写一遍；第一次录制之前把 ffmpeg 准备好，
//! 全程挂在全局进度条上，失败也只说一句用户听得懂的话。
//!
//! 这里任何一条路径都不许让启动器退出：没有网、没有显卡编码器、进程被系统干掉，
//! 都只是一个 `Err`，界面照着它写一行提示就行。

use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::Hub;

/// 准备组件这条任务挂在界面的全局进度条上，id 要和前端看的那个对上
const SETUP_TASK: &str = "recorder:setup";
const SETUP_LABEL: &str = "准备录制组件";
/// 下载/解压失败只说这一句：用户不需要知道是哪个域名、哪个压缩包
const SETUP_FAILED: &str = "录制要用的组件下载失败，检查网络后再试一次。";
/// 下载时先按这个量画进度：真实大小要下完才知道，先给个近似的，进度条才不会是空的
const ZIP_ESTIMATE: u64 = 100 * 1024 * 1024;
/// 压缩包里 ffmpeg.exe 单个文件的上限，防止一个畸形压缩包把磁盘写满
const EXE_LIMIT: u64 = 400 * 1024 * 1024;

/// 能用的编码器，按「先用显卡」的顺序排：探测结果也只是这个顺序的子集
const ENCODERS: [&str; 7] = [
    "h264_nvenc",
    "hevc_nvenc",
    "h264_qsv",
    "hevc_qsv",
    "h264_amf",
    "hevc_amf",
    "libx264",
];

fn source_urls() -> Vec<String> {
    // 先官方源，再走镜像：GitHub 直连在国内经常连不上，镜像前缀放前面才有意义
    let btb_n = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip";
    vec![
        "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip".to_string(),
        format!("https://ghfast.top/{btb_n}"),
        btb_n.to_string(),
    ]
}

/* ------------------------------------------------------------------ *
 * 设置与状态
 * ------------------------------------------------------------------ */

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RecordSettings {
    /// 用哪个编码器；显卡编码优先，这台电脑没有就自动换成 CPU 编码
    pub encoder: String,
    pub fps: u32,
    /// 目标码率（kbps）：越高画面越干净，文件也越大
    pub bitrate_kbps: u32,
    /// 输出宽度；0 表示保持屏幕原始尺寸
    pub scale_width: u32,
    /// 存到哪个文件夹；空串表示系统的视频文件夹
    pub save_dir: String,
    /// 声音：`none` 不录 / `system` 系统声音 / `mic` 麦克风。
    /// 写的是「用户想要什么」，实际能不能录由这台电脑的设备清单决定。
    pub audio: String,
}

impl Default for RecordSettings {
    fn default() -> Self {
        Self {
            encoder: "auto".into(),
            fps: 60,
            bitrate_kbps: 12000,
            scale_width: 1920,
            save_dir: String::new(),
            audio: "system".into(),
        }
    }
}

/// 声音这一项的三个取值。字符串从界面上来，认不出来的一律当「不录」。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AudioMode {
    None,
    System,
    Mic,
}

impl AudioMode {
    fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "system" => Self::System,
            "mic" => Self::Mic,
            _ => Self::None,
        }
    }

    fn key(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::System => "system",
            Self::Mic => "mic",
        }
    }
}

/// 这台电脑现在能录哪些声音。`checked` 为假表示还没有 ffmpeg 可用，
/// 「能不能录」暂时问不出来——界面该说的是「等准备好再说」，不是「没有设备」。
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDevices {
    /// 系统声音（立体声混音一类的回放设备）
    pub system: Option<String>,
    pub mic: Option<String>,
    pub checked: bool,
}

impl AudioDevices {
    fn pick(&self, mode: AudioMode) -> Option<String> {
        match mode {
            AudioMode::None => None,
            AudioMode::System => self.system.clone(),
            AudioMode::Mic => self.mic.clone(),
        }
    }
}

/// 开始录制时给用户看的那句话：录的是哪扇窗、声音从哪来。
/// 想要的声音没能用上必须说出来——用户要的是系统声音，结果只录了画面却不吭声，
/// 那是白白丢掉一整段录像。
fn plan_message(window: Option<&str>, wanted: AudioMode, audio: Option<&str>) -> String {
    let mut parts: Vec<String> = Vec::new();
    match window {
        Some(title) => parts.push(format!("只录游戏窗口「{title}」")),
        None => parts.push("没找到游戏窗口，这次录的是整块屏幕".to_string()),
    }
    parts.push(match (wanted, audio) {
        (_, Some(device)) => format!("声音：{device}"),
        (AudioMode::None, None) => "这次不录声音".to_string(),
        (AudioMode::System, None) => "这台电脑没有能录系统声音的设备，这次只录画面".to_string(),
        (AudioMode::Mic, None) => "没有能用的麦克风，这次只录画面".to_string(),
    });
    parts.join(" · ")
}

impl RecordSettings {
    /// 把界面上可能传歪的数值收回到能用的范围，别让它变成 ffmpeg 的一句报错
    fn normalized(&self, available: &[String]) -> (String, u32, u32, u32) {
        let encoder = if available.iter().any(|e| e == &self.encoder) {
            self.encoder.clone()
        } else if available.is_empty() {
            // 探测没成功时按 CPU 编码走：这一条是任何一份 ffmpeg 都带得动的
            "libx264".to_string()
        } else {
            available[0].clone()
        };
        let fps = self.fps.clamp(5, 240);
        let bitrate = self.bitrate_kbps.clamp(500, 200_000);
        // 宽度必须是偶数：H.264/HEVC 的色度是隔一个像素取样的
        let width = self.scale_width.min(7680) & !1;
        (encoder, fps, bitrate, width)
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecState {
    pub recording: bool,
    /// 正在写的那个文件；没在录时是空串
    pub file: String,
    /// 毫秒时间戳，0 表示没在录
    pub started_at: i64,
    pub encoder: String,
    pub error: Option<String>,
    /// 录的是哪扇窗；空串表示整块屏幕
    pub window: String,
    /// 实际用上的声音：`none` / `system` / `mic`
    pub audio_kind: String,
    /// 正常结束时那句交代（「游戏窗口关掉了，这一段已经存好」）
    pub notice: Option<String>,
    /// 这次录制的说明：录哪扇窗、声音从哪来，开始时就写定
    pub message: String,
}

impl RecState {
    fn idle() -> Self {
        Self {
            recording: false,
            file: String::new(),
            started_at: 0,
            encoder: String::new(),
            error: None,
            window: String::new(),
            audio_kind: AudioMode::None.key().to_string(),
            notice: None,
            message: String::new(),
        }
    }
}

/// 一次录制：子进程和它正在写的文件绑在一起，分不开
struct Session {
    child: Child,
    file: PathBuf,
    started_at: i64,
    encoder: String,
    /// 录的是哪扇窗；None 表示整块屏幕
    window: Option<String>,
    audio_kind: AudioMode,
    message: String,
    /// ffmpeg 的报错写在这个文件里：出了问题才去读，别往界面上抛
    log: PathBuf,
}

static SESSION: OnceLock<Mutex<Option<Session>>> = OnceLock::new();

fn slot() -> &'static Mutex<Option<Session>> {
    SESSION.get_or_init(|| Mutex::new(None))
}

/// 锁中毒也要能继续：录制状态不该因为别处一次 panic 变成永久打不开
fn lock() -> MutexGuard<'static, Option<Session>> {
    slot().lock().unwrap_or_else(|poison| poison.into_inner())
}

/// 开一次录制要跨好几个 await（准备组件、探测编码器），这段时间里不许有第二个 start 挤进来
fn start_gate() -> &'static tokio::sync::Mutex<()> {
    static GATE: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
    GATE.get_or_init(|| tokio::sync::Mutex::new(()))
}

/* ------------------------------------------------------------------ *
 * ffmpeg：找出来，没有就装一份
 * ------------------------------------------------------------------ */

fn ffmpeg_path(data_dir: &Path) -> PathBuf {
    data_dir.join("tools").join("ffmpeg").join("ffmpeg.exe")
}

fn usable(file: &Path) -> bool {
    std::fs::metadata(file)
        .map(|m| m.is_file() && m.len() > 0)
        .unwrap_or(false)
}

/// 系统里已经有一份 ffmpeg 就先用它，省掉一次下载
fn on_path() -> Option<PathBuf> {
    let probe = |name: &str| -> Option<PathBuf> {
        let out = Command::new(name)
            .arg("-version")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .hide_console()
            .output()
            .ok()?;
        out.status.success().then(|| PathBuf::from(name))
    };
    probe("ffmpeg.exe").or_else(|| probe("ffmpeg"))
}

/// 录制之前把 ffmpeg 准备好：本机有的直接用，没有就下一份放到数据目录里
pub async fn ensure_ffmpeg(hub: &Hub) -> Result<PathBuf, String> {
    let local = ffmpeg_path(&hub.data_dir);
    if usable(&local) {
        return Ok(local);
    }
    if let Some(found) = tokio::task::spawn_blocking(on_path)
        .await
        .map_err(|_| SETUP_FAILED.to_string())?
    {
        return Ok(found);
    }
    provision(hub, &local).await?;
    Ok(local)
}

/// 下载 + 解压。整段都算一条任务，用户看到的是「下载中 → 解压中 → 完成」
async fn provision(hub: &Hub, target: &Path) -> Result<(), String> {
    let progress = hub.progress.clone();
    let cancelled: Arc<AtomicBool> = progress.begin(SETUP_TASK, SETUP_LABEL);
    let tool_dir = match target.parent() {
        Some(dir) => dir.to_path_buf(),
        None => return Err(SETUP_FAILED.to_string()),
    };
    if tokio::fs::create_dir_all(&tool_dir).await.is_err() {
        progress.fail_with(SETUP_TASK, SETUP_FAILED);
        return Err(SETUP_FAILED.to_string());
    }
    let zip = tool_dir.join("ffmpeg-download.zip");

    progress.phase(SETUP_TASK, "连接下载线路");
    progress.total(SETUP_TASK, ZIP_ESTIMATE);
    let client = crate::install::http();
    let mut failure = String::new();
    let mut ready = false;
    for url in source_urls() {
        if cancelled.load(Ordering::SeqCst) {
            let _ = tokio::fs::remove_file(&zip).await;
            return Err("已经停下了。".to_string());
        }
        progress.phase(SETUP_TASK, "极速下载中，确保文件完整安全");
        let mut on_bytes = |n: u64| progress.bump(SETUP_TASK, n);
        match nl_net::download(&client, &url, &zip, &mut on_bytes).await {
            Ok(bytes) if bytes > 0 && usable(&zip) => {
                ready = true;
                break;
            }
            Ok(_) => failure = "下载回来的文件是空的".to_string(),
            Err(err) => failure = err,
        }
        let _ = tokio::fs::remove_file(&zip).await;
    }
    if !ready {
        progress.fail_with(SETUP_TASK, SETUP_FAILED);
        // 失败原因只留在日志里：界面上一句「检查网络」就够了
        eprintln!("[recorder] ffmpeg 下载失败：{failure}");
        return Err(SETUP_FAILED.to_string());
    }

    let bytes = std::fs::metadata(&zip).map(|m| m.len()).unwrap_or(ZIP_ESTIMATE);
    progress.phase(SETUP_TASK, "解压出录制组件");
    progress.total(SETUP_TASK, bytes);
    let zip_for_unzip = zip.clone();
    let target_for_unzip = target.to_path_buf();
    let unpacked = tokio::task::spawn_blocking(move || extract_ffmpeg(&zip_for_unzip, &target_for_unzip))
        .await
        .map_err(|_| SETUP_FAILED.to_string())?;
    let _ = tokio::fs::remove_file(&zip);
    if let Err(why) = unpacked {
        progress.fail_with(SETUP_TASK, SETUP_FAILED);
        eprintln!("[recorder] 解压失败：{why}");
        return Err(SETUP_FAILED.to_string());
    }
    progress.bump(SETUP_TASK, bytes);
    progress.finish(SETUP_TASK);
    Ok(())
}

/// 从压缩包里掏出 ffmpeg.exe。压缩包里它的位置随版本变（`<版本目录>/bin/ffmpeg.exe`），
/// 所以按文件名找，不按固定路径找；只写我们自己的目标文件，不存在被压缩包写出目录的风险。
fn extract_ffmpeg(zip: &Path, target: &Path) -> Result<(), String> {
    let file = std::fs::File::open(zip).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
    let part = target.with_extension("exe.part");
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(|e| e.to_string())?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().replace('\\', "/").to_ascii_lowercase();
        if !(name == "ffmpeg.exe" || name.ends_with("/ffmpeg.exe")) {
            continue;
        }
        if entry.size() > EXE_LIMIT {
            continue;
        }
        let mut out = std::fs::File::create(&part).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
        out.flush().map_err(|e| e.to_string())?;
        drop(out);
        std::fs::rename(&part, target).map_err(|e| e.to_string())?;
        return Ok(());
    }
    let _ = std::fs::remove_file(&part);
    Err("压缩包里没有 ffmpeg".into())
}

/* ------------------------------------------------------------------ *
 * 探测编码器
 * ------------------------------------------------------------------ */

/// 问一下这份 ffmpeg 到底能编哪些：显卡驱动没装好的机器上，nvenc 是列不出来的
pub async fn probe_encoders(ffmpeg: &Path) -> Vec<String> {
    let run = tokio::process::Command::new(ffmpeg)
        .args(["-hide_banner", "-encoders"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .hide_console_async()
        .output();
    let Ok(Ok(out)) = tokio::time::timeout(Duration::from_secs(8), run).await else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&out.stdout).to_ascii_lowercase();
    ENCODERS
        .iter()
        .filter(|name| text.contains(&name.to_ascii_lowercase()))
        .map(|name| (*name).to_string())
        .collect()
}

/* ------------------------------------------------------------------ *
 * 认准要录哪扇窗
 * ------------------------------------------------------------------ */

/// 游戏窗口的标题。只认游戏进程自己的、可见的、没有主人的顶层窗口，
/// 从中挑标题最长的那一个：游戏真正的主窗口通常是最长的那行标题
/// （「Minecraft 1.20.4 - 单人游戏」比它弹出来的小窗口长）。
///
/// 拿不到标题不是错误：录制会退回整屏，文案里会说明这一次录的是整块屏幕。
#[cfg(windows)]
fn window_title(pid: u32) -> Option<String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindow, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
        IsIconic, IsWindowVisible, GW_OWNER,
    };

    /// 枚举回调的累加器：跨 FFI 边界只能传一个指针，索性和要的东西一起打包
    struct Hunt {
        pid: u32,
        best: Option<String>,
        best_score: usize,
    }

    // SAFETY: 回调只在本函数内、EnumWindows 返回前被系统调用；`param` 指向栈上的 Hunt，
    // 生命周期覆盖整次枚举，且回调里除了 Windows API 没有别的代码。
    unsafe extern "system" fn visit(window: windows_sys::Win32::Foundation::HWND, param: isize) -> i32 {
        let hunt = &mut *(param as *mut Hunt);
        if window.is_null() {
            return 1;
        }
        let mut owner_pid = 0u32;
        GetWindowThreadProcessId(window, &mut owner_pid);
        if owner_pid != hunt.pid || IsWindowVisible(window) == 0 {
            return 1;
        }
        // 有主人的是对话框/工具窗，不是游戏画面本身
        if !GetWindow(window, GW_OWNER).is_null() {
            return 1;
        }
        let len = GetWindowTextLengthW(window);
        if len <= 0 {
            return 1;
        }
        // 标题长度可信但别照抄：一个畸形窗口可以报出很大的数字
        let mut buf = vec![0u16; (len as usize + 1).min(1024)];
        let written = GetWindowTextW(window, buf.as_mut_ptr(), buf.len() as i32);
        if written <= 0 {
            return 1;
        }
        let title = String::from_utf16_lossy(&buf[..written as usize])
            .trim()
            .to_string();
        if title.is_empty() {
            return 1;
        }
        // 最小化的窗口抓出来是一片黑，排在最后；真没有别的窗口再退而求其次
        let score = title.chars().count() + if IsIconic(window) != 0 { 0 } else { 1000 };
        if hunt.best.is_none() || score > hunt.best_score {
            hunt.best_score = score;
            hunt.best = Some(title);
        }
        1
    }

    let mut hunt = Hunt {
        pid,
        best: None,
        best_score: 0,
    };
    // SAFETY: 同上；EnumWindows 只在本次调用期间使用这个指针。
    unsafe { EnumWindows(Some(visit), &mut hunt as *mut Hunt as isize) };
    hunt.best
}

#[cfg(not(windows))]
fn window_title(_pid: u32) -> Option<String> {
    None
}

/// gdigrab 的输入：有窗口标题就只抓这扇窗，没有就抓整块桌面
fn capture_target(window: Option<&str>) -> String {
    match window {
        Some(title) => format!("title={title}"),
        None => "desktop".to_string(),
    }
}

/* ------------------------------------------------------------------ *
 * 声音设备：问 ffmpeg 这台电脑有什么能录的
 * ------------------------------------------------------------------ */

/// 从 `ffmpeg -list_devices true -f dshow -i dummy` 的输出里拣出两类设备。
///
/// 设备的说明文字写的是中文，名字又在引号里，所以只认引号中间那一段；
/// `Alternative name` 那几行是同一样东西的内部 id，跳过。
fn parse_dshow_devices(text: &str) -> (Option<String>, Option<String>) {
    let mut in_audio = false;
    let mut system: Option<String> = None;
    let mut mic: Option<String> = None;
    for line in text.lines() {
        let low = line.to_ascii_lowercase();
        if low.contains("directshow audio devices") {
            in_audio = true;
            continue;
        }
        if low.contains("directshow video devices") {
            // 视频设备排在声音设备前面，走到这里说明声音那一段还没开始
            in_audio = false;
            continue;
        }
        if !in_audio || low.contains("alternative name") {
            continue;
        }
        let Some(start) = line.find('"') else { continue };
        let Some(end) = line.rfind('"').filter(|end| *end > start) else {
            continue;
        };
        let name = line[start + 1..end].trim();
        if name.is_empty() {
            continue;
        }
        if looks_like_loopback(name) {
            system.get_or_insert_with(|| name.to_string());
        } else if mic.is_none() {
            // 麦克风优先认名字，认不出来也留下：dshow 音频设备基本都是采集口，
            // 总比「用户想录音结果一声不响」要好
            mic = Some(name.to_string());
        }
    }
    (system, mic)
}

/// 能录「电脑里正在放的声音」的设备：Realtek 叫立体声混音，声卡驱动还会叫别的名字
fn looks_like_loopback(name: &str) -> bool {
    let low = name.to_ascii_lowercase();
    [
        "立体声混音",
        "混音",
        "stereo mix",
        "what u hear",
        "wave out mix",
        "loopback",
    ]
    .iter()
    .any(|key| low.contains(key))
}

/// 这台电脑现在能录哪些声音；还没有 ffmpeg 时 `checked` 为假，界面据此说「等准备好再说」
pub async fn audio_devices(hub: &Hub) -> AudioDevices {
    let local = ffmpeg_path(&hub.data_dir);
    let ffmpeg = if usable(&local) {
        Some(local)
    } else {
        tokio::task::spawn_blocking(on_path).await.ok().flatten()
    };
    match ffmpeg {
        Some(path) => list_devices(&path).await,
        None => AudioDevices::default(),
    }
}

/// 设备清单要等 ffmpeg 回话，和探测编码器一样给个上限，别把界面吊住
async fn list_devices(ffmpeg: &Path) -> AudioDevices {
    let run = tokio::process::Command::new(ffmpeg)
        .args(["-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        // 设备清单写在 stderr 上，这是 ffmpeg 的老习惯
        .stderr(Stdio::piped())
        .hide_console_async()
        .output();
    let Ok(Ok(out)) = tokio::time::timeout(Duration::from_secs(8), run).await else {
        return AudioDevices::default();
    };
    let text = String::from_utf8_lossy(&out.stderr).to_string();
    let (system, mic) = parse_dshow_devices(&text);
    AudioDevices {
        system,
        mic,
        checked: true,
    }
}

/* ------------------------------------------------------------------ *
 * 拼 ffmpeg 的命令行
 * ------------------------------------------------------------------ */

/// 一次录制要用到的全部参数。单独摆出来是为了能对着它写测试：
/// 这里错一个字符，用户看到的就是「录制没能开始」。
struct Plan<'a> {
    /// `desktop` 或 `title=<窗口标题>`
    target: &'a str,
    fps: u32,
    bitrate: u32,
    width: u32,
    encoder: &'a str,
    /// 声音设备名；None 表示这次只录画面
    audio: Option<&'a str>,
    out: &'a str,
}

fn build_args(plan: &Plan) -> Vec<String> {
    let mut args: Vec<String> = ["-hide_banner", "-nostats", "-loglevel", "error", "-y"]
        .iter()
        .map(|s| (*s).to_string())
        .collect();
    args.extend([
        // 抓屏和采集声音是两条独立的输入流，给它们各自的队列留够位置，
        // 不然一边卡一下，另一边就丢帧
        "-thread_queue_size".into(),
        "512".into(),
        "-f".into(),
        "gdigrab".into(),
        "-framerate".into(),
        plan.fps.to_string(),
        "-i".into(),
        plan.target.to_string(),
    ]);
    if let Some(device) = plan.audio {
        args.extend([
            "-thread_queue_size".into(),
            "512".into(),
            // 系统声音要比画面慢半拍才到，缓冲留大一点
            "-rtbufsize".into(),
            "256M".into(),
            "-f".into(),
            "dshow".into(),
            "-i".into(),
            format!("audio={device}"),
        ]);
    }
    if plan.width >= 64 {
        args.push("-vf".into());
        args.push(format!("scale={}:-2:flags=lanczos", plan.width));
    }
    args.push("-c:v".into());
    args.push(plan.encoder.to_string());
    if plan.encoder == "libx264" {
        // CPU 编码给个偏快的档：录屏是实时的，宁可小一点也别掉帧
        args.push("-preset".into());
        args.push("veryfast".into());
    }
    args.extend([
        "-b:v".into(),
        format!("{}k", plan.bitrate),
        "-maxrate".into(),
        format!("{}k", plan.bitrate),
        "-bufsize".into(),
        format!("{}k", plan.bitrate.saturating_mul(2)),
        // yuv420p 是播放器最不挑的一种，录完直接发出去也能放
        "-pix_fmt".into(),
        "yuv420p".into(),
        // 两秒一个关键帧：拖进度条不用等
        "-g".into(),
        plan.fps.saturating_mul(2).to_string(),
    ]);
    if plan.audio.is_some() {
        args.extend([
            "-c:a".into(),
            "aac".into(),
            "-b:a".into(),
            "192k".into(),
            // 声音和画面里先结束的那一条收尾，别让 mp4 挂着一个空的尾巴
            "-shortest".into(),
        ]);
    }
    args.extend(["-movflags".into(), "+faststart".into(), "-f".into(), "mp4".into()]);
    args.push(plan.out.to_string());
    args
}

/* ------------------------------------------------------------------ *
 * 录制设置落在磁盘上
 * ------------------------------------------------------------------ */

fn settings_file(data_dir: &Path) -> PathBuf {
    data_dir.join("recorder-settings.json")
}

/// 录制设置单独存一份：插件页和启动器自己的卡片都从这儿读，
/// 换一处改完另一处不会装作没看见。
pub fn load_settings(data_dir: &Path) -> RecordSettings {
    std::fs::read_to_string(settings_file(data_dir))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

/// 存不下也不打断录制：设置丢了只是下次要重选，录像没了才是真的没了
pub fn save_settings(data_dir: &Path, settings: &RecordSettings) {
    let Ok(text) = serde_json::to_string_pretty(settings) else {
        return;
    };
    let _ = std::fs::write(settings_file(data_dir), text);
}

/* ------------------------------------------------------------------ *
 * 上一条录制的收尾说明
 * ------------------------------------------------------------------ */

/// 录制自己结束时界面不一定正看着，所以这句话留到下一次录制开始才清掉
static NOTICE: OnceLock<Mutex<Option<String>>> = OnceLock::new();

fn notice_slot() -> &'static Mutex<Option<String>> {
    NOTICE.get_or_init(|| Mutex::new(None))
}

fn remember_notice(text: Option<String>) {
    let mut guard = notice_slot().lock().unwrap_or_else(|p| p.into_inner());
    *guard = text;
}

fn current_notice() -> Option<String> {
    let guard = notice_slot().lock().unwrap_or_else(|p| p.into_inner());
    guard.clone()
}

/* ------------------------------------------------------------------ *
 * 开始 / 结束 / 现在什么样
 * ------------------------------------------------------------------ */

/// 游戏还开着的话，它的进程号是多少。这里只探一下进程，不动 `running` 槽：
/// 槽里留着「怎么退出的」，那是启动器要用的信息，录制不该顺手把它吃掉。
fn game_pid(hub: &Hub) -> Option<u32> {
    let Ok(mut guard) = hub.running.lock() else {
        return None;
    };
    let running = guard.as_mut()?;
    match running.child.try_wait() {
        Ok(None) => Some(running.child.id()),
        _ => None,
    }
}

fn local_now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// 文件名里的时间用本机时间：用户按文件名找录像，看到的应该是自己钟上的时间
fn stamp() -> String {
    let (y, mo, d, h, mi, s) = local_parts();
    format!("{y:04}-{mo:02}-{d:02}_{h:02}-{mi:02}-{s:02}")
}

#[cfg(windows)]
fn local_parts() -> (i32, u32, u32, u32, u32, u32) {
    #[repr(C)]
    struct SystemTime {
        year: u16,
        month: u16,
        day_of_week: u16,
        day: u16,
        hour: u16,
        minute: u16,
        second: u16,
        millis: u16,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetLocalTime(out: *mut SystemTime);
    }
    let mut t = SystemTime {
        year: 0,
        month: 0,
        day_of_week: 0,
        day: 0,
        hour: 0,
        minute: 0,
        second: 0,
        millis: 0,
    };
    // SAFETY: 只把一块足够大的栈内存交给系统时钟填，读完就不再碰
    unsafe { GetLocalTime(&mut t) };
    (
        i32::from(t.year),
        u32::from(t.month),
        u32::from(t.day),
        u32::from(t.hour),
        u32::from(t.minute),
        u32::from(t.second),
    )
}

#[cfg(not(windows))]
fn local_parts() -> (i32, u32, u32, u32, u32, u32) {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let rest = secs.rem_euclid(86_400);
    // 1970-01-01 起往后数，闰年规则照抄公历
    let (y, mo, d) = civil_from_days(days);
    (
        y,
        mo,
        d,
        (rest / 3600) as u32,
        ((rest % 3600) / 60) as u32,
        (rest % 60) as u32,
    )
}

#[cfg(not(windows))]
fn civil_from_days(days: i64) -> (i32, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    ((y + i64::from(m <= 2)) as i32, m as u32, d as u32)
}

/// 录像落在哪：设置里填了就用它，没填就跟系统一样放进「视频」文件夹
fn target_dir(settings: &RecordSettings, data_dir: &Path) -> PathBuf {
    let wanted = settings.save_dir.trim();
    if !wanted.is_empty() {
        return PathBuf::from(wanted);
    }
    let fallback = data_dir.join("recordings");
    let Some(home) = std::env::var_os("USERPROFILE").filter(|h| !h.is_empty()) else {
        return fallback;
    };
    let videos = PathBuf::from(home).join("Videos");
    if videos.is_dir() || std::fs::create_dir_all(&videos).is_ok() {
        return videos;
    }
    fallback
}

/// 同名的文件已经在了就往后排一个号，别把上一次的录像盖掉
fn unique_file(dir: &Path, base: &str) -> PathBuf {
    let first = dir.join(format!("{base}.mp4"));
    if !first.exists() {
        return first;
    }
    for n in 2..1000 {
        let next = dir.join(format!("{base}-{n}.mp4"));
        if !next.exists() {
            return next;
        }
    }
    dir.join(format!("{base}-{}.mp4", local_now_ms()))
}

fn human_size(bytes: u64) -> String {
    const MB: f64 = 1024.0 * 1024.0;
    if bytes >= 1024 * 1024 * 1024 {
        format!("{:.2} GB", bytes as f64 / (MB * 1024.0))
    } else if bytes >= 1024 * 1024 {
        format!("{:.1} MB", bytes as f64 / MB)
    } else {
        format!("{} KB", (bytes / 1024).max(1))
    }
}

/// ffmpeg 的报错只用来判断「大概卡在哪」，翻成中文再给用户看
fn failure_hint(log: &Path) -> String {
    let text = std::fs::read_to_string(log)
        .unwrap_or_default()
        .to_ascii_lowercase();
    let codec = text.contains("unknown encoder")
        || text.contains("encoder not found")
        || text.contains("no capable devices")
        || text.contains("cannot load nvcuda")
        || text.contains("unsupported codec");
    let grab = text.contains("gdigrab")
        && (text.contains("could not") || text.contains("error") || text.contains("failed"));
    if codec {
        "这台电脑用不了刚才选的编码器，换一个再试一次。".to_string()
    } else if grab {
        "抓屏没能开始，可能屏幕正被别的程序独占着。关掉它再试一次。".to_string()
    } else {
        "录制没能开始，换个编码器再试一次。".to_string()
    }
}

/// 试着真编一次 3 帧：ffmpeg 里有这个编码器不等于这块卡跑得动它
async fn encoder_works(ffmpeg: &Path, encoder: &str) -> bool {
    let mut run = tokio::process::Command::new(ffmpeg);
    run.args([
        "-hide_banner",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=256x144:d=0.5",
        "-frames:v",
        "3",
        "-c:v",
        encoder,
        "-f",
        "null",
        "-",
    ])
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::null())
    .kill_on_drop(true)
    .creation_flags(0x0800_0000);
    matches!(
        tokio::time::timeout(Duration::from_secs(12), run.status()).await,
        Ok(Ok(status)) if status.success()
    )
}

fn encoder_cache() -> &'static Mutex<Option<(String, std::time::Instant)>> {
    static CACHE: OnceLock<Mutex<Option<(String, std::time::Instant)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

/// 按「显卡优先、实在没有再用 CPU」挑一个这次真能用的编码器。
/// 用户选了具体的某一档就先试它，不灵了再按顺序往下找。
pub async fn resolve_encoder(ffmpeg: &Path, preferred: &str, available: &[String]) -> String {
    if let Ok(guard) = encoder_cache().lock() {
        if let Some((picked, at)) = guard.as_ref() {
            if at.elapsed() < Duration::from_secs(600) && (preferred == "auto" || picked == preferred) {
                return picked.clone();
            }
        }
    }

    let mut order: Vec<String> = Vec::new();
    if preferred != "auto" && available.iter().any(|e| e == preferred) {
        order.push(preferred.to_string());
    }
    for encoder in ENCODERS {
        if encoder == "libx264" || order.iter().any(|e| e == encoder) {
            continue;
        }
        if available.is_empty() || available.iter().any(|e| e == encoder) {
            order.push(encoder.to_string());
        }
    }
    for encoder in order {
        if encoder_works(ffmpeg, &encoder).await {
            if let Ok(mut guard) = encoder_cache().lock() {
                *guard = Some((encoder.clone(), std::time::Instant::now()));
            }
            return encoder;
        }
    }
    // 显卡这一路全不通，才退到 CPU 编码
    if let Ok(mut guard) = encoder_cache().lock() {
        *guard = Some(("libx264".to_string(), std::time::Instant::now()));
    }
    "libx264".to_string()
}

/// 开始录制，返回这次的文件名
pub async fn start(hub: Arc<Hub>, settings: RecordSettings) -> Result<String, String> {
    let gate = start_gate().lock().await;

    // 已经在录了就直接说清楚，别开第二个 ffmpeg 出来抢屏幕
    {
        let mut guard = lock();
        let busy = matches!(guard.as_mut().map(|s| s.child.try_wait()), Some(Ok(None)));
        if busy {
            return Err("已经在录了，先结束这一次再开始。".to_string());
        }
        *guard = None;
    }

    let Some(pid) = game_pid(&hub) else {
        return Err("游戏还没启动，先启动游戏再录。".to_string());
    };
    // 上一次录制留下的收尾说明，从这次开始翻篇
    remember_notice(None);

    let ffmpeg = ensure_ffmpeg(&hub).await?;
    let available = probe_encoders(&ffmpeg).await;
    let (_, fps, bitrate, width) = settings.normalized(&available);
    // 选哪一档不看清单上写着什么，看这块显卡真能不能编出画面来
    let mut encoder = resolve_encoder(&ffmpeg, &settings.encoder, &available).await;
    // 用户选的这一套就当作下次的默认值留下：插件页和启动器卡片读的是同一份
    save_settings(&hub.data_dir, &settings);

    // 认准要录哪扇窗。找窗口是同步的 Windows 调用，扔到阻塞线程池里做，
    // 别让它在 async 运行时上多占一个线程
    let window = tokio::task::spawn_blocking(move || window_title(pid))
        .await
        .ok()
        .flatten();

    // 想要的声音能不能录，得问过这台电脑才算数
    let wanted = AudioMode::parse(&settings.audio);
    let audio = match wanted {
        AudioMode::None => None,
        _ => audio_devices(&hub).await.pick(wanted),
    };
    let audio_kind = match (&audio, wanted) {
        (Some(_), wanted) => wanted,
        (None, _) => AudioMode::None,
    };
    let mut message = plan_message(window.as_deref(), wanted, audio.as_deref());

    let dir = target_dir(&settings, &hub.data_dir);
    if let Err(err) = std::fs::create_dir_all(&dir) {
        return Err(format!(
            "存录像的文件夹打不开（{}），换一个位置再试一次。",
            short(&err.to_string())
        ));
    }
    let file = unique_file(&dir, &format!("NovaLink-{}", stamp()));
    let log = hub.data_dir.join("logs").join("recorder-ffmpeg.log");
    if let Some(parent) = log.parent() {
        let _ = std::fs::create_dir_all(parent);
    }

    let target = capture_target(window.as_deref());
    let out = file.to_string_lossy().to_string();
    let spawn_with = |codec: &str| -> Result<Child, String> {
        let args = build_args(&Plan {
            target: &target,
            fps,
            bitrate,
            width,
            encoder: codec,
            audio: audio.as_deref(),
            out: &out,
        });
        let log_file = std::fs::File::create(&log).ok();
        let mut command = Command::new(&ffmpeg);
        command
            .args(&args)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(match log_file {
                Some(file) => Stdio::from(file),
                None => Stdio::null(),
            })
            .hide_console();
        command
            .spawn()
            .map_err(|_| "录制没能启动，换个编码器再试一次。".to_string())
    };

    // 编码器用不了的时候 ffmpeg 是「启动成功、马上退出」，等一下才知道成没成
    let mut child = spawn_with(&encoder)?;
    tokio::time::sleep(Duration::from_millis(700)).await;
    if child.try_wait().map(|state| state.is_some()).unwrap_or(true) {
        let _ = child.kill();
        let _ = child.wait();
        if encoder != "libx264" {
            // 显卡那一路编不出来时，最后还有 CPU 这一条路可走
            encoder = "libx264".to_string();
            message.push_str(" · 显卡编码这次没用上，改用 CPU 编码");
            child = spawn_with(&encoder)?;
            tokio::time::sleep(Duration::from_millis(700)).await;
            if child.try_wait().map(|state| state.is_some()).unwrap_or(true) {
                let _ = child.kill();
                let _ = child.wait();
                return Err(failure_hint(&log));
            }
        } else {
            return Err(failure_hint(&log));
        }
    }

    // 选的那一档跑不动、这次换了别的：把它记回「自动」，下次开窗就是对的选项
    if encoder != settings.encoder {
        let mut healed = settings.clone();
        healed.encoder = "auto".to_string();
        save_settings(&hub.data_dir, &healed);
    }

    let name = file
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    let session = Session {
        child,
        file,
        started_at: local_now_ms(),
        encoder,
        window,
        audio_kind,
        message,
        log,
    };
    {
        let mut guard = lock();
        if let Some(mut old) = guard.take() {
            // 理论上走不到：上面的检查已经把在录的挡住了。真撞上就把旧的收尾，别留下孤儿进程
            let _ = old.child.kill();
            let _ = old.child.wait();
        }
        *guard = Some(session);
    }
    drop(gate);
    Ok(name)
}

/// 结束录制：先好声好气让它自己收尾，5 秒还不走才动手关掉
pub async fn stop() -> Result<String, String> {
    let gate = start_gate();
    let _permit = gate
        .try_lock()
        .map_err(|_| "还在准备录制组件，稍等一下再结束。".to_string())?;

    let taken = { lock().take() };
    let Some(mut session) = taken else {
        return Err("现在没有在录。".to_string());
    };

    // 写一个 q：ffmpeg 收到后会写完最后的索引再退出，mp4 才是完整的
    if let Some(mut stdin) = session.child.stdin.take() {
        let _ = stdin.write_all(b"q");
        let _ = stdin.flush();
        // 关掉管道还有一层保险：读到输入结束它也会收尾
        drop(stdin);
    }

    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        match session.child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() < deadline => {
                tokio::time::sleep(Duration::from_millis(120)).await;
            }
            // 超时或问不出来：直接关掉，至少把占着的屏幕放开
            _ => {
                let _ = session.child.kill();
                let _ = session.child.wait();
                break;
            }
        }
    }

    let size = std::fs::metadata(&session.file)
        .map(|m| m.len())
        .unwrap_or(0);
    // 用户自己按的结束，录到哪儿算哪儿：这句话由这次调用的返回值带走，
    // 不必再留一份给下一次轮询重复播报
    remember_notice(None);
    if size == 0 {
        let _ = std::fs::remove_file(&session.file);
        return Err("这次录制什么都没录到，换个编码器再试一次。".to_string());
    }
    Ok(format!(
        "已存到 {}（{}）",
        session.file.display(),
        human_size(size)
    ))
}

/// 现在录没在录。顺带收一次已经自己退出的进程，免得界面一直显示「录制中」。
///
/// 录制以「游戏窗口被关掉」结束是正常收尾，不是故障：gdigrab 抓不到那扇窗就会报错退出，
/// 这时候文件已经写好了，该说的是「这段存好了」，不是「意外中断」。
pub fn state() -> RecState {
    let mut guard = lock();
    let Some(session) = guard.as_mut() else {
        let mut idle = RecState::idle();
        idle.notice = current_notice();
        return idle;
    };
    let file = session.file.to_string_lossy().to_string();
    let started_at = session.started_at;
    let encoder = session.encoder.clone();
    let window = session.window.clone().unwrap_or_default();
    let audio_kind = session.audio_kind.key().to_string();
    let message = session.message.clone();

    let ended = match session.child.try_wait() {
        Ok(None) => return RecState {
            recording: true,
            file,
            started_at,
            encoder,
            error: None,
            window,
            audio_kind,
            notice: None,
            message,
        },
        Ok(Some(status)) => Some(status.success()),
        // 问不出退出状态：进程已经不归我们管了，按中断处理
        Err(_) => Some(false),
    };

    let size = std::fs::metadata(session.file.as_path())
        .map(|m| m.len())
        .unwrap_or(0);
    let closed_by_window = !window.is_empty();
    let path = session.file.clone();
    *guard = None;

    let mut done = RecState {
        recording: false,
        file,
        started_at,
        encoder,
        error: None,
        window,
        audio_kind,
        notice: None,
        message,
    };
    if size == 0 {
        // 一分钟都没录到：文件是空的，留在磁盘上只会让用户点开一次失望
        let _ = std::fs::remove_file(&path);
        done.error = Some(if closed_by_window {
            "游戏窗口关得太快，这一段什么都没录到。".to_string()
        } else {
            "录制意外中断了，文件可能不完整。".to_string()
        });
        return done;
    }
    if !matches!(ended, Some(true)) {
        if closed_by_window {
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            let text = format!("游戏窗口关掉了，录制到此结束：{name}（{}）", human_size(size));
            remember_notice(Some(text.clone()));
            done.notice = Some(text);
        } else {
            done.error = Some("录制意外中断了，文件可能不完整。".to_string());
        }
    }
    done
}

/// 只留最后一段，报错里带路径时别把半行系统路径甩给用户
fn short(text: &str) -> String {
    let cut = text.trim();
    if cut.chars().count() <= 80 {
        return cut.to_string();
    }
    cut.chars().take(80).collect::<String>() + "…"
}

/* ------------------------------------------------------------------ *
 * 窗口不可见：录制是后台的事，不该在任务栏上多一个黑框
 * ------------------------------------------------------------------ */

trait HiddenConsole {
    fn hide_console(&mut self) -> &mut Self;
}

impl HiddenConsole for Command {
    fn hide_console(&mut self) -> &mut Self {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            self.creation_flags(0x0800_0000);
        }
        self
    }
}

trait HiddenConsoleAsync {
    fn hide_console_async(&mut self) -> &mut Self;
}

impl HiddenConsoleAsync for tokio::process::Command {
    fn hide_console_async(&mut self) -> &mut Self {
        // tokio 的 Command 自带 creation_flags，这几百毫秒的探测也不该弹一个黑框
        #[cfg(windows)]
        {
            self.creation_flags(0x0800_0000);
        }
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_fall_back_when_encoder_missing() {
        let s = RecordSettings {
            encoder: "h264_nvenc".into(),
            ..RecordSettings::default()
        };
        let (encoder, _, _, _) = s.normalized(&["libx264".to_string()]);
        assert_eq!(encoder, "libx264");
    }

    #[test]
    fn settings_are_clamped() {
        let s = RecordSettings {
            encoder: "libx264".into(),
            fps: 999,
            bitrate_kbps: 1,
            scale_width: 1919,
            ..RecordSettings::default()
        };
        let (_, fps, bitrate, width) = s.normalized(&["libx264".to_string()]);
        assert_eq!(fps, 240);
        assert_eq!(bitrate, 500);
        assert_eq!(width % 2, 0);
    }

    #[test]
    fn size_reads_like_a_sentence() {
        assert_eq!(human_size(1536), "1 KB");
        assert_eq!(human_size(3 * 1024 * 1024), "3.0 MB");
        assert!(human_size(2 * 1024 * 1024 * 1024).ends_with("GB"));
    }

    #[test]
    fn stamp_has_the_shape_of_a_file_name() {
        let text = stamp();
        assert_eq!(text.len(), 19);
        assert_eq!(&text[4..5], "-");
        assert_eq!(&text[10..11], "_");
    }

    /// 一段真实的 `-list_devices` 输出：视频段在前、声音段在后，名字都在引号里
    const DEVICE_LIST: &str = r#"ffmpeg version 7.1
[dshow @ 000001f3] "DirectShow video devices" (some may be both video and audio devices)
[dshow @ 000001f3]  "USB Video Device"
[dshow @ 000001f3]     Alternative name "@device_pnp_\\?\usb#vid_1bcf"
[dshow @ 000001f3] "DirectShow audio devices"
[dshow @ 000001f3]  "麦克风 (USB Audio Device)"
[dshow @ 000001f3]     Alternative name "@device_cm_{33D9A762}"
[dshow @ 000001f3]  "立体声混音 (Realtek(R) Audio)"
[dshow @ 000001f3]     Alternative name "@device_cm_wave_{8B1D9E3C}"
dummy: Immediate exit requested"#;

    #[test]
    fn device_list_separates_system_sound_from_microphone() {
        let (system, mic) = parse_dshow_devices(DEVICE_LIST);
        assert_eq!(system.as_deref(), Some("立体声混音 (Realtek(R) Audio)"));
        assert_eq!(mic.as_deref(), Some("麦克风 (USB Audio Device)"));
    }

    #[test]
    fn device_list_without_loopback_still_offers_the_microphone() {
        let text = "[dshow @ 0] \"DirectShow audio devices\"\n[dshow @ 0]  \"Stereo Mic (USB)\"\n";
        let (system, mic) = parse_dshow_devices(text);
        assert!(system.is_none());
        assert_eq!(mic.as_deref(), Some("Stereo Mic (USB)"));
    }

    #[test]
    fn device_list_without_audio_reports_nothing() {
        let text = "[dshow @ 0] \"DirectShow audio devices\"\n[dshow @ 0] Could not enumerate\n";
        let (system, mic) = parse_dshow_devices(text);
        assert!(system.is_none() && mic.is_none());
    }

    #[test]
    fn args_point_at_the_game_window() {
        let args = build_args(&Plan {
            target: &capture_target(Some("Minecraft 1.20.4")),
            fps: 60,
            bitrate: 12000,
            width: 1920,
            encoder: "h264_nvenc",
            audio: None,
            out: "C:/v/a.mp4",
        });
        let input = args.iter().position(|a| a == "-i").expect("-i 在");
        assert_eq!(args[input - 3], "gdigrab");
        assert_eq!(args[input - 2], "-framerate");
        assert_eq!(args[input + 1], "title=Minecraft 1.20.4");
        // 只录画面时不该出现 dshow，也不该给一条空的音轨
        assert!(!args.iter().any(|a| a == "dshow" || a == "-c:a"));
    }

    #[test]
    fn args_fall_back_to_the_whole_desktop() {
        let args = build_args(&Plan {
            target: &capture_target(None),
            fps: 30,
            bitrate: 8000,
            width: 0,
            encoder: "libx264",
            audio: None,
            out: "a.mp4",
        });
        assert_eq!(capture_target(None), "desktop");
        assert!(args.contains(&"desktop".to_string()));
        assert!(!args.iter().any(|a| a == "-vf"));
    }

    #[test]
    fn args_capture_the_chosen_sound() {
        let device = "立体声混音 (Realtek(R) Audio)";
        let args = build_args(&Plan {
            target: "desktop",
            fps: 60,
            bitrate: 12000,
            width: 1280,
            encoder: "libx264",
            audio: Some(device),
            out: "a.mp4",
        });
        assert!(args.contains(&format!("audio={device}")));
        assert!(args.windows(2).any(|w| w[0] == "-c:a" && w[1] == "aac"));
        assert!(args.windows(2).any(|w| w[0] == "-b:a" && w[1] == "192k"));
        assert!(args.contains(&"-shortest".to_string()));
        // 声音设备排在画面之后：ffmpeg 按输入顺序映射流，画面必须是第 0 条
        let desktop = args.iter().position(|a| a == "desktop").unwrap();
        let dshow = args.iter().position(|a| a == "dshow").unwrap();
        assert!(desktop < dshow);
        // 输出文件永远在最后
        assert_eq!(args.last().map(String::as_str), Some("a.mp4"));
    }

    #[test]
    fn message_admits_when_the_wanted_sound_is_missing() {
        let text = plan_message(Some("Minecraft"), AudioMode::System, None);
        assert!(text.contains("只录游戏窗口「Minecraft」"));
        assert!(text.contains("只录画面"));

        let quiet = plan_message(None, AudioMode::None, None);
        assert!(text_covers(&quiet, ["整块屏幕", "不录声音"]));

        let full = plan_message(Some("Minecraft"), AudioMode::System, Some("立体声混音"));
        assert!(full.contains("声音：立体声混音"));
    }

    #[test]
    fn audio_mode_reads_what_the_interface_sends() {
        assert_eq!(AudioMode::parse("system"), AudioMode::System);
        assert_eq!(AudioMode::parse(" MIC "), AudioMode::Mic);
        assert_eq!(AudioMode::parse("none"), AudioMode::None);
        // 认不出来的值只能当作「不录」，不能瞎录一段用户没要的声音
        assert_eq!(AudioMode::parse(""), AudioMode::None);
        assert_eq!(AudioMode::parse("bogus"), AudioMode::None);
    }

    fn text_covers(text: &str, needles: [&str; 2]) -> bool {
        needles.iter().all(|n| text.contains(n))
    }
}
