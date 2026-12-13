//! 全局进度：所有耗时操作都挂到这里，界面只认这一条通道。
//!
//! 除了做了多少，界面还要显示「现在多快」——进度条上的读数不该让人盯着猜。

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::history;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

pub const EVENT: &str = "progress://update";

/// 两次采样至少隔这么久，否则读数会被抖动的网络放大成噪声
const SPEED_WINDOW: Duration = Duration::from_millis(400);

#[derive(Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TaskState {
    Running,
    Done,
    Error,
    Cancelled,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub label: String,
    pub phase: String,
    pub done: u64,
    pub total: u64,
    /// 每秒多少字节，界面自己换成 MB/s
    pub speed: u64,
    pub state: TaskState,
    /// 没成功时的原因：界面要能说清「卡在哪一步」，而不是只丢一句「中断」
    pub error: String,
}

struct Sample {
    done: u64,
    at: Instant,
    ema: f64,
}

pub struct Progress {
    app: AppHandle,
    /// 任务一结束就往这里的历史里补一条：进度页的「历史」靠它，光靠内存留不住。
    dir: PathBuf,
    tasks: Mutex<HashMap<String, Task>>,
    speeds: Mutex<HashMap<String, Sample>>,
    cancel: Mutex<HashMap<String, Arc<AtomicBool>>>,
    started: Mutex<HashMap<String, Instant>>,
    /// 一条任务只会被记一次：取消之后协程收尾还会报一次失败，不能落两条。
    recorded: Mutex<HashSet<String>>,
    last: Mutex<Instant>,
}

impl Progress {
    pub fn new(app: AppHandle, dir: PathBuf) -> Self {
        Self {
            app,
            dir,
            tasks: Mutex::new(HashMap::new()),
            speeds: Mutex::new(HashMap::new()),
            cancel: Mutex::new(HashMap::new()),
            started: Mutex::new(HashMap::new()),
            recorded: Mutex::new(HashSet::new()),
            last: Mutex::new(Instant::now() - Duration::from_secs(1)),
        }
    }

    /// 有没有同类的任务还在跑（同一个版本连点两次安装时用来挡住第二次）
    pub fn running_prefix(&self, prefix: &str) -> Option<String> {
        self.tasks
            .lock()
            .unwrap()
            .values()
            .find(|t| matches!(t.state, TaskState::Running) && t.id.starts_with(prefix))
            .map(|t| t.label.clone())
    }

    /// 开一个任务，返回取消令牌
    pub fn begin(self: &Arc<Self>, id: &str, label: &str) -> Arc<AtomicBool> {
        let flag = Arc::new(AtomicBool::new(false));
        self.cancel.lock().unwrap().insert(id.to_string(), flag.clone());
        self.tasks.lock().unwrap().insert(
            id.to_string(),
            Task {
                id: id.to_string(),
                label: label.to_string(),
                phase: "准备中".into(),
                done: 0,
                total: 0,
                speed: 0,
                state: TaskState::Running,
                error: String::new(),
            },
        );
        self.speeds.lock().unwrap().insert(
            id.to_string(),
            Sample {
                done: 0,
                at: Instant::now(),
                ema: 0.0,
            },
        );
        self.started
            .lock()
            .unwrap()
            .insert(id.to_string(), Instant::now());
        self.flush(true);
        flag
    }

    /// 一条任务的结局补进历史：进度页的「历史」读的就是这份文件。
    /// 写不进去只当没记上，绝不反过来影响任务本身。
    fn record(&self, id: &str, ok: bool, detail: &str) {
        let mut recorded = self.recorded.lock().unwrap();
        if !recorded.insert(id.to_string()) {
            return;
        }
        drop(recorded);
        let task = self.tasks.lock().unwrap().get(id).cloned();
        let Some(task) = task else { return };
        let ms = self
            .started
            .lock()
            .unwrap()
            .remove(id)
            .map(|at| at.elapsed().as_millis() as u64);
        let at = history::now_ms();
        let _ = history::append(
            &self.dir,
            &history::HistoryEvent {
                id: history::new_id(at),
                at,
                kind: kind_of(&task.label).to_string(),
                title: task.label.clone(),
                detail: detail.to_string(),
                ok: Some(ok),
                ms,
            },
        );
    }

    pub fn phase(self: &Arc<Self>, id: &str, phase: &str) {
        // 只换阶段名，数字接着往上走：整个安装是一条总进度，不该每段回到 0
        if let Some(t) = self.tasks.lock().unwrap().get_mut(id) {
            t.phase = phase.to_string();
            t.speed = 0;
        }
        if let Some(s) = self.speeds.lock().unwrap().get_mut(id) {
            s.done = 0;
            s.at = Instant::now();
            s.ema = 0.0;
        }
        self.flush(true);
    }

    pub fn total(self: &Arc<Self>, id: &str, total: u64) {
        // 这一阶段的量加在已经走过的量上面，进度条就不会往回跳
        if let Some(t) = self.tasks.lock().unwrap().get_mut(id) {
            t.total = t.done.saturating_add(total);
        }
        if let Some(s) = self.speeds.lock().unwrap().get_mut(id) {
            s.done = 0;
            s.at = Instant::now();
            s.ema = 0.0;
        }
        self.flush(true);
    }

    pub fn bump(self: &Arc<Self>, id: &str, n: u64) {
        if let Some(t) = self.tasks.lock().unwrap().get_mut(id) {
            t.done = t.done.saturating_add(n).min(t.total.max(t.done + n));
        }
        self.flush(false);
    }

    /// 只换一句说明，进度数字继续往上走
    pub fn detail(self: &Arc<Self>, id: &str, phase: &str) {
        if let Some(t) = self.tasks.lock().unwrap().get_mut(id) {
            t.phase = phase.to_string();
        }
        self.flush(false);
    }

    pub fn is_cancelled(&self, id: &str) -> bool {
        self.cancel
            .lock()
            .unwrap()
            .get(id)
            .map(|f| f.load(Ordering::SeqCst))
            .unwrap_or(false)
    }

    pub fn finish(self: &Arc<Self>, id: &str) {
        if let Some(t) = self.tasks.lock().unwrap().get_mut(id) {
            t.state = TaskState::Done;
            t.phase = "完成".into();
            t.done = t.total.max(t.done);
            t.speed = 0;
        }
        self.cancel.lock().unwrap().remove(id);
        self.speeds.lock().unwrap().remove(id);
        self.flush(true);
        self.record(id, true, "完成");
        self.forget_later(id);
    }

    pub fn fail(self: &Arc<Self>, id: &str) {
        self.fail_with(id, "中断");
    }

    /// 失败时把真实原因留下：界面要能说清是哪一步、为什么，而不是只有「中断」两个字
    pub fn fail_with(self: &Arc<Self>, id: &str, message: &str) {
        if let Some(t) = self.tasks.lock().unwrap().get_mut(id) {
            t.state = TaskState::Error;
            t.phase = "中断".into();
            t.speed = 0;
            t.error = message.to_string();
        }
        self.cancel.lock().unwrap().remove(id);
        self.speeds.lock().unwrap().remove(id);
        self.flush(true);
        self.record(id, false, message);
        self.forget_later(id);
    }

    /// 现在卡在哪一步（失败时拼进原因，界面才知道是哪一段没成）
    pub fn phase_of(&self, id: &str) -> String {
        self.tasks
            .lock()
            .unwrap()
            .get(id)
            .map(|t| t.phase.clone())
            .unwrap_or_default()
    }

    pub fn snapshot(&self) -> Vec<Task> {        let mut list: Vec<Task> = self.tasks.lock().unwrap().values().cloned().collect();
        list.sort_by(|a, b| a.id.cmp(&b.id));
        list
    }

    pub fn cancel(self: &Arc<Self>, id: &str) {
        if let Some(flag) = self.cancel.lock().unwrap().get(id) {
            flag.store(true, Ordering::SeqCst);
        }
        // 先让界面立刻看到「已停下」，不必等下载协程自己退出
        if let Some(t) = self.tasks.lock().unwrap().get_mut(id) {
            t.state = TaskState::Cancelled;
            t.phase = "已停下".into();
            t.speed = 0;
        }
        self.speeds.lock().unwrap().remove(id);
        self.flush(true);
        self.record(id, false, "已停下");
        self.forget_later(id);
    }

    /// 已完成的任务在界面上留一会儿再消失，避免一闪而过
    fn forget_later(self: &Arc<Self>, id: &str) {
        let me = Arc::clone(self);
        let key = id.to_string();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(2));
            me.tasks.lock().unwrap().remove(&key);
            let _ = me.app.emit(EVENT, me.snapshot());
        });
    }

    /// 算一下每条在跑的任务现在多快，顺手把读数写回任务
    fn sample_speeds(&self) {
        let mut readings: Vec<(String, u64)> = Vec::new();
        {
            let mut speeds = self.speeds.lock().unwrap();
            let tasks = self.tasks.lock().unwrap();
            for (id, task) in tasks.iter() {
                if task.state != TaskState::Running {
                    continue;
                }
                let Some(sample) = speeds.get_mut(id) else {
                    continue;
                };
                let elapsed = sample.at.elapsed();
                if elapsed < SPEED_WINDOW {
                    continue;
                }
                let delta = task.done.saturating_sub(sample.done) as f64;
                let instant = delta / elapsed.as_secs_f64();
                sample.ema = if sample.ema <= 0.0 {
                    instant
                } else {
                    sample.ema * 0.6 + instant * 0.4
                };
                sample.done = task.done;
                sample.at = Instant::now();
                readings.push((id.clone(), sample.ema as u64));
            }
        }
        if readings.is_empty() {
            return;
        }
        let mut tasks = self.tasks.lock().unwrap();
        for (id, speed) in readings {
            if let Some(t) = tasks.get_mut(&id) {
                t.speed = speed;
            }
        }
    }

    fn flush(&self, force: bool) {        {
            let mut last = self.last.lock().unwrap();
            if !force && last.elapsed() < Duration::from_millis(120) {
                return;
            }
            *last = Instant::now();
        }
        self.sample_speeds();
        let _ = self.app.emit(EVENT, self.snapshot());
    }
}

/// 历史条目按任务名归一下类，界面才能分组显示（下载/安装/启动/其它）。
fn kind_of(label: &str) -> &'static str {
    if label.contains("启动") {
        "launch"
    } else if label.contains("安装") || label.contains("整合包") || label.contains("插件") {
        "install"
    } else if label.contains("下载") || label.contains("Java") || label.contains("补全") {
        "download"
    } else {
        "other"
    }
}