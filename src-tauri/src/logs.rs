//! 游戏报错日志分析：日志动辄几 MB，界面上只需要一句结论和一条原文。
//!
//! 这里只从文件尾部读一段（`TAIL_LIMIT`），行号按平均行长估算；
//! 每条结论都带着触发它的原文行，前端拿这段英文去做翻译。

#![allow(dead_code)] // 命令在 lib.rs 里注册，模块本身不关心哪条入口已经接线

use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

/// 只读日志的最后这么多字节。装了几十个模组的日志几 MB，整份读会拖慢界面。
const TAIL_LIMIT: u64 = 400 * 1024;
/// 崩溃报告只需要开头这一段：Description 永远在最前面。
const CRASH_PREFIX: u64 = 16 * 1024;
/// 一条原文最多留这么多字，超长堆栈行前端也翻译不完。
const EVIDENCE_LIMIT: usize = 500;
/// 同一类问题最多留几条：二十条 ClassNotFound 只会刷屏。
const PER_KIND_LIMIT: usize = 3;
/// 整份结论的上限。
const FINDINGS_LIMIT: usize = 8;
/// 末尾原文给前端看多少行。
const TAIL_LINES: usize = 40;
/// 崩溃报告和日志相隔这么久以内，才算同一场事故。
const CRASH_FRESH_MS: u64 = 10_000;
/// 有模组在的情况下补一句：先排除"模组凑一起才崩"这个最常见的原因。
const MOD_HINT: &str = "；先只留必要模组试一次，能启动就说明是模组装一起才崩的";

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    /// java | heap | mod | graphics | auth | network | crash | mixin | unknown
    pub kind: String,
    /// 一句话中文结论
    pub title: String,
    /// 触发它的原始英文行，前端拿这段去翻译
    pub evidence: String,
    /// 中文建议
    pub advice: String,
    /// 出现在第几行（0 表示不明）
    pub line: u32,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct LogReport {
    /// lumen | latest | crash，一份日志都没找到时是 none
    pub source: String,
    pub path: String,
    pub bytes: u64,
    pub lines: u32,
    pub findings: Vec<Finding>,
    /// 最后 40 行原文，前端直接显示
    pub tail: Vec<String>,
    pub mod_count: u32,
}

/// 一条规则就是一句结论的判据：命中 `any` 里的词，并且（如果写了 `also`）还要再命中其中一个。
///
/// 拆成两组是因为有些词太常见：日志里出现 `OpenGL` 往往只是硬件信息，
/// 得同时看到出错迹象才算数；`401` 也只有在 HTTP 上下文里才是登录问题。
struct Rule {
    kind: &'static str,
    title: &'static str,
    advice: &'static str,
    any: &'static [&'static str],
    also: &'static [&'static str],
}

const fn rule(
    kind: &'static str,
    title: &'static str,
    advice: &'static str,
    any: &'static [&'static str],
    also: &'static [&'static str],
) -> Rule {
    Rule {
        kind,
        title,
        advice,
        any,
        also,
    }
}

const GRAPHICS_TITLE: &str = "显卡或图形环境有问题";
const GRAPHICS_ADVICE: &str = "先更新显卡驱动；还不行就把光影和画面特效关掉再进";
const MIXIN_TITLE: &str = "模组注入冲突";
const MIXIN_ADVICE: &str = "同样的地方被两个模组改到了，先把最近装的模组去掉再试";
const AUTH_TITLE: &str = "登录凭据失效";
const AUTH_ADVICE: &str = "退出登录再重新登录一次，然后启动游戏";

/// 从上到下匹配，先命中的赢：堆内存排在 Java 前面，因为 OOM 的文本里也常带 java.lang。
const RULES: &[Rule] = &[
    rule(
        "heap",
        "内存不够",
        "把内存上限调大一点（比如 4G），或者少装几个模组",
        &[
            "outofmemoryerror",
            "gc overhead limit exceeded",
            "java heap space",
        ],
        &[],
    ),
    rule(
        "java",
        "Java 版本不对",
        "这个版本要新一点的 Java，换一份（比如 Java 21）再试一次",
        &[
            "unsupportedclassversionerror",
            "class file version",
            "has been compiled by a more recent version",
            "requires java",
            "需要 java",
        ],
        &[],
    ),
    rule(
        "mod",
        "模组和游戏版本对不上",
        "把最近新加的模组先去掉，或者换成和这个游戏版本对应的那一份",
        &[
            "classnotfoundexception",
            "noclassdeffounderror",
            "nosuchmethoderror",
            "nosuchfielderror",
            "modresolutionexception",
            "missingorremoved",
            "incompatible mod",
        ],
        &[],
    ),
    rule(
        "mod",
        "文件损坏",
        "这个文件没下载完整，把它删掉重新装一遍",
        &[
            "zip end header not found",
            "invalid or corrupt jarfile",
            "corrupted",
        ],
        &[],
    ),
    rule(
        "mixin",
        MIXIN_TITLE,
        MIXIN_ADVICE,
        &["mixin"],
        &["exception", "error", "failed"],
    ),
    rule(
        "mixin",
        MIXIN_TITLE,
        MIXIN_ADVICE,
        &[
            "mixin apply failed",
            "mixin apply error",
            "failed to apply mixin",
            "mixin injection failure",
            "mixintransformererror",
        ],
        &[],
    ),
    rule(
        "graphics",
        GRAPHICS_TITLE,
        GRAPHICS_ADVICE,
        &[
            "glfw",
            "pixel format not accelerated",
            "failed to create window",
            "exception_access_violation",
            "wgl",
        ],
        &[],
    ),
    rule(
        "graphics",
        GRAPHICS_TITLE,
        GRAPHICS_ADVICE,
        &["opengl"],
        &[
            "error",
            "fail",
            "unsupported",
            "not supported",
            "invalid",
            "exception",
            "not available",
            "could not",
        ],
    ),
    rule(
        "auth",
        AUTH_TITLE,
        AUTH_ADVICE,
        &[
            "invalid session",
            "failed to verify username",
            "authentication",
            "invalid credentials",
            "session expired",
            "401 unauthorized",
            "403 forbidden",
        ],
        &[],
    ),
    rule(
        "auth",
        AUTH_TITLE,
        AUTH_ADVICE,
        &["401", "403"],
        &["http", "status", "unauthorized", "forbidden", "token"],
    ),
    rule(
        "network",
        "网络连不上",
        "检查一下网络（代理、VPN 先关掉），再重新进服",
        &[
            "unknownhostexception",
            "connection refused",
            "timed out",
            "failed to connect",
            "connectexception",
            "sockettimeoutexception",
            "network is unreachable",
            "connection reset",
            "sslhandshakeexception",
            "no route to host",
        ],
        &[],
    ),
];

impl Rule {
    fn hits(&self, lower: &str) -> bool {
        let hit_any = self.any.iter().any(|needle| lower.contains(needle));
        let hit_also = self.also.is_empty() || self.also.iter().any(|needle| lower.contains(needle));
        hit_any && hit_also
    }
}

/// 崩溃报告里 `Description:` 的中文化。
const CRASH_TITLES: &[(&str, &str)] = &[
    ("initializing game", "游戏初始化时崩了"),
    ("loading terrain", "加载地形时崩了"),
    ("generating new chunk", "生成新地块时崩了"),
    ("rendering overlay", "画面叠加内容渲染时崩了"),
    ("rendering screen", "界面渲染时崩了"),
    ("rendering level", "渲染世界画面时崩了"),
    ("ticking entity", "世界里某个生物出错"),
    ("ticking block entity", "世界里某个方块出错"),
    ("ticking player", "玩家身上出了错"),
    ("ticking memory connection", "联机数据出错"),
    ("server thread", "联机服务这边崩了"),
    ("server tick loop", "联机循环里出错了"),
    ("updating screen events", "界面操作时崩了"),
    ("saving chunks", "保存存档时崩了"),
    ("saving world", "保存存档时崩了"),
    ("manually triggered debug crash", "手动触发的调试崩溃"),
    ("unreported exception", "游戏遇到了没被处理的异常"),
    ("exception in thread", "游戏线程出错了"),
    ("exception ticking world", "世界运行的时候出错了"),
    ("exception in server tick", "联机循环里出错了"),
];

/// 分析这个游戏目录里"最近一次启动"的日志，给出一组能直接显示在界面上的结论。
///
/// 有 `version` 时优先看启动器自己记的 `versions/<id>/lumen-last.log`；
/// 哪份更新看哪份，崩溃报告离日志够近的话会额外补一条 `crash`。
pub fn analyze(game: &Path, version: Option<&str>) -> LogReport {
    let mod_count = count_mods(game);
    let crash = crash_report(game);

    let Some(pick) = pick_log(game, version, crash.as_ref()) else {
        return missing_report(
            mod_count,
            "还没找到日志",
            "先启动一次游戏，日志会自己写进游戏目录，回来再看",
        );
    };

    let Some(tail) = read_tail(&pick.path, TAIL_LIMIT) else {
        return missing_report(
            mod_count,
            "这份日志打不开",
            "文件可能还被游戏占着，等它彻底退出后再试一次",
        );
    };

    let all: Vec<&str> = tail.text.lines().collect();
    let (mut findings, fallback) = scan(&all, tail.first_line);

    if let Some(info) = crash.as_ref() {
        let same_run = info.mtime + CRASH_FRESH_MS >= pick.mtime;
        let already = findings.iter().any(|finding| finding.kind == "crash");
        if !info.line.is_empty() && !already && (pick.source == "crash" || same_run) {
            findings.push(Finding {
                kind: "crash".to_string(),
                title: crash_title(&info.description),
                evidence: clip(&info.line),
                advice: "崩溃报告里 Description 下面的几行写着具体是哪一块出的错；把最近装的模组先去掉再试一次"
                    .to_string(),
                line: description_line_in(&all, tail.first_line),
            });
        }
    }

    // 模组凑一起才崩是最常见的情况，有模组在就把这句补上。
    if mod_count > 0 {
        for finding in findings.iter_mut() {
            if finding.kind == "mod" || finding.kind == "mixin" {
                add_mod_hint(finding);
            }
        }
    }

    findings.sort_by_key(|finding| rank(&finding.kind));
    findings.truncate(FINDINGS_LIMIT);

    // 什么规则都没命中、但日志里确实抛了异常，才用兜底结论，免得正常日志被误报。
    if findings.is_empty() {
        if let Some(finding) = fallback {
            findings.push(finding);
        }
    }

    let tail_from = all.len().saturating_sub(TAIL_LINES);
    LogReport {
        source: pick.source.to_string(),
        path: absolute(&pick.path),
        bytes: tail.bytes,
        lines: tail.total_lines,
        findings,
        tail: all[tail_from..]
            .iter()
            .map(|line| line.to_string())
            .collect(),
        mod_count,
    }
}

/// 这个游戏目录里有哪几份日志可看，返回 `(说明, 绝对路径)`，前端拿去让人选。
pub fn available_logs(game: &Path, version: Option<&str>) -> Vec<(String, String)> {
    let mut logs = Vec::new();
    if let Some(path) = lumen_log(game, version) {
        push_log(&mut logs, "启动器记录（这次启动的完整输出）", &path);
    }
    push_log(
        &mut logs,
        "游戏自己的日志",
        &game.join("logs").join("latest.log"),
    );
    if let Some(info) = crash_report(game) {
        let name = info
            .path
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| "崩溃报告".to_string());
        push_log(&mut logs, &format!("崩溃报告（{name}）"), &info.path);
    }
    logs
}

fn push_log(logs: &mut Vec<(String, String)>, label: &str, path: &Path) {
    if file_stamp(path).is_some() {
        logs.push((label.to_string(), absolute(path)));
    }
}

/* ---------------- 挑日志 ---------------- */

struct Pick {
    source: &'static str,
    path: PathBuf,
    mtime: u64,
}

/// 只认"存在、是文件、而且不是空的"：游戏刚开就被关掉会留下 0 字节的日志。
fn file_stamp(path: &Path) -> Option<u64> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() == 0 {
        return None;
    }
    ms(meta.modified().ok()?)
}

fn lumen_log(game: &Path, version: Option<&str>) -> Option<PathBuf> {
    // 说清楚了是哪个版本，就只认那一份：把别的版本的毛病算到这次头上最误导人。
    if let Some(id) = version {
        let id = id.trim();
        if !id.is_empty() {
            return Some(game.join("versions").join(id).join("lumen-last.log"));
        }
    }
    // 没给版本时挑最近写过的那份，总比一份都不看好。
    std::fs::read_dir(game.join("versions"))
        .ok()?
        .filter_map(Result::ok)
        .map(|entry| entry.path().join("lumen-last.log"))
        .filter_map(|path| file_stamp(&path).map(|mtime| (mtime, path)))
        .max_by_key(|(mtime, _)| *mtime)
        .map(|(_, path)| path)
}

/// 同一时刻写下的几份日志里，启动器记的那份最贴近"这次启动发生了什么"。
fn pick_log(game: &Path, version: Option<&str>, crash: Option<&CrashReport>) -> Option<Pick> {
    let mut candidates: Vec<(u8, Pick)> = Vec::new();
    if let Some(path) = lumen_log(game, version) {
        if let Some(mtime) = file_stamp(&path) {
            candidates.push((
                3,
                Pick {
                    source: "lumen",
                    path,
                    mtime,
                },
            ));
        }
    }
    let latest = game.join("logs").join("latest.log");
    if let Some(mtime) = file_stamp(&latest) {
        candidates.push((
            2,
            Pick {
                source: "latest",
                path: latest,
                mtime,
            },
        ));
    }
    if let Some(info) = crash {
        candidates.push((
            1,
            Pick {
                source: "crash",
                path: info.path.clone(),
                mtime: info.mtime,
            },
        ));
    }
    candidates
        .into_iter()
        .max_by_key(|(priority, pick)| (pick.mtime, *priority))
        .map(|(_, pick)| pick)
}

/* ---------------- 崩溃报告 ---------------- */

struct CrashReport {
    path: PathBuf,
    mtime: u64,
    /// `Description: ...` 原样一行，给前端翻译
    line: String,
    /// 冒号后面的英文描述
    description: String,
}

fn crash_report(game: &Path) -> Option<CrashReport> {
    let (mtime, path) = std::fs::read_dir(game.join("crash-reports"))
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let meta = entry.metadata().ok()?;
            if !meta.is_file() || meta.len() == 0 {
                return None;
            }
            Some((ms(meta.modified().ok()?)?, entry.path()))
        })
        .max_by_key(|(mtime, _)| *mtime)?;

    let head = read_head(&path, CRASH_PREFIX).unwrap_or_default();
    let mut line = String::new();
    let mut description = String::new();
    for raw in head.lines() {
        if let Some(rest) = raw.trim().strip_prefix("Description:") {
            line = raw.trim().to_string();
            description = rest.trim().to_string();
            break;
        }
    }
    Some(CrashReport {
        path,
        mtime,
        line,
        description,
    })
}

/// 崩溃报告自己作为被分析的日志时，Description 的行号是能算出来的，不必留 0。
fn description_line_in(lines: &[&str], first_line: u32) -> u32 {
    lines
        .iter()
        .position(|line| line.trim().starts_with("Description:"))
        .map(|idx| first_line.saturating_add(idx as u32 + 1))
        .unwrap_or(0)
}

fn crash_title(description: &str) -> String {
    let lower = description.to_lowercase();
    CRASH_TITLES
        .iter()
        .find(|(needle, _)| lower.contains(needle))
        .map(|(_, title)| title.to_string())
        .unwrap_or_else(|| "游戏崩了".to_string())
}

/* ---------------- 读文件 ---------------- */

struct Tail {
    /// 文件总字节
    bytes: u64,
    /// 估算出的整份日志行数
    total_lines: u32,
    /// 读到的尾部原文
    text: String,
    /// 这段原文第一行在整份日志里的行号（1 起）
    first_line: u32,
}

fn read_tail(path: &Path, limit: u64) -> Option<Tail> {
    let mut file = std::fs::File::open(path).ok()?;
    let bytes = file.metadata().ok()?.len();
    let start = bytes.saturating_sub(limit);

    // 从中间截会切掉半行：看一眼前一个字节是不是换行，才知道要不要丢掉首行。
    let mut aligned = start == 0;
    if start > 0 {
        file.seek(SeekFrom::Start(start - 1)).ok()?;
        let mut probe = [0u8; 1];
        file.read_exact(&mut probe).ok()?;
        aligned = probe[0] == b'\n';
    }

    let mut buf = Vec::new();
    let mut chunk = [0u8; 16 * 1024];
    loop {
        match file.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
            Err(_) => break, // 读一半出错也照样分析已经拿到的那部分
        }
    }

    let mut text = String::from_utf8_lossy(&buf).to_string();
    if !aligned {
        match text.find('\n') {
            Some(cut) => {
                text.drain(..=cut);
            }
            None => text.clear(),
        }
    }

    let tail_lines = text.lines().count() as u32;
    let newlines = text.bytes().filter(|byte| *byte == b'\n').count() as u64;
    let total_lines = if start == 0 {
        // 整份都读了，行数是准的
        (newlines + u64::from(!text.is_empty() && !text.ends_with('\n')))
            .min(u32::MAX as u64) as u32
    } else {
        // 只读了尾巴，用这段的平均行长反推总行数：够定位，也不用把整份扫一遍
        let avg = if newlines == 0 {
            text.len() as f64
        } else {
            text.len() as f64 / newlines as f64
        };
        let estimated = if avg < 1.0 {
            tail_lines as f64
        } else {
            bytes as f64 / avg
        };
        estimated.min(u32::MAX as f64) as u32
    };

    Some(Tail {
        bytes,
        total_lines,
        text,
        first_line: total_lines.saturating_sub(tail_lines),
    })
}

fn read_head(path: &Path, limit: u64) -> Option<String> {
    let file = std::fs::File::open(path).ok()?;
    let mut buf = Vec::new();
    // 读到一半出错也要留着已经拿到的部分：Description 在最前面，通常已经够了。
    let _ = file.take(limit).read_to_end(&mut buf);
    Some(String::from_utf8_lossy(&buf).to_string())
}

/* ---------------- 规则匹配 ---------------- */

fn scan(lines: &[&str], first_line: u32) -> (Vec<Finding>, Option<Finding>) {
    let mut found: Vec<Finding> = Vec::new();
    let mut per_kind: HashMap<&'static str, Vec<String>> = HashMap::new();
    let mut throw: Option<Finding> = None;
    let mut frame: Option<Finding> = None;

    for (idx, raw) in lines.iter().enumerate() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        let number = first_line.saturating_add(idx as u32 + 1);
        let lower = line.to_lowercase();

        if let Some(rule) = RULES.iter().find(|rule| rule.hits(&lower)) {
            let evidence = clip(line);
            let key: String = evidence.chars().take(80).collect();
            let bucket = per_kind.entry(rule.kind).or_default();
            if bucket.len() < PER_KIND_LIMIT && !bucket.contains(&key) {
                bucket.push(key);
                found.push(Finding {
                    kind: rule.kind.to_string(),
                    title: rule.title.to_string(),
                    evidence,
                    advice: rule.advice.to_string(),
                    line: number,
                });
            }
            continue;
        }

        if throw.is_none() && looks_like_throw(&lower) {
            throw = Some(unknown(number, clip(line)));
        } else if frame.is_none() && is_game_frame(&lower) {
            frame = Some(unknown(number, clip(line)));
        }
    }

    (found, throw.or(frame))
}

/// 日志行前头常带着 `[12:03:24] [main/ERROR]: `，判断"出了什么事"之前先剥掉这段。
fn body(lower: &str) -> &str {
    lower
        .rsplit_once("]: ")
        .map(|(_, rest)| rest)
        .unwrap_or(lower)
}

fn looks_like_throw(lower: &str) -> bool {
    let body = body(lower);
    body.starts_with("caused by:")
        || body.starts_with("java.")
        || body.starts_with("exception in thread")
        || body.contains("uncaught exception")
        || body.contains("exception:")
}

fn is_game_frame(lower: &str) -> bool {
    body(lower).starts_with("at net.minecraft")
}

fn unknown(line: u32, evidence: String) -> Finding {
    Finding {
        kind: "unknown".to_string(),
        title: "游戏内部出错了".to_string(),
        evidence,
        advice: "把这份日志发给作者，或者先只留必要模组再试一次".to_string(),
        line,
    }
}

/// 严重度：崩溃和启动级的问题排前面，网络这类先放后面。
fn rank(kind: &str) -> u8 {
    match kind {
        "crash" => 0,
        "heap" => 1,
        "java" => 2,
        "mixin" => 3,
        "mod" => 4,
        "graphics" => 5,
        "auth" => 6,
        "network" => 7,
        _ => 8,
    }
}

fn add_mod_hint(finding: &mut Finding) {
    if !finding.advice.contains("先只留必要模组") {
        finding.advice.push_str(MOD_HINT);
    }
}

/* ---------------- 杂项 ---------------- */

fn count_mods(game: &Path) -> u32 {
    let Ok(entries) = std::fs::read_dir(game.join("mods")) else {
        return 0;
    };
    entries
        .flatten()
        .filter(|entry| {
            entry
                .file_type()
                .map(|kind| kind.is_file())
                .unwrap_or(false)
                && entry
                    .path()
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .map(|ext| ext.eq_ignore_ascii_case("jar"))
                    .unwrap_or(false)
        })
        .count() as u32
}

fn missing_report(mod_count: u32, title: &str, advice: &str) -> LogReport {
    LogReport {
        source: "none".to_string(),
        mod_count,
        findings: vec![Finding {
            kind: "unknown".to_string(),
            title: title.to_string(),
            evidence: String::new(),
            advice: advice.to_string(),
            line: 0,
        }],
        ..Default::default()
    }
}

fn clip(line: &str) -> String {
    match line.char_indices().nth(EVIDENCE_LIMIT) {
        Some((cut, _)) => format!("{}…", &line[..cut]),
        None => line.to_string(),
    }
}

fn absolute(path: &Path) -> String {
    if path.is_absolute() {
        return path.to_string_lossy().to_string();
    }
    std::env::current_dir()
        .map(|dir| dir.join(path).to_string_lossy().to_string())
        .unwrap_or_else(|_| path.to_string_lossy().to_string())
}

fn ms(time: SystemTime) -> Option<u64> {
    time.duration_since(UNIX_EPOCH)
        .ok()
        .map(|elapsed| elapsed.as_millis() as u64)
}
