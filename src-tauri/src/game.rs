//! 盯着游戏进程：还在跑、已经退出、还是崩了，都要能说清楚。

use std::path::{Path, PathBuf};
use std::process::Child;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;

pub struct Running {
    pub child: Child,
    pub version: String,
    pub started: u64,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Crash {
    /// 崩溃大类，界面上直接当标题用
    pub kind: String,
    pub summary: String,
    pub report: String,
}

#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct GameState {
    pub running: bool,
    pub pid: u32,
    pub version: String,
    pub started: u64,
    pub exited: bool,
    pub exit_code: Option<i32>,
    pub crash: Option<Crash>,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// 崩溃报告里最有用的两行：Description 和第一个异常。
pub fn read_crash(game: &Path, since: u64) -> Option<Crash> {
    let dir = game.join("crash-reports");
    let newest = std::fs::read_dir(&dir)
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let meta = entry.metadata().ok()?;
            let modified = meta.modified().ok()?;
            let stamp = modified.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64;
            (stamp + 120_000 > since).then_some((stamp, entry.path()))
        })
        .max_by_key(|(stamp, _)| *stamp)?;

    let text = std::fs::read_to_string(&newest.1).ok()?;
    let mut description = String::new();
    let mut exception = String::new();
    for line in text.lines() {
        if description.is_empty() {
            if let Some(rest) = line.trim().strip_prefix("Description:") {
                description = rest.trim().to_string();
            }
        }
        if exception.is_empty() {
            let trimmed = line.trim();
            let looks_like_throw = trimmed.contains("Exception")
                || trimmed.contains("Error")
                || trimmed.starts_with("java.");
            if looks_like_throw && trimmed.contains(':') {
                exception = trimmed.to_string();
            }
        }
        if !description.is_empty() && !exception.is_empty() {
            break;
        }
    }

    let kind = if exception.contains("OutOfMemoryError") {
        "内存不够"
    } else if exception.contains("UnsupportedClassVersionError") || exception.contains("ClassFormatError") {
        "Java 版本不对"
    } else if exception.contains("LWJGL") || exception.contains("OpenGL") || exception.contains("GLFW") {
        "显卡驱动或图形环境"
    } else if exception.contains("ModResolutionException") || exception.contains("MissingOrRemoved") {
        "模组冲突或缺失"
    } else if exception.contains("IllegalArgumentException") || exception.contains("Argument parsing") {
        "启动参数不对"
    } else if !exception.is_empty() {
        "游戏内部出错"
    } else {
        "游戏异常退出"
    };

    Some(Crash {
        kind: kind.to_string(),
        summary: if description.is_empty() {
            exception
        } else if exception.is_empty() {
            description
        } else {
            format!("{description} —— {exception}")
        },
        report: newest.1.to_string_lossy().to_string(),
    })
}

pub fn log_tail(path: &Path, lines: usize) -> String {
    let Ok(text) = std::fs::read_to_string(path) else {
        return String::new();
    };
    let all: Vec<&str> = text.lines().collect();
    let start = all.len().saturating_sub(lines);
    all[start..].join("\n")
}

pub fn state(slot: &mut Option<Running>, game: &Path, version: &str) -> GameState {
    let Some(running) = slot.as_mut() else {
        return GameState::default();
    };
    match running.child.try_wait() {
        Ok(None) => GameState {
            running: true,
            pid: running.child.id(),
            version: running.version.clone(),
            started: running.started,
            ..Default::default()
        },
        Ok(Some(status)) => {
            let started = running.started;
            let version = running.version.clone();
            *slot = None;
            let crash = read_crash(game, started);
            GameState {
                running: false,
                pid: 0,
                version,
                started,
                exited: true,
                exit_code: status.code(),
                crash: crash.or_else(|| {
                    (!status.success()).then(|| Crash {
                        kind: "游戏异常退出".into(),
                        summary: format!("游戏自己退出了（代码 {:?}），没留下崩溃报告。", status.code()),
                        report: String::new(),
                    })
                }),
            }
        }
        Err(_) => {
            *slot = None;
            GameState {
                exited: true,
                version: version.to_string(),
                ..Default::default()
            }
        }
    }
}

pub fn kill(slot: &mut Option<Running>) -> Result<(), String> {
    let Some(running) = slot.as_mut() else {
        return Err("游戏没有在运行".to_string());
    };
    running
        .child
        .kill()
        .map_err(|_| "没能关掉游戏，再试一次。".to_string())?;
    Ok(())
}

pub fn started_at() -> u64 {
    now()
}

pub fn crash_log_path(game: &Path, version: &str) -> PathBuf {
    game.join("versions").join(version).join("lumen-last.log")
}