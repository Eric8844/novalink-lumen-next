//! 模组加载器：先问清楚这个游戏版本能用哪些，再列可用版本，最后真装。
//!
//! 官方元数据源在国内线路上很不稳定（本机实测：官方 Fabric 被限速到几十 KB/s，
//! 官方 NeoForge maven 直接连不上，官方 Forge 要 6 秒以上），所以每家都准备了
//! 镜像兜底：一条路超时、断开就换下一条。任何时候都不能把「没问到」当成「不适配」。

use std::cmp::Ordering;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};

use crate::progress::Progress;

/// 镜像排在前面：BMCLAPI 实测每条都在 1 秒上下，官方源动辄 6 秒起步甚至彻底不通。
const FABRIC_MIRROR: &str = "https://bmclapi2.bangbang93.com/fabric-meta/v2";
const FABRIC_OFFICIAL: &str = "https://meta.fabricmc.net/v2";
const QUILT_OFFICIAL: &str = "https://meta.quiltmc.org/v3";
const QUILT_MIRROR: &str = "https://bmclapi2.bangbang93.com/quilt-meta/v3";
const FORGE_MIRROR: &str = "https://bmclapi2.bangbang93.com/forge";
const FORGE_PROMOS: &str =
    "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json";
const NEOFORGE_MIRROR: &str = "https://bmclapi2.bangbang93.com/neoforge/list";
const NEOFORGE_META: &str =
    "https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml";
const NEOFORGE_FORGE_META: &str =
    "https://maven.neoforged.net/releases/net/neoforged/forge/maven-metadata.xml";
const BMCLAPI_MAVEN: &str = "https://bmclapi2.bangbang93.com/maven";
const MODRINTH: &str = "https://api.modrinth.com/v2";

/// 单条请求最多等 8 秒：本机实测官方 Forge 的 promotions 要 7.7 秒才回，
/// 卡在 7 秒会把唯一能用的那条路也掐掉。
const REQUEST_TIMEOUT: Duration = Duration::from_secs(8);
/// 四家并行，单家最多花 12 秒：再久界面就该先给个「没问到」，而不是一直转圈。
const QUERY_BUDGET: Duration = Duration::from_secs(12);
/// 一轮里每条路同时出发，最多两轮（同一条路最多重试 1 次）。
/// 一次超时已经 8 秒，再多试只会让界面干等。
const ROUNDS: usize = 2;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LoaderOption {
    pub key: String,
    pub name: String,
    /// 这个游戏版本有没有它的适配版本
    pub supported: bool,
    pub versions: Vec<String>,
    pub recommended: Option<String>,
    pub note: String,
    /// 这次到底问到了没有：问不到不等于不适配
    pub answered: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ApiVersion {
    pub version: String,
    pub url: String,
    pub game_versions: Vec<String>,
}

/// 一个源给出的完整答案；版本按新到旧排，「推荐」是能在界面上默认选中的那个。
#[derive(Clone, Default)]
struct Answer {
    versions: Vec<String>,
    recommended: Option<String>,
}

/// 这条请求没成的原因：`Retry` 是网络层面（超时、断流），换条路或者下一轮再试；
/// `GiveUp` 是地址/内容本身不对（4xx、格式看不懂），重试同一条没有意义。
enum Miss {
    Retry,
    GiveUp,
}

/// 单家的总时限。四条路并行，各自算各自的，谁也不拖累谁。
struct Budget {
    end: Instant,
}

impl Budget {
    fn new() -> Self {
        Self {
            end: Instant::now() + QUERY_BUDGET,
        }
    }

    /// 这一条请求最多还能等多久；剩下的时间不够试一次了就干脆不试。
    fn slice(&self, cap: Duration) -> Option<Duration> {
        let left = self.end.saturating_duration_since(Instant::now());
        (left > Duration::from_millis(300)).then(|| left.min(cap))
    }
}

async fn fetch_text(client: &reqwest::Client, url: &str, wait: Duration) -> Result<String, Miss> {
    let resp = match client.get(url).timeout(wait).send().await {
        Ok(resp) => resp,
        Err(_) => return Err(Miss::Retry),
    };
    let status = resp.status();
    // 4xx 说明这条地址本身不对（或者这个版本确实没有），重试同一条只是浪费时间
    if status.is_client_error() {
        return Err(Miss::GiveUp);
    }
    if !status.is_success() {
        return Err(Miss::Retry);
    }
    resp.text().await.map_err(|_| Miss::Retry)
}

/// 各家源同时出发，谁先给出能解析的答案就用谁，剩下的立刻放弃。
/// 串行试会踩到很坏的情况：BMCLAPI 的 Forge 缓存没命中时要 35 秒，
/// 等它等到超时，后面本来 7 秒能回的官方源也没时间了。
/// 全部失败返回 `None`——调用方据此把 `answered` 置 false，而不是说成不适配。
async fn ask<F>(
    client: &reqwest::Client,
    sources: &[String],
    budget: &Budget,
    rounds: usize,
    parse: F,
) -> Option<Answer>
where
    F: Fn(&str) -> Option<Answer> + Send + Sync + 'static,
{
    let parse = Arc::new(parse);
    for _ in 0..rounds {
        let Some(wait) = budget.slice(REQUEST_TIMEOUT) else {
            return None;
        };
        let mut pending = tokio::task::JoinSet::new();
        for url in sources {
            let client = client.clone();
            let url = url.clone();
            let parse = Arc::clone(&parse);
            pending.spawn(async move {
                match fetch_text(&client, &url, wait).await {
                    Ok(body) => (parse(&body), Miss::Retry),
                    Err(miss) => (None, miss),
                }
            });
        }
        let mut retryable = false;
        while let Some(joined) = pending.join_next().await {
            let Ok((answer, miss)) = joined else {
                // 任务被 panic 掉不能连累整屏加载器列表
                continue;
            };
            if let Some(answer) = answer {
                return Some(answer);
            }
            if matches!(miss, Miss::Retry) {
                retryable = true;
            }
        }
        // 全是 4xx 就说明地址本身不对，再问一轮也不会变
        if !retryable {
            return None;
        }
    }
    None
}

/// 版本号按数字段比大小；带 beta 之类的后缀不参与比较，只影响「推荐」的挑选。
fn version_order(a: &str, b: &str) -> Ordering {
    let key = |v: &str| -> Vec<u64> {
        v.split(|c: char| !c.is_ascii_digit())
            .filter(|s| !s.is_empty())
            .filter_map(|s| s.parse().ok())
            .collect()
    };
    key(b).cmp(&key(a))
}

fn dedupe_desc(versions: &mut Vec<String>) {
    let mut seen: Vec<String> = Vec::new();
    versions.retain(|v| {
        if seen.iter().any(|s| s == v) {
            false
        } else {
            seen.push(v.clone());
            true
        }
    });
    versions.sort_by(|a, b| version_order(a, b));
}

fn pick_recommended(versions: &[String], stable: Option<String>) -> Option<String> {
    stable
        .or_else(|| {
            versions
                .iter()
                .find(|v| !v.contains("beta"))
                .map(|v| v.clone())
        })
        .or_else(|| versions.first().cloned())
}

/// Fabric / Quilt 的 `/versions/loader/{mc}` 是同一套结构。
/// 空数组是「这个版本真的没有」，属于问到了；解析失败才是没问到。
fn parse_fabric_like(body: &str) -> Option<Answer> {
    let list: Vec<Value> = serde_json::from_str(body).ok()?;
    let mut versions = Vec::new();
    let mut stable = None;
    for entry in &list {
        let Some(ver) = entry.pointer("/loader/version").and_then(|v| v.as_str()) else {
            continue;
        };
        if stable.is_none()
            && entry.pointer("/loader/stable").and_then(|v| v.as_bool()) == Some(true)
        {
            stable = Some(ver.to_string());
        }
        versions.push(ver.to_string());
    }
    let recommended = pick_recommended(&versions, stable);
    Some(Answer {
        versions,
        recommended,
    })
}

/// 镜像给的是构建列表（一个游戏版本一堆 build），官方给的是 promotions。
/// 两种都认，镜像那份还能顺带列出全部构建，比只给 latest / recommended 更全。
fn parse_forge(mc: &str, body: &str) -> Option<Answer> {
    if body.trim_start().starts_with('[') {
        let list: Vec<Value> = serde_json::from_str(body).ok()?;
        let mut versions: Vec<String> = Vec::new();
        for entry in &list {
            if let Some(v) = entry.get("version").and_then(|v| v.as_str()) {
                versions.push(v.to_string());
            }
        }
        dedupe_desc(&mut versions);
        let recommended = pick_recommended(&versions, None);
        return Some(Answer {
            versions,
            recommended,
        });
    }
    let doc: Value = serde_json::from_str(body).ok()?;
    let promos = doc.get("promos")?.as_object()?;
    let key = |suffix: &str| {
        promos
            .get(&format!("{mc}-{suffix}"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
    };
    let latest = key("latest");
    let recommended = key("recommended");
    let mut versions: Vec<String> = Vec::new();
    for (k, value) in promos {
        let Some(rest) = k.strip_prefix(&format!("{mc}-")) else {
            continue;
        };
        if rest != "latest" && rest != "recommended" {
            continue;
        }
        if let Some(v) = value.as_str() {
            versions.push(v.to_string());
        }
    }
    dedupe_desc(&mut versions);
    let recommended = recommended
        .or(latest)
        .or_else(|| versions.first().cloned());
    Some(Answer {
        versions,
        recommended,
    })
}

/// NeoForge 1.20.1 还沿用 Forge 的坐标，版本写成 `1.20.1-47.1.x`；
/// 从 1.20.2 起才是自己的 `20.2.x`、`21.1.x` 这套。
fn neoforge_maven_filter(mc: &str) -> Option<(String, Option<String>)> {
    if mc == "1.20.1" {
        return Some((format!("{mc}-47.1."), Some(format!("{mc}-"))));
    }
    let rest = mc.strip_prefix("1.")?;
    let mut parts = rest.split('.');
    let minor = parts.next()?;
    let patch = parts.next().unwrap_or("0");
    Some((format!("{minor}.{patch}."), None))
}

fn parse_maven_versions(body: &str, prefix: &str, strip: Option<&str>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for chunk in body.split("<version>").skip(1) {
        let Some(raw) = chunk.split("</version>").next() else {
            continue;
        };
        let ver = raw.trim();
        if !ver.starts_with(prefix) {
            continue;
        }
        let ver = strip.and_then(|s| ver.strip_prefix(s)).unwrap_or(ver);
        if !out.iter().any(|v| v == ver) {
            out.push(ver.to_string());
        }
    }
    out
}

/// 镜像的 JSON 列表和官方的 maven 元数据两种格式都认：看开头就能分辨。
fn parse_neoforge(mc: &str, body: &str) -> Option<Answer> {
    let head = body.trim_start();
    let mut versions = if head.starts_with('[') {
        let list: Vec<Value> = serde_json::from_str(body).ok()?;
        let prefix = format!("{mc}-");
        let mut out: Vec<String> = Vec::new();
        for entry in &list {
            let Some(raw) = entry.get("version").and_then(|v| v.as_str()) else {
                continue;
            };
            let ver = raw.strip_prefix(&prefix).unwrap_or(raw).trim();
            if !ver.is_empty() && !out.iter().any(|v| v == ver) {
                out.push(ver.to_string());
            }
        }
        out
    } else if body.contains("<version>") {
        let (prefix, strip) = neoforge_maven_filter(mc)?;
        parse_maven_versions(body, &prefix, strip.as_deref())
    } else {
        return None;
    };
    dedupe_desc(&mut versions);
    let recommended = pick_recommended(&versions, None);
    Some(Answer {
        versions,
        recommended,
    })
}

fn neoforge_sources(mc: &str) -> Vec<String> {
    let mut sources = vec![format!("{NEOFORGE_MIRROR}/{mc}")];
    if mc == "1.20.1" {
        sources.push(NEOFORGE_FORGE_META.to_string());
    } else {
        sources.push(NEOFORGE_META.to_string());
    }
    sources
}

// 全都问到就记十分钟；只问到一部分记半分钟——既不让网络抖动被当成「不适配」，
// 也不让一次抖动换来的空白在界面上停留太久。
const TTL_COMPLETE: u64 = 600;
const TTL_PARTIAL: u64 = 30;

fn options_cache() -> &'static Mutex<HashMap<String, (Instant, bool, Vec<LoaderOption>)>> {
    static CACHE: OnceLock<Mutex<HashMap<String, (Instant, bool, Vec<LoaderOption>)>>> =
        OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub async fn options(client: &reqwest::Client, mc: &str, refresh: bool) -> Vec<LoaderOption> {
    if !refresh {
        if let Some((at, complete, list)) = options_cache()
            .lock()
            .ok()
            .and_then(|c| c.get(mc).cloned())
        {
            let ttl = if complete { TTL_COMPLETE } else { TTL_PARTIAL };
            if at.elapsed().as_secs() < ttl {
                return list;
            }
        }
    }
    let list = query_options(client, mc).await;
    let complete = list.iter().all(|l| l.answered);
    if let Ok(mut cache) = options_cache().lock() {
        cache.insert(mc.to_string(), (Instant::now(), complete, list.clone()));
    }
    list
}

fn note_of(ok: bool, normal: &str) -> String {
    if ok {
        normal.to_string()
    } else {
        "这次没问到，过一会儿再打开看看。".to_string()
    }
}

/// 每个加载器上一次成功拿到的结果，永久留着；网络抖的时候先拿它顶着，
/// 但 `answered` 仍然是 false——版本可以是旧的，话说得必须是真的。
fn last_ok() -> &'static Mutex<HashMap<String, Answer>> {
    static LAST: OnceLock<Mutex<HashMap<String, Answer>>> = OnceLock::new();
    LAST.get_or_init(|| Mutex::new(HashMap::new()))
}

fn remember(key: &str, mc: &str, answer: &Answer) {
    if let Ok(mut m) = last_ok().lock() {
        m.insert(format!("{key}:{mc}"), answer.clone());
    }
}

fn recall(key: &str, mc: &str) -> Option<Answer> {
    last_ok().lock().ok()?.get(&format!("{key}:{mc}")).cloned()
}

fn settle(key: &str, mc: &str, got: Option<Answer>) -> (Answer, bool) {
    match got {
        Some(answer) => {
            remember(key, mc, &answer);
            (answer, true)
        }
        None => (recall(key, mc).unwrap_or_default(), false),
    }
}

async fn query_options(client: &reqwest::Client, mc: &str) -> Vec<LoaderOption> {
    let fabric_sources = vec![
        format!("{FABRIC_MIRROR}/versions/loader/{mc}"),
        format!("{FABRIC_OFFICIAL}/versions/loader/{mc}"),
    ];
    let quilt_sources = vec![
        format!("{QUILT_OFFICIAL}/versions/loader/{mc}"),
        format!("{QUILT_MIRROR}/versions/loader/{mc}"),
    ];
    let forge_sources = vec![
        format!("{FORGE_MIRROR}/minecraft/{mc}"),
        FORGE_PROMOS.to_string(),
    ];
    let neoforge_sources = neoforge_sources(mc);
    // 抢答的任务要跑到别的线程里，闭包不能借着 `mc` 的引用活着
    let forge_mc = mc.to_string();
    let neoforge_mc = mc.to_string();

    // 四家互不依赖，并行问；否则光等网络就要十几秒
    let (fabric_budget, quilt_budget, forge_budget, neoforge_budget) =
        (Budget::new(), Budget::new(), Budget::new(), Budget::new());
    let (fabric, quilt, forge, neoforge) = tokio::join!(
        ask(client, &fabric_sources, &fabric_budget, ROUNDS, parse_fabric_like),
        ask(client, &quilt_sources, &quilt_budget, ROUNDS, parse_fabric_like),
        ask(client, &forge_sources, &forge_budget, ROUNDS, move |body| {
            parse_forge(&forge_mc, body)
        }),
        ask(
            client,
            &neoforge_sources,
            &neoforge_budget,
            ROUNDS,
            move |body| parse_neoforge(&neoforge_mc, body)
        ),
    );

    // 问不到和「这个版本确实没有」要分开说，不然界面会冤枉人家「不适配」
    let (fabric, fabric_ok) = settle("fabric", mc, fabric);
    let (quilt, quilt_ok) = settle("quilt", mc, quilt);
    let (forge, forge_ok) = settle("forge", mc, forge);
    let (neoforge, neoforge_ok) = settle("neoforge", mc, neoforge);

    vec![
        LoaderOption {
            key: "fabric".into(),
            name: "Fabric".into(),
            supported: !fabric.versions.is_empty(),
            versions: fabric.versions,
            recommended: fabric.recommended,
            note: note_of(fabric_ok, "轻量，模组加载快。"),
            answered: fabric_ok,
        },
        LoaderOption {
            key: "quilt".into(),
            name: "Quilt".into(),
            supported: !quilt.versions.is_empty(),
            versions: quilt.versions,
            recommended: quilt.recommended,
            note: note_of(quilt_ok, "从 Fabric 发展出来，兼容大部分 Fabric 模组。"),
            answered: quilt_ok,
        },
        LoaderOption {
            key: "forge".into(),
            name: "Forge".into(),
            supported: !forge.versions.is_empty(),
            versions: forge.versions,
            recommended: forge.recommended,
            note: note_of(forge_ok, "老牌加载器，整合包最多。"),
            answered: forge_ok,
        },
        LoaderOption {
            key: "neoforge".into(),
            name: "NeoForge".into(),
            supported: !neoforge.versions.is_empty(),
            versions: neoforge.versions,
            recommended: neoforge.recommended,
            note: note_of(neoforge_ok, "Forge 之后的新分支，近年版本做得多。"),
            answered: neoforge_ok,
        },
    ]
}

/// 带重试地取一段文本；4xx 直接收手，别拿重试去撞同一堵墙。
async fn text_retry(client: &reqwest::Client, url: &str, attempts: usize) -> Result<String, String> {
    let mut last = String::from("连不上模组服务，检查网络后再试一次。");
    for _ in 0..attempts {
        let sent = client.get(url).timeout(REQUEST_TIMEOUT).send().await;
        let Ok(resp) = sent else { continue };
        if resp.status().is_client_error() {
            return Err("这次没查到 Fabric API 的版本清单，过一会儿再试。".to_string());
        }
        let Ok(resp) = resp.error_for_status() else {
            last = "模组服务那边暂时没响应，过一会儿再试。".to_string();
            continue;
        };
        match resp.text().await {
            Ok(body) => return Ok(body),
            Err(_) => last = "内容没读完整，再试一次。".to_string(),
        }
    }
    Err(last)
}

/// Fabric API 只对 Fabric 系有意义，且只有 Modrinth 上有它的版本清单。
pub async fn fabric_api(
    client: &reqwest::Client,
    mc: &str,
    loader: &str,
) -> Result<Vec<ApiVersion>, String> {
    let url = format!(
        "{MODRINTH}/project/fabric-api/version?game_versions=%5B%22{mc}%22%5D&loaders=%5B%22{loader}%22%5D"
    );
    let body = text_retry(client, &url, 3).await?;
    let list: Vec<Value> = serde_json::from_str(&body)
        .map_err(|_| "模组清单格式看不懂，过一会儿再试。".to_string())?;
    let mut out = Vec::new();
    for entry in list {
        let Some(version) = entry.get("version_number").and_then(|v| v.as_str()) else {
            continue;
        };
        let url = entry
            .pointer("/files/0/url")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string();
        let games = entry
            .get("game_versions")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|g| g.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();
        out.push(ApiVersion {
            version: version.to_string(),
            url,
            game_versions: games,
        });
    }
    Ok(out)
}

/// 装加载器时和列表用的是同一套源：列表能问到，安装也不该掉链子。
async fn fetch_json_sources(client: &reqwest::Client, sources: &[String]) -> Result<Value, String> {
    for _ in 0..2 {
        for url in sources {
            if let Ok(body) = fetch_text(client, url, REQUEST_TIMEOUT + Duration::from_secs(1)).await
            {
                if let Ok(value) = serde_json::from_str::<Value>(&body) {
                    return Ok(value);
                }
            }
        }
    }
    Err("加载器资料现在拿不到，检查网络后再试一次。".to_string())
}

/// Fabric / Quilt：把加载器的资料和原版的合并成一份新的版本资料。
pub async fn merge_fabric_like(
    client: &reqwest::Client,
    game: &Path,
    mc: &str,
    loader_key: &str,
    loader_version: &str,
) -> Result<(String, Value), String> {
    let tail = format!("versions/loader/{mc}/{loader_version}/profile/json");
    let sources = if loader_key == "quilt" {
        vec![format!("{QUILT_OFFICIAL}/{tail}"), format!("{QUILT_MIRROR}/{tail}")]
    } else {
        vec![format!("{FABRIC_MIRROR}/{tail}"), format!("{FABRIC_OFFICIAL}/{tail}")]
    };
    let profile = fetch_json_sources(client, &sources).await?;

    let vanilla_path = game.join("versions").join(mc).join(format!("{mc}.json"));
    let vanilla: Value = serde_json::from_str(
        &std::fs::read_to_string(&vanilla_path)
            .map_err(|_| "先把原版装上，才能叠加模组加载器。".to_string())?,
    )
    .map_err(|_| "原版资料损坏，请重新安装原版。".to_string())?;

    let id = format!("{mc}-{loader_key}-{loader_version}");
    let mut merged = vanilla.clone();
    merged["id"] = json!(id);
    // 目录名和加载器版本都会变，原版版本号单独记一份，筛选和推荐都靠它
    merged["lumenMc"] = json!(mc);

    let mut libs = vanilla
        .get("libraries")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    if let Some(extra) = profile.get("libraries").and_then(|v| v.as_array()) {
        libs.extend(extra.clone());
    }
    merged["libraries"] = Value::Array(libs);

    if let Some(main) = profile.get("mainClass") {
        merged["mainClass"] = main.clone();
    }
    let merge_args = |key: &str| {
        let mut all = vanilla
            .pointer(&format!("/arguments/{key}"))
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        if let Some(extra) = profile
            .pointer(&format!("/arguments/{key}"))
            .and_then(|v| v.as_array())
        {
            all.extend(extra.clone());
        }
        Value::Array(all)
    };
    merged["arguments"] = json!({ "jvm": merge_args("jvm"), "game": merge_args("game") });

    Ok((id, merged))
}

/// NeoForge 1.20.1 的安装器在 `net/neoforged/forge` 坐标下，名字也还是 `forge-*`。
fn neoforge_jar_version(url: &str) -> Option<&str> {
    let rest = url.split("/net/neoforged/neoforge/").nth(1)?;
    let version = rest.split('/').next()?;
    (!version.is_empty()).then_some(version)
}

/// 安装器只放在官方 maven 上，而本机到 NeoForge 的 maven 连不上、Forge 的也慢，
/// 所以先把 BMCLAPI 的镜像排前面，官方原地址留作兜底。
fn installer_candidates(url: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut push_unique = |candidate: String| {
        if !out.iter().any(|u| *u == candidate) {
            out.push(candidate);
        }
    };

    if let Some(rest) = url.strip_prefix("https://maven.neoforged.net/releases/") {
        push_unique(format!("{BMCLAPI_MAVEN}/{rest}"));
    } else if let Some(rest) = url.strip_prefix("https://maven.minecraftforge.net/") {
        push_unique(format!("{BMCLAPI_MAVEN}/{rest}"));
    }

    // 1.20.1 的 NeoForge 要换成 Forge 坐标才下载得到
    if let Some(version) = neoforge_jar_version(url) {
        if version.starts_with("47.") {
            let legacy = format!(
                "net/neoforged/forge/1.20.1-{v}/forge-1.20.1-{v}-installer.jar",
                v = version
            );
            push_unique(format!("{BMCLAPI_MAVEN}/{legacy}"));
            push_unique(format!("https://maven.neoforged.net/releases/{legacy}"));
        }
    }

    push_unique(url.to_string());
    out
}

/// Forge / NeoForge：跑官方安装器，跑完多出来哪个版本目录就是它。
pub async fn install_via_installer(
    progress: Arc<Progress>,
    client: reqwest::Client,
    game: PathBuf,
    java: PathBuf,
    url: String,
) -> Result<String, String> {
    let task = "loader:installer".to_string();
    progress.begin(&task, "运行安装器");
    let result = run_installer(&progress, &client, &game, &java, &url, &task).await;
    match &result {
        Ok(_) => progress.finish(&task),
        Err(_) => progress.fail(&task),
    }
    result
}

async fn run_installer(
    progress: &Arc<Progress>,
    client: &reqwest::Client,
    game: &Path,
    java: &Path,
    url: &str,
    task: &str,
) -> Result<String, String> {
    progress.phase(task, "下载安装器");
    let file = std::env::temp_dir().join("novalink-loader-installer.jar");
    progress.total(task, 1);
    let mut last = String::from("安装器下载失败，检查网络后再试一次。");
    let mut fetched = false;
    for candidate in installer_candidates(url) {
        let mut on_bytes = |_n: u64| {};
        match nl_net::download(client, &candidate, &file, &mut on_bytes).await {
            Ok(_) => {
                fetched = true;
                break;
            }
            Err(e) => last = e,
        }
    }
    if !fetched {
        return Err(last);
    }

    let before: Vec<String> = read_versions(game);
    progress.phase(task, "安装器正在写入");
    let mut cmd = Command::new(java);
    cmd.arg("-jar")
        .arg(&file)
        .arg("--installClient")
        .arg(game)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd
        .output()
        .map_err(|_| "安装器没能启动，可能是 Java 用不了。".to_string())?;
    let _ = std::fs::remove_file(&file);
    if !out.status.success() {
        let tail: String = String::from_utf8_lossy(&out.stderr)
            .lines()
            .rev()
            .take(4)
            .collect::<Vec<_>>()
            .join("；");
        return Err(format!("安装器报告失败：{tail}"));
    }
    progress.bump(task, 1);

    let after = read_versions(game);
    let created: Vec<String> = after.into_iter().filter(|v| !before.contains(v)).collect();
    created
        .into_iter()
        .next()
        .ok_or_else(|| "安装器跑完了，但没找到新装上的版本。".to_string())
}

fn read_versions(game: &Path) -> Vec<String> {
    std::fs::read_dir(game.join("versions"))
        .map(|entries| {
            entries
                .flatten()
                .filter(|e| e.path().is_dir())
                .map(|e| e.file_name().to_string_lossy().to_string())
                .collect()
        })
        .unwrap_or_default()
}