//! 进度中心的历史账本。
//!
//! 每条记录追加成 `history.jsonl` 的一行：追加比整份改写便宜，断电最多坏掉最后半行，
//! 读的时候跳过坏行即可。历史是给人回看的，不值得为某一行损坏让整个页面报错。

use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

const FILE_NAME: &str = "history.jsonl";

/// 单页最多给多少条：界面一屏滚不出这个数，也免得一次把内存撑起来。
const MAX_PAGE: usize = 100;

/// 账本超过这个体积就瘦身，只留最后若干行，读文件的开销才有上限。
const TRIM_BYTES: u64 = 2 * 1024 * 1024;
const KEEP_LINES: usize = 4000;

/// 一条历史：谁、什么时候、做了什么、成没成、花了多久。
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEvent {
    pub id: String,
    /// 毫秒时间戳，界面按它算「几分钟前」。
    pub at: i64,
    /// download / launch / install / other。
    pub kind: String,
    pub title: String,
    #[serde(default)]
    pub detail: String,
    #[serde(default)]
    pub ok: Option<bool>,
    #[serde(default)]
    pub ms: Option<u64>,
}

/// 一页历史，外加总数——界面靠总数判断还有没有更早的记录。
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPage {
    pub items: Vec<HistoryEvent>,
    pub total: usize,
}

/// 同一毫秒里可能落下好几条记录，加个自增尾巴保证 id 不撞。
static COUNTER: AtomicU64 = AtomicU64::new(0);

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn new_id(at: i64) -> String {
    let n = COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{at}-{n}")
}

fn path_of(data_dir: &Path) -> PathBuf {
    data_dir.join(FILE_NAME)
}

/// 追加一条记录。写不进去只返回错误，绝不 panic：记不上历史也不该弄崩界面。
pub fn append(data_dir: &Path, event: &HistoryEvent) -> Result<(), String> {
    let mut line = serde_json::to_string(event)
        .map_err(|err| format!("这条记录没能整理成一行：{err}"))?;
    line.push('\n');

    if let Err(err) = fs::create_dir_all(data_dir) {
        return Err(format!("历史目录没能准备好：{err}"));
    }

    let path = path_of(data_dir);
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|err| format!("历史文件打不开：{err}"))?;
    file.write_all(line.as_bytes())
        .map_err(|err| format!("这条记录没写进去：{err}"))?;

    // 瘦身只是维护动作，失败也不影响这条已经落盘的记录。
    trim_if_needed(&path);
    Ok(())
}

/// 倒序（最新的在前）分页。坏行跳过，文件不存在就是空账本。
pub fn page(data_dir: &Path, offset: usize, limit: usize) -> HistoryPage {
    let limit = limit.clamp(1, MAX_PAGE);
    let mut items = read_all(data_dir);
    let total = items.len();
    items.reverse();
    let items = items.into_iter().skip(offset).take(limit).collect();
    HistoryPage { items, total }
}

/// 清空账本。本来就没有也不算错，界面点两下不该弹报错。
pub fn clear(data_dir: &Path) -> Result<(), String> {
    let path = path_of(data_dir);
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("历史没能清掉：{err}")),
    }
}

/// 读全部有效行。按字节切行再逐行解析，坏行只丢自己。
fn read_all(data_dir: &Path) -> Vec<HistoryEvent> {
    let Ok(bytes) = fs::read(path_of(data_dir)) else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&bytes);
    text.lines()
        .filter(|line| !line.trim().is_empty())
        .filter_map(|line| serde_json::from_str::<HistoryEvent>(line).ok())
        .collect()
}

fn trim_if_needed(path: &Path) {
    let Ok(meta) = fs::metadata(path) else {
        return;
    };
    if meta.len() > TRIM_BYTES {
        trim(path, KEEP_LINES);
    }
}

/// 只留最后 `keep` 行。按字节切行，半行损坏也不会被拼回来。
fn trim(path: &Path, keep: usize) {
    let Ok(bytes) = fs::read(path) else {
        return;
    };
    let lines: Vec<&[u8]> = bytes.split(|b| *b == b'\n').filter(|l| !l.is_empty()).collect();
    // 行数没超就别动：宁可变大一点，也不要把仅有的记录裁掉。
    if lines.len() <= keep {
        return;
    }
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for line in &lines[lines.len() - keep..] {
        out.extend_from_slice(line);
        out.push(b'\n');
    }
    // 先写临时文件再换名，万一中途断掉，旧账本还在。
    let tmp = path.with_extension("jsonl.tmp");
    if fs::write(&tmp, &out).is_ok() {
        let _ = fs::rename(&tmp, path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 每个用例一个独立目录，并行跑也不打架。
    struct Sandbox {
        dir: PathBuf,
    }

    impl Sandbox {
        fn new(tag: &str) -> Sandbox {
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let dir = std::env::temp_dir()
                .join(format!("lumen-history-{tag}-{}-{n}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).expect("建临时目录");
            Sandbox { dir }
        }
    }

    impl Drop for Sandbox {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }

    fn event(title: &str) -> HistoryEvent {
        let at = now_ms();
        HistoryEvent {
            id: new_id(at),
            at,
            kind: "download".to_string(),
            title: title.to_string(),
            detail: String::new(),
            ok: Some(true),
            ms: Some(1200),
        }
    }

    #[test]
    fn append_then_page_reads_back_newest_first() {
        let sandbox = Sandbox::new("page");
        for title in ["第一条", "第二条", "第三条"] {
            append(&sandbox.dir, &event(title)).expect("写进去");
        }

        let first = page(&sandbox.dir, 0, 2);
        assert_eq!(first.total, 3);
        assert_eq!(first.items.len(), 2);
        assert_eq!(first.items[0].title, "第三条");
        assert_eq!(first.items[1].title, "第二条");

        let second = page(&sandbox.dir, 2, 2);
        assert_eq!(second.total, 3);
        assert_eq!(second.items.len(), 1);
        assert_eq!(second.items[0].title, "第一条");

        // 越界页是空的；limit 被夹在 1..=100。
        assert!(page(&sandbox.dir, 99, 40).items.is_empty());
        assert_eq!(page(&sandbox.dir, 0, 0).items.len(), 1);
        assert_eq!(page(&sandbox.dir, 0, 500).items.len(), 3);

        // 循环剖掉一行也不影响其余记录。
        assert!(page(&Sandbox::new("empty").dir, 0, 40).items.is_empty());
    }

    #[test]
    fn broken_lines_are_skipped() {
        let sandbox = Sandbox::new("bad");
        let path = path_of(&sandbox.dir);
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .expect("建账本");
        // 断电留下的半行、纯空白、以及完全不是记录的噪音。
        writeln!(file, "{{\"id\":\"x\",\"at\":1,\"kind\":\"do").unwrap();
        writeln!(file).unwrap();
        writeln!(file, "这不是一条记录").unwrap();
        // 缺可选字段的旧记录仍然要认得。
        writeln!(file, "{{\"id\":\"old\",\"at\":2,\"kind\":\"other\",\"title\":\"旧记录\"}}").unwrap();
        drop(file);

        append(&sandbox.dir, &event("好的一条")).expect("写进去");

        let got = page(&sandbox.dir, 0, 40);
        assert_eq!(got.total, 2);
        assert_eq!(got.items[0].title, "好的一条");
        assert_eq!(got.items[1].title, "旧记录");
        assert_eq!(got.items[1].detail, "");
        assert_eq!(got.items[1].ok, None);
    }

    #[test]
    fn clear_leaves_nothing_behind() {
        let sandbox = Sandbox::new("clear");
        append(&sandbox.dir, &event("要清掉的记录")).expect("写进去");
        assert_eq!(page(&sandbox.dir, 0, 40).total, 1);

        clear(&sandbox.dir).expect("清空");
        let after = page(&sandbox.dir, 0, 40);
        assert!(after.items.is_empty());
        assert_eq!(after.total, 0);

        // 已经空了再清一次也应当成功。
        clear(&sandbox.dir).expect("再清一次");
    }

    #[test]
    fn oversized_ledger_keeps_only_the_tail() {
        let sandbox = Sandbox::new("trim");
        let path = path_of(&sandbox.dir);
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .expect("建账本");
        for i in 0..10 {
            writeln!(file, "{{\"id\":\"{i}\",\"at\":{i},\"kind\":\"other\",\"title\":\"第 {i} 条\"}}")
                .unwrap();
        }
        drop(file);

        trim(&path, 3);

        let got = page(&sandbox.dir, 0, 40);
        assert_eq!(got.total, 3);
        assert_eq!(got.items[0].title, "第 9 条");
        assert_eq!(got.items[2].title, "第 7 条");
    }
}
