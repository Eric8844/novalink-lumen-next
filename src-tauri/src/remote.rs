//! 版本清单：正式版、快照、远古版本都要，按类型分好类再给界面。

use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;


const MANIFEST: &str = "https://launchermeta.mojang.com/mc/game/version_manifest_v2.json";
const CACHE_TTL: u64 = 6 * 3600;

const KINDS: [&str; 4] = ["release", "snapshot", "old_beta", "old_alpha"];

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RemoteVersion {
    pub id: String,
    pub kind: String,
    pub released: String,
    pub url: String,
}

fn cache_path(dir: &PathBuf) -> PathBuf {
    dir.join("version_manifest_v2.json")
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn fresh(path: &PathBuf) -> Option<Value> {
    let meta = std::fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_secs();
    if now().saturating_sub(modified) > CACHE_TTL {
        return None;
    }
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

pub async fn list(client: &reqwest::Client, data_dir: &PathBuf) -> Result<Vec<RemoteVersion>, String> {
    let path = cache_path(data_dir);
    let manifest = match fresh(&path) {
        Some(v) => v,
        None => {
            let fetched = client
                .get(MANIFEST)
                .timeout(Duration::from_secs(25))
                .send()
                .await
                .map_err(|_| "连不上版本服务器，检查网络后再试一次。".to_string())?
                .error_for_status()
                .map_err(|_| "版本服务器现在没响应，过一会儿再试。".to_string())?
                .text()
                .await
                .map_err(|_| "版本清单没读完整，再试一次。".to_string())?;
            let value: Value = serde_json::from_str(&fetched)
                .map_err(|_| "版本清单格式看不懂，过一会儿再试。".to_string())?;
            let _ = std::fs::write(&path, &fetched);
            value
        }
    };

    let mut out: Vec<RemoteVersion> = manifest
        .get("versions")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| {
                    let id = v.get("id")?.as_str()?.to_string();
                    let kind = v.get("type")?.as_str()?.to_string();
                    if !KINDS.contains(&kind.as_str()) {
                        return None;
                    }
                    Some(RemoteVersion {
                        id,
                        kind,
                        released: v.get("releaseTime")?.as_str()?.to_string(),
                        url: v.get("url")?.as_str()?.to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    // 正式版在前，同类里新的在前
    let rank = |k: &str| KINDS.iter().position(|x| *x == k).unwrap_or(9);
    out.sort_by(|a, b| rank(&a.kind).cmp(&rank(&b.kind)).then_with(|| b.released.cmp(&a.released)));
    Ok(out)
}

/// 版本简介用的那段文字：不编故事，只把清单里真实存在的字段讲清楚。
pub fn describe(id: &str, kind: &str, released: &str, java_major: i64, bytes: u64) -> String {
    let kind_text = match kind {
        "release" => "正式版",
        "snapshot" => "预览版（快照）",
        "old_beta" => "远古 Beta 版",
        "old_alpha" => "远古 Alpha 版",
        _ => "未知类型",
    };
    let day = released.get(0..10).unwrap_or(released);
    let size = if bytes >= 1_000_000_000 {
        format!("{:.1} GB", bytes as f64 / 1_000_000_000.0)
    } else {
        format!("{:.0} MB", bytes as f64 / 1_048_576.0)
    };
    format!("{id} 是 Minecraft 的{kind_text}，发布于 {day}。这个版本需要 Java {java_major} 或更高，装好大约占用 {size}。")
}