//! 资源站的镜像测速与择优。
//!
//! 资源站有多个入口：官方站、国内镜像。谁快谁慢随时在变，所以不写死顺序，
//! 而是同时探一遍、谁先答应用谁；用着用着发现某条路挂了，就把它短暂降权。
//! 这里只管「选哪条路」，具体取什么数据仍由 modrinth.rs 决定。

use std::collections::HashMap;
use std::future::Future;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use reqwest::Client;
use tokio::sync::mpsc;

/// 资源站要求每个请求都报上名字，否则会被直接挡回来。
const UA: &str = "novalink-lumen-next/0.1.0 (NovaLink Lumen Next launcher)";

/// 一次测速只许等这么久；超过就说明这个源现在不该用。
const PROBE_LIMIT: Duration = Duration::from_millis(2500);
/// 测速结果的有效期：这段时间内直接沿用，别让每次搜索都先等一轮测速。
const BASE_TTL: Duration = Duration::from_secs(90);
/// 某个源刚失败后先冷落这么久，让真正能用的源顶上来。
const DOWN_TTL: Duration = Duration::from_secs(60);
/// 一次真实请求的上限。Modrinth 快，CF 偶尔要十几秒（它自己有 20 秒预算），
/// 所以两条路的忍耐度不同：卡住的是「没在回答」，不是「回答得慢」。
const MR_ATTEMPT_LIMIT: Duration = Duration::from_secs(6);
const CF_ATTEMPT_LIMIT: Duration = Duration::from_secs(20);
/// 一次挑源最多花这么久；换源也不能让用户一直对着空屏。
const MR_TOTAL_LIMIT: Duration = Duration::from_secs(9);
const CF_TOTAL_LIMIT: Duration = Duration::from_secs(22);
/// 候选最多四个：测速用 join! 拍四路，多出来的位置空着（目前远用不满）。
const MAX_CANDIDATES: usize = 4;

/// Modrinth 的多候选基址。前面是实测最快的，后面依次兜底。
/// 2026-12-05 实测（轻请求，见报告）：镜像 403ms、官方 1770ms，都返回 200。
/// 实测丢弃：modrinth.mcimirror.top（主机不可达）、mci.mcimirror.top（主机不可达）、
/// api.modrinth.cn（2.5 秒内无响应）、modrinth.zzxmc.top（TLS 握手失败）。
static MR_SOURCES: [&str; 2] = [
    "https://mod.mcimirror.top/modrinth/v2",
    "https://api.modrinth.com/v2",
];

/// CurseForge 只有这一个免 key 的代理可用；官方站要 API key，不直连。
/// 2026-12-05 实测：105ms 返回 200。实测丢弃：cf.mcimirror.top（`/v1` 与
/// `/curseforge/v1` 两种前缀都不通）、api.curseforge.com（403，缺 key）。
static CF_SOURCES: [&str; 1] = ["https://mod.mcimirror.top/curseforge/v1"];

/// 取数走哪条路；两条路的候选与测速请求都不一样。
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Route {
    Modrinth,
    CurseForge,
}

impl Route {
    /// 用作测速缓存的键，避免为两条路各开一个 map。
    fn key(self) -> u8 {
        match self {
            Self::Modrinth => 0,
            Self::CurseForge => 1,
        }
    }

    pub fn sources(self) -> &'static [&'static str] {
        match self {
            Self::Modrinth => &MR_SOURCES,
            Self::CurseForge => &CF_SOURCES,
        }
    }

    /// 测速用的轻请求：只要一条结果，拿到响应头就走，别为测速搬整页数据。
    fn probe_path(self) -> &'static str {
        match self {
            Self::Modrinth => "/search?limit=1&query=x",
            Self::CurseForge => "/mods/search?gameId=432&pageSize=1",
        }
    }

    fn attempt_limit(self) -> Duration {
        match self {
            Self::Modrinth => MR_ATTEMPT_LIMIT,
            Self::CurseForge => CF_ATTEMPT_LIMIT,
        }
    }

    fn total_limit(self) -> Duration {
        match self {
            Self::Modrinth => MR_TOTAL_LIMIT,
            Self::CurseForge => CF_TOTAL_LIMIT,
        }
    }
}

/// 当前选中的入口，以及它是多久测出来的。rtt_ms 为 u64::MAX 表示上一轮全都没连上。
#[derive(Clone)]
pub struct Base {
    pub url: String,
    pub rtt_ms: u64,
    pub at: Instant,
}

/// 每条路最近一次的测速结果。
static SPEED: OnceLock<Mutex<HashMap<u8, Base>>> = OnceLock::new();
/// 刚失败过的源 → 冷落截止时间。条目数是候选数级别，不会长。
static DOWN: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();

fn speed() -> &'static Mutex<HashMap<u8, Base>> {
    SPEED.get_or_init(|| Mutex::new(HashMap::new()))
}

fn down() -> &'static Mutex<HashMap<String, Instant>> {
    DOWN.get_or_init(|| Mutex::new(HashMap::new()))
}

fn cached(route: Route) -> Option<Base> {
    let map = speed().lock().ok()?;
    let hit = map.get(&route.key())?;
    // 上一轮全都失败了：这条结果不算数，下次调用必须重新测
    if hit.rtt_ms == u64::MAX || hit.at.elapsed() >= BASE_TTL {
        return None;
    }
    Some(hit.clone())
}

fn store(route: Route, base: Base) {
    if let Ok(mut map) = speed().lock() {
        map.insert(route.key(), base);
    }
}

/// 刚失败过的源排到后面；全都刚失败过就按原顺序来，别把路彻底堵死。
fn ranked(route: Route) -> Vec<&'static str> {
    let all = route.sources();
    let Ok(mut penalized) = down().lock() else {
        return all.to_vec();
    };
    penalized.retain(|_, until| *until > Instant::now());
    let usable: Vec<&'static str> = all
        .iter()
        .copied()
        .filter(|url| !penalized.contains_key(*url))
        .collect();
    if usable.is_empty() {
        all.to_vec()
    } else {
        usable
    }
}

fn probe_client() -> &'static Client {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        Client::builder()
            .user_agent(UA)
            .connect_timeout(PROBE_LIMIT)
            .build()
            .unwrap_or_default()
    })
}

/// 探一个候选：只算到拿到响应头为止，读 body 的耗时不代表取数速度。
/// 返回 None 表示这次不通（超时、连不上、状态码不成功都算）。
pub(crate) async fn probe_one(url: &str, path: &str) -> Option<u64> {
    let started = Instant::now();
    let request = probe_client().get(format!("{url}{path}")).send();
    let res = tokio::time::timeout(PROBE_LIMIT, request).await.ok()?.ok()?;
    if !res.status().is_success() {
        return None;
    }
    Some(started.elapsed().as_millis() as u64)
}

/// 探完就报到：慢的那条即便后来成功了，也已经没人等它。
async fn announce(route: Route, url: Option<&'static str>, tx: mpsc::Sender<(String, u64)>) {
    let Some(url) = url else {
        return;
    };
    if let Some(rtt) = probe_one(url, route.probe_path()).await {
        let _ = tx.send((url.to_string(), rtt)).await;
    }
}

/// 并行测所有候选，谁先成功谁赢。
///
/// join! 负责把四路推着一起跑，同时有人盯着消息口：第一条成功结果一到就收工，
/// 剩下几路直接放弃，所以它绝不会等最慢的那个候选——这正是「谁先成功谁赢」。
/// （只等消息口的话，四路全挂时要等到通道关闭才知道没人应答，正好也是我们要的结果。）
async fn race(route: Route, list: &[&'static str]) -> Option<(String, u64)> {
    debug_assert!(list.len() <= MAX_CANDIDATES);
    let slots = [
        list.first().copied(),
        list.get(1).copied(),
        list.get(2).copied(),
        list.get(3).copied(),
    ];
    let (tx, mut rx) = mpsc::channel::<(String, u64)>(list.len().max(1));
    let probes = async move {
        tokio::join!(
            announce(route, slots[0], tx.clone()),
            announce(route, slots[1], tx.clone()),
            announce(route, slots[2], tx.clone()),
            announce(route, slots[3], tx.clone()),
        );
    };
    let task = tokio::spawn(probes);
    // 收到第一条成功结果就撤掉还在跑的探测；四路全挂时通道会关闭，这里拿到 None
    let winner = rx.recv().await;
    task.abort();
    winner
}

/// 当前最快的入口。90 秒内重复调用直接用上次的结果，不重复测速。
pub async fn base(route: Route) -> Base {
    if let Some(hit) = cached(route) {
        return hit;
    }

    match race(route, &ranked(route)).await {
        Some((url, rtt_ms)) => {
            let base = Base {
                url,
                rtt_ms,
                at: Instant::now(),
            };
            store(route, base.clone());
            base
        }
        // 全都连不上：先把第一个地址交出去，让真正的请求去暴露问题，
        // rtt_ms = MAX 表示这条结果不算数，下次调用立刻重测。
        None => Base {
            url: route.sources()[0].to_string(),
            rtt_ms: u64::MAX,
            at: Instant::now(),
        },
    }
}

/// 请求成功：用它真实的耗时刷新「最快源」，并解除之前的降权。
pub async fn record_ok(route: Route, url: &str, rtt_ms: u64) {
    if let Ok(mut map) = down().lock() {
        map.remove(url);
    }
    store(
        route,
        Base {
            url: url.to_string(),
            rtt_ms,
            at: Instant::now(),
        },
    );
}

/// 请求失败：把这个源冷落 60 秒；缓存里正好是它就撤掉，好让下次重新测。
pub async fn record_failure(route: Route, url: &str) {
    if let Ok(mut map) = down().lock() {
        map.insert(url.to_string(), Instant::now() + DOWN_TTL);
    }
    if let Ok(mut map) = speed().lock() {
        let stale = map
            .get(&route.key())
            .map(|known| known.url == url)
            .unwrap_or(false);
        if stale {
            map.remove(&route.key());
        }
    }
}

/// 用当前最快的源取数；这一条不行就换下一个候选再试一次，最多两个源。
///
/// 失败和超时都会记到 mirrors 的账上，所以下一次挑源会跟着实际表现调整。
pub async fn with_fallback<T, F, Fut>(route: Route, f: F) -> Result<T, String>
where
    F: Fn(String) -> Fut,
    Fut: Future<Output = Result<T, String>>,
{
    run(route, route.total_limit(), f).await
}

/// 把候选线路一次全铺开抢：第一条给出完整结果的就用它，其余立刻撤。
///
/// 「测速最快的那条」不等于「最先跑完的那条」。测速量的是几百字节的握手往返，
/// 而一个热门模组的文件清单有上兆；镜像在小请求上飞快、带宽却被限住（实测同一条
/// 1.2 MB 的响应：官方 4 秒，镜像 40 秒）。这类接口只按 RTT 选源就会一直卡在慢路上，
/// 所以让几条路同时跑，谁先到用谁。
pub async fn first_ok<T, F, Fut>(route: Route, total: Duration, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: Fn(String) -> Fut + Send + Sync + 'static,
    Fut: Future<Output = Result<T, String>> + Send + 'static,
{
    let f = std::sync::Arc::new(f);
    let mut tasks = tokio::task::JoinSet::new();
    for url in route.sources() {
        let f = f.clone();
        tasks.spawn(async move { f(url.to_string()).await });
    }

    let mut last = String::new();
    let outcome = tokio::time::timeout(total, async {
        while let Some(joined) = tasks.join_next().await {
            match joined {
                Ok(Ok(value)) => return Ok(value),
                Ok(Err(message)) => last = message,
                Err(_) => last = "这一条线路没接上。".to_string(),
            }
        }
        Err(last.clone())
    })
    .await;
    // 已经拿到结果就别再让剩下的线路空跑
    tasks.abort_all();

    match outcome {
        Ok(Ok(value)) => Ok(value),
        Ok(Err(message)) => {
            let tail = message
                .trim()
                .trim_end_matches(|c: char| matches!(c, '。' | '.' | '，' | '；'));
            if tail.is_empty() {
                Err("资源站暂时连不上，检查网络后再试一次。".to_string())
            } else {
                Err(format!("{tail}；几条线路都试过了，检查网络后再试一次。"))
            }
        }
        Err(_) => Err("这份文件清单取得有点慢，稍后再试一次。".to_string()),
    }
}

async fn run<T, F, Fut>(route: Route, total: Duration, f: F) -> Result<T, String>
where
    F: Fn(String) -> Fut,
    Fut: Future<Output = Result<T, String>>,
{
    // 总预算从测速那一刻开始算：测速本身也要时间，不能让它把余量吃掉
    let started = Instant::now();
    let first = base(route).await;
    // 先试最快的，再按剩余候选的顺序兜底，同一条路不重复试
    let mut order = vec![first.url];
    for url in ranked(route) {
        if !order.iter().any(|known| known == url) {
            order.push(url.to_string());
        }
    }

    let mut last = String::new();
    for url in order.into_iter().take(2) {
        // 每一趟只许用到「总预算里剩下的那点」，这样即便两趟都卡住，
        // 也不会加起来超过约定的总时长——用户等的是结果，不是我们的重试次数。
        let remaining = total.saturating_sub(started.elapsed());
        if remaining.is_zero() {
            break;
        }
        let attempt = Instant::now();
        let limit = route.attempt_limit().min(remaining);
        match tokio::time::timeout(limit, f(url.clone())).await {
            Ok(Ok(value)) => {
                record_ok(route, &url, attempt.elapsed().as_millis() as u64).await;
                return Ok(value);
            }
            Ok(Err(message)) => {
                last = message;
                record_failure(route, &url).await;
            }
            Err(_) => {
                last = "资源站这次没在预期时间内回答。".to_string();
                record_failure(route, &url).await;
            }
        }
    }

    let tail = last.trim_end_matches(|c: char| matches!(c, '。' | '.' | '，' | '；'));
    if tail.is_empty() {
        Err("资源站暂时连不上，检查网络后再试一次。".to_string())
    } else {
        // 报错要说清「已经自动换过路」这件事，用户才知道不是自己操作错了
        Err(format!("{tail}；已自动换过镜像仍不行，检查网络后再试一次。"))
    }
}
