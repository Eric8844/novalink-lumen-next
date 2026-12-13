//! 资源站：模组、材质包、光影的搜索、详情、版本与下载。
//!
//! 这里只管两件事：从资源站把数据取回来，以及把用户选中的文件放进用户挑的目录。
//! 进度统一走 progress.rs 那条通道，界面不需要为资源下载再开一条。

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::mirrors::{self, Route};
use crate::Hub;

/// 资源站要求每个请求都报上名字，否则会被直接挡回来。
const UA: &str = "novalink-lumen-next/0.1.0 (NovaLink Lumen Next launcher)";
/// 一页固定这么多条：界面是滚动加载，一次太多反而卡。
const PAGE: u32 = 20;
/// 同一个文件连点两次也不能互相顶掉进度，所以每条下载都有独立编号。
static SEQ: AtomicU64 = AtomicU64::new(1);
/// 「文件地址 → sha512」：下载那一步手上只有地址，版本列表看到的校验值先记在这儿。
static FILE_HASHES: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
/// 这只是一份顺手的记录，条目满了整批换掉，不必精挑细选。
const FILE_HASHES_CAP: usize = 4096;

/// 见过的「Modrinth 项目 → CurseForge 数字编号」，查合并项目的版本时不用再找一遍。
static CF_IDS: OnceLock<Mutex<HashMap<String, u64>>> = OnceLock::new();
/// 分类表按资源类型缓存；资源站的分类不常改，一小时足够。
static CF_CATEGORIES: OnceLock<Mutex<HashMap<u32, (Instant, HashMap<String, u32>)>>> = OnceLock::new();
/// 翻译缓存常驻内存，文件只是让它跨次启动还在。
static TRANSLATE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();

/// 搜索页缓存：同一次筛选在短时间内被反复点开（切标签、返回列表）不用再等网络。
static SEARCH_CACHE: Cache<SearchPage> = OnceLock::new();
/// 项目详情缓存：详情页来回进出很频繁，内容却几乎不变。
static PROJECT_CACHE: Cache<ProjectDetail> = OnceLock::new();
/// 版本列表缓存：同一版本筛选第二次打开应该立刻有内容。
static VERSIONS_CACHE: Cache<Vec<ResVersion>> = OnceLock::new();

/// 带时间戳的小缓存；每个 map 都有条数上限，不会随使用无限长。
type Cache<T> = OnceLock<Mutex<HashMap<String, (Instant, T)>>>;

const SEARCH_TTL: Duration = Duration::from_secs(60);
const PROJECT_TTL: Duration = Duration::from_secs(300);
const VERSIONS_TTL: Duration = Duration::from_secs(60);
/// 每个 map 最多留这么多条，超了丢最旧的一条。
const CACHE_CAP: usize = 128;
/// CurseForge 那一侧先等这么久：等到了就合并，等不到先让 Modrinth 的结果出门。
const CF_HEADSTART: Duration = Duration::from_secs(4);
/// CurseForge 的整段预算：先返回之后它继续跑，回来会写进缓存供下次合并。
const CF_BUDGET: Duration = Duration::from_secs(20);
/// 版本列表里 CurseForge 的补充只等这么久，别让它拖慢主列表。
const CF_TAIL_BUDGET: Duration = Duration::from_secs(3);
/// 只有 CurseForge 的项目，文件清单全指望这一条线路；它挂住时宁可早点说
/// 「没取到」，也不要让那个卡片空转二十多秒。
const CF_VERSIONS_LIMIT: Duration = Duration::from_secs(10);
/// 两边合并那条路的整段上限：Modrinth 加 CurseForge 一起算。
const VERSIONS_LIMIT: Duration = Duration::from_secs(18);

const CATEGORY_TTL: Duration = Duration::from_secs(3600);
/// 一次最多同时问这么多条：并发一高，谷歌那边就开始回 429，整批都拿不到译文。
const TRANSLATE_BATCH: usize = 5;
/// 翻译整件事的上限；超时就把已翻好的先交出去（后面还有一条一条补翻的轮次）。
const TRANSLATE_LIMIT: Duration = Duration::from_secs(30);

const NO_NETWORK: &str = "没连上资源站，检查网络后再试一次。";
const BAD_JSON: &str = "资源站返回的内容看不懂，过一会儿再试一次。";
const BAD_DATA: &str = "资源站回来的内容没接收完整，重试一次看看。";

/* ---------------- 结构体（前端按 camelCase 收） ---------------- */

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SearchPage {
    pub items: Vec<SearchItem>,
    pub total: u32,
    pub offset: u32,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SearchItem {
    /// 项目本身的编号，查详情、查版本都用它
    pub id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub icon_url: Option<String>,
    pub downloads: u64,
    pub categories: Vec<String>,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub author: String,
    /// 这个项目在哪些平台能下到：modrinth / curseforge。
    /// 两个站都有的项目会合并成一张卡，所以这里可能是两条。
    pub sources: Vec<String>,
    /// 合并项目在 CurseForge 那边的数字编号，查那一侧的版本时要用
    pub curseforge_id: Option<u64>,
    /// 推荐条目：界面上永远排在最前面
    pub recommended: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct GalleryImage {
    pub url: String,
    pub title: Option<String>,
    pub description: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDetail {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    /// 详情页的介绍原文，前端当纯文本渲染
    pub body: String,
    pub icon_url: Option<String>,
    pub gallery: Vec<GalleryImage>,
    pub categories: Vec<String>,
    pub downloads: u64,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub source_url: Option<String>,
    pub issues_url: Option<String>,
    /// 详情接口本身不带作者名，这里放空串，作者以搜索列表里的为准
    pub author: String,
    /// 同搜索卡片：详情来自哪个平台
    pub sources: Vec<String>,
    /// 合并项目在 CurseForge 那边的数字编号，方便详情页找到另一侧的版本
    pub curseforge_id: Option<u64>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ResFile {
    pub url: String,
    pub filename: String,
    pub size: u64,
    /// 资源站给的 sha512（小写十六进制）。有它才谈得上「下下来的一定是那份文件」。
    pub sha512: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ResVersion {
    pub id: String,
    pub name: String,
    pub version_number: String,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub date_published: String,
    pub downloads: u64,
    pub file: Option<ResFile>,
    /// 这个文件来自哪个平台：modrinth / curseforge
    pub source: String,
    /// 这个文件需要的前置模组；解析不出名字的也保留，标题留空
    pub deps: Vec<Dep>,
}

/// 前置模组：前端点一下就能跳到那个模组的卡片。
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Dep {
    pub id: String,
    pub title: String,
    pub icon_url: String,
    /// required / optional / incompatible / embedded
    pub kind: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DirHint {
    pub dir: String,
    pub inside_game: bool,
    pub correct_folder: bool,
    pub game_dir: String,
    pub expected_folder: String,
    pub exists: bool,
}

/* ---------------- 取数的原始形状（对残缺字段尽量宽容） ---------------- */

#[derive(Deserialize, Default)]
#[serde(default)]
struct RawSearch {
    hits: Vec<RawHit>,
    total_hits: u64,
    offset: u64,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct RawHit {
    project_id: String,
    slug: String,
    title: String,
    description: String,
    author: String,
    icon_url: Option<String>,
    downloads: u64,
    categories: Vec<String>,
    /// 搜索命中里能装的游戏版本叫 versions，和详情里的 game_versions 不是同一个键
    versions: Vec<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct RawProject {
    id: String,
    slug: String,
    title: String,
    description: String,
    body: String,
    icon_url: Option<String>,
    gallery: Vec<RawGallery>,
    categories: Vec<String>,
    downloads: u64,
    game_versions: Vec<String>,
    loaders: Vec<String>,
    source_url: Option<String>,
    issues_url: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct RawGallery {
    url: Option<String>,
    title: Option<String>,
    description: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct RawVersion {
    id: String,
    name: String,
    version_number: String,
    game_versions: Vec<String>,
    loaders: Vec<String>,
    date_published: String,
    downloads: u64,
    files: Vec<RawFile>,
    dependencies: Vec<RawDep>,
}

/// 前置模组只给编号和关系，名字还要另外批量问一次。
#[derive(Deserialize, Default)]
#[serde(default)]
struct RawDep {
    /// 依赖游戏版本或加载器本体的那几条没有项目编号（实测整合包版本里很常见），只能当「没有前置」跳过。
    project_id: Option<String>,
    dependency_type: String,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct RawFile {
    url: String,
    filename: String,
    size: u64,
    primary: bool,
    /// Modrinth 在这里给 sha1 / sha512；老接口偶尔空着，所以默认空表。
    hashes: HashMap<String, String>,
}

/* ---------------- CurseForge 的原始形状 ---------------- */

#[derive(Deserialize, Default)]
#[serde(default)]
struct CfPage {
    data: Vec<CfMod>,
    pagination: CfPagination,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CfPagination {
    total_count: u64,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CfMod {
    id: u64,
    /// 6 模组、12 材质包、6552 光影、17 整合包；按 slug 找项目时用它排除整合包
    class_id: Option<u32>,
    name: String,
    slug: String,
    summary: String,
    download_count: u64,
    logo: Option<CfLogo>,
    links: CfLinks,
    /// 搜索接口里这个数组带着游戏版本和加载器编号，详情接口里就是全部可下载组合
    latest_files_indexes: Vec<CfIndex>,
    categories: Vec<CfCategory>,
    authors: Vec<CfAuthor>,
    screenshots: Vec<CfShot>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CfLogo {
    thumbnail_url: Option<String>,
    url: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CfLinks {
    source_url: Option<String>,
    issues_url: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CfIndex {
    game_version: String,
    mod_loader: Option<u32>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CfCategory {
    name: String,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CfAuthor {
    name: String,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CfShot {
    url: Option<String>,
    title: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct CfDetail {
    /// 项目不存在时镜像是 404，这里仍保留 Option 以防它改回 200 包一层空对象
    data: Option<CfMod>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct CfFiles {
    data: Vec<CfFile>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CfFile {
    id: u64,
    display_name: String,
    file_name: String,
    file_length: u64,
    file_date: String,
    download_count: u64,
    /// 镜像有时把加载器混进这个数组（"Fabric" / "Client"），不一定只有版本号
    game_versions: Vec<String>,
    mod_loaders: Vec<CfFileLoader>,
    download_url: Option<String>,
    dependencies: Vec<CfFileDep>,
}

/// CurseForge 文件的前置：modId + relationType（1 内嵌、2 可选、3 必需、5 冲突）。
#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CfFileDep {
    mod_id: u64,
    relation_type: u32,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct CfFileLoader {
    id: String,
}

/// 分类表：CurseForge 按资源类型给一份 slug → 数字编号的对照。
#[derive(Deserialize, Default)]
#[serde(default)]
struct CfCategoryList {
    data: Vec<CfCategoryEntry>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CfCategoryEntry {
    id: u32,
    slug: String,
}

/// 批量问项目资料（前置模组的名字和图标）时，返回的也是 data 数组。
#[derive(Deserialize, Default)]
#[serde(default)]
struct CfModsBatch {
    data: Vec<CfMod>,
}

/// Modrinth 的 /projects?ids=... 只用到名字和图标，别为它拉整份详情。
#[derive(Deserialize, Default)]
#[serde(default)]
struct RawBrief {
    id: String,
    title: String,
    icon_url: Option<String>,
}

/* ---------------- 小工具 ---------------- */

fn unknown_kind(kind: &str) -> String {
    format!("分不清「{kind}」是哪一类资源，刷新一下再试。")
}

/// 前端传的是 mod / resourcepack / shader，资源站按 project_type 认。
fn project_type(kind: &str) -> Result<&'static str, String> {
    match kind {
        "mod" => Ok("mod"),
        "resourcepack" => Ok("resourcepack"),
        "shader" => Ok("shader"),
        // 整合包在资源站也是独立的一类，搜出来就是一堆能直接装成版本的包
        "modpack" => Ok("modpack"),
        _ => Err(unknown_kind(kind)),
    }
}

/// 三类资源各自该放进哪个目录，和 contents.rs 用的名字保持一致。
pub fn folder_of(kind: &str) -> Result<&'static str, String> {
    match kind {
        "mod" => Ok("mods"),
        "resourcepack" => Ok("resourcepacks"),
        "shader" => Ok("shaderpacks"),
        "modpack" => Ok("modpacks"),
        _ => Err(unknown_kind(kind)),
    }
}

/// 搜索列表里能认出来的加载器；资源站把它们混在 categories 里一起返回。
const LOADERS: [&str; 7] = [
    "fabric",
    "forge",
    "neoforge",
    "quilt",
    "liteloader",
    "rift",
    "modloader",
];

fn tidy(value: Option<String>) -> Option<String> {
    value
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

fn status_message(code: u16) -> String {
    match code {
        404 => "这个东西在资源站上找不到了，回去重新选一个。".to_string(),
        429 => "资源站现在有点忙，过一会儿再试一次。".to_string(),
        _ => "资源站这次没给出结果，过一会儿再试一次。".to_string(),
    }
}

/// 只在设了 `NL_NET_DEBUG` 时打印：排查「这一趟到底走了哪条线、慢在哪」用。
fn net_log(message: String) {
    if std::env::var_os("NL_NET_DEBUG").is_some() {
        eprintln!("[net] {message}");
    }
}

/// 连接阶段只等 10 秒；不设整体超时，否则大文件下到一半会被掐断。
fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .user_agent(UA)
        .build()
        .unwrap_or_default()
}

async fn get_text(
    client: &reqwest::Client,
    url: &str,
    query: &[(&str, String)],
) -> Result<String, String> {
    let mut request = client.get(url);
    if !query.is_empty() {
        // 交给 reqwest 拼参数，引号和方括号都会被正确编码
        request = request.query(query);
    }
    let res = request
        .send()
        .await
        .map_err(|_| NO_NETWORK.to_string())?;
    if !res.status().is_success() {
        return Err(status_message(res.status().as_u16()));
    }
    res.text().await.map_err(|_| BAD_DATA.to_string())
}

fn parse<T: for<'de> Deserialize<'de>>(text: &str) -> Result<T, String> {
    serde_json::from_str::<T>(text).map_err(|_| BAD_JSON.to_string())
}

/* ---------------- 短时缓存 ---------------- */

fn cache_get<T: Clone>(cache: &'static Cache<T>, key: &str, ttl: Duration) -> Option<T> {
    let all = cache.get_or_init(|| Mutex::new(HashMap::new())).lock().ok()?;
    let (at, value) = all.get(key)?;
    if at.elapsed() >= ttl {
        return None;
    }
    Some(value.clone())
}

fn cache_put<T>(cache: &'static Cache<T>, key: String, value: T) {
    let Ok(mut all) = cache.get_or_init(|| Mutex::new(HashMap::new())).lock() else {
        return;
    };
    // 先腾位再加：只丢最旧的一条，热着的条目不会被连带清掉
    if all.len() >= CACHE_CAP && !all.contains_key(&key) {
        let oldest = all
            .iter()
            .min_by_key(|(_, (at, _))| *at)
            .map(|(key, _)| key.clone());
        if let Some(oldest) = oldest {
            all.remove(&oldest);
        }
    }
    all.insert(key, (Instant::now(), value));
}

/// 缓存键按固定字段拼；字段里的竖线要先抹掉，否则不同条件会拼出同一个键。
fn clean(value: Option<&str>) -> String {
    value.unwrap_or("").trim().replace('|', " ")
}

fn search_key(
    prefix: &str,
    kind: &str,
    query: &str,
    game_version: Option<&str>,
    loader: Option<&str>,
    category: Option<&str>,
    offset: u32,
) -> String {
    format!(
        "{prefix}|{kind}|{}|{}|{}|{}|{offset}",
        clean(Some(query)),
        clean(game_version),
        clean(loader),
        clean(category)
    )
}


/* ---------------- 平台差异 ---------------- */

/// CurseForge 用数字区分资源类型：6 模组、12 材质包、6552 光影。
fn cf_class(kind: &str) -> u32 {
    match kind {
        "mod" => 6,
        "resourcepack" => 12,
        // CurseForge 的整合包是 4471，给错了会搜出一堆不相干的东西
        "modpack" => 4471,
        _ => 6552,
    }
}

/// CurseForge 的加载器也论编号；认不出来的就不带这个筛选，别把结果筛空。
fn cf_loader(value: &str) -> Option<u32> {
    match value.to_ascii_lowercase().as_str() {
        "forge" => Some(1),
        "fabric" => Some(4),
        "quilt" => Some(5),
        "neoforge" => Some(6),
        _ => None,
    }
}

/// 编号变回名字，和 Modrinth 那边共用一套写法。
fn loader_name(value: u32) -> Option<&'static str> {
    match value {
        1 => Some("forge"),
        4 => Some("fabric"),
        5 => Some("quilt"),
        6 => Some("neoforge"),
        _ => None,
    }
}

/// 文件里的加载器编号形如 "fabric-0.16.5"，也可能只是 "Fabric"；取前缀对比。
fn loader_from_id(value: &str) -> Option<&'static str> {
    let name = value.trim().split('-').next()?.to_ascii_lowercase();
    match name.as_str() {
        "fabric" => Some("fabric"),
        "forge" => Some("forge"),
        "neoforge" => Some("neoforge"),
        "quilt" => Some("quilt"),
        "liteloader" => Some("liteloader"),
        "rift" => Some("rift"),
        "modloader" => Some("modloader"),
        _ => None,
    }
}

/// 文件接口的 gameVersions 里常混着 "Fabric"、"Client" 这类标记，
/// 只有数字开头的才是真正的游戏版本，别直接摊给界面看。
fn is_game_version(value: &str) -> bool {
    value
        .trim()
        .chars()
        .next()
        .map(|c| c.is_ascii_digit())
        .unwrap_or(false)
}

fn push_unique(list: &mut Vec<String>, value: String) {
    let value = value.trim();
    if value.is_empty() {
        return;
    }
    if !list.iter().any(|item| item.eq_ignore_ascii_case(value)) {
        list.push(value.to_string());
    }
}

/// 合并标题时只留字母数字：大小写、空格、破折号都不该把同一张卡拆成两张。
fn normalize_title(title: &str) -> String {
    title
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

fn same_project(left: &SearchItem, right: &SearchItem) -> bool {
    let left_slug = left.slug.trim().to_ascii_lowercase();
    let right_slug = right.slug.trim().to_ascii_lowercase();
    if !left_slug.is_empty() && left_slug == right_slug {
        return true;
    }
    let left_title = normalize_title(&left.title);
    !left_title.is_empty() && left_title == normalize_title(&right.title)
}

/// Modrinth 侧：走 mirrors 选出的当前最快入口，挂了自动换下一条。
async fn mr_json<T: for<'de> Deserialize<'de>>(
    client: &reqwest::Client,
    path: &str,
    query: &[(&str, String)],
) -> Result<T, String> {
    mirrors::with_fallback(Route::Modrinth, |base| async move {
        let text = get_text(client, &format!("{base}{path}"), query).await?;
        parse::<T>(&text)
    })
    .await
}

/// 文件清单专用：几条线路同时抢，谁先给出完整结果用谁。
/// 想看它到底走了哪条路、每一趟花了多久，就把环境变量 `NL_NET_DEBUG=1` 打开。
async fn mr_json_race<T: for<'de> Deserialize<'de> + Send + 'static>(
    client: &reqwest::Client,
    path: &str,
    query: &[(&str, String)],
) -> Result<T, String> {
    let client = client.clone();
    let path = path.to_string();
    let query: Vec<(String, String)> = query
        .iter()
        .map(|(key, value)| ((*key).to_string(), value.clone()))
        .collect();
    mirrors::first_ok(Route::Modrinth, VERSIONS_LIMIT, move |base| {
        let client = client.clone();
        let path = path.clone();
        let query = query.clone();
        let started = std::time::Instant::now();
        async move {
            let pairs: Vec<(&str, String)> = query
                .iter()
                .map(|(key, value)| (key.as_str(), value.clone()))
                .collect();
            let outcome = match get_text(&client, &format!("{base}{path}"), &pairs).await {
                Ok(text) => {
                    net_log(format!("{} 取回 {} 字节", base, text.len()));
                    parse::<T>(&text)
                }
                Err(why) => Err(why),
            };
            net_log(format!(
                "{} 这一趟 {} ms -> {}",
                base,
                started.elapsed().as_millis(),
                match &outcome {
                    Ok(_) => "成功".to_string(),
                    Err(why) => format!("失败：{why}"),
                }
            ));
            outcome
        }
    })
    .await
}

/// CurseForge 侧同理，只是候选里只有代理可用，没有官方站可退。
async fn cf_json<T: for<'de> Deserialize<'de>>(
    client: &reqwest::Client,
    path: &str,
    query: &[(&str, String)],
) -> Result<T, String> {
    mirrors::with_fallback(Route::CurseForge, |base| async move {
        let text = get_text(client, &format!("{base}{path}"), query).await?;
        parse(&text)
    })
    .await
}

/// 少数接口（批量查模组资料）要用 POST，选源与失败处理跟 cf_json 一致。
async fn cf_post_json<T: for<'de> Deserialize<'de>>(
    client: &reqwest::Client,
    path: &str,
    body: &serde_json::Value,
) -> Result<T, String> {
    mirrors::with_fallback(Route::CurseForge, |base| {
        let request = client.post(format!("{base}{path}")).json(body).send();
        async move {
            let res = request.await.map_err(|_| NO_NETWORK.to_string())?;
            if !res.status().is_success() {
                return Err(status_message(res.status().as_u16()));
            }
            let text = res.text().await.map_err(|_| BAD_DATA.to_string())?;
            parse(&text)
        }
    })
    .await
}

/// 记下合并项目的另一侧编号，后面查版本、详情都能直接用。
fn remember_cf_id(mr_id: &str, cf_id: u64) {
    if let Ok(mut map) = CF_IDS
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
    {
        map.insert(mr_id.to_string(), cf_id);
    }
}

fn known_cf_id(mr_id: &str) -> Option<u64> {
    CF_IDS
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .ok()
        .and_then(|map| map.get(mr_id).copied())
}

/// CurseForge 的筛选只认数字分类编号，而且两个站的叫法不总一样。
/// optimization 在那边叫 performance（6814）；其余先按同名找，找不到就放弃这一路。
async fn cf_category_id(client: &reqwest::Client, class: u32, slug: &str) -> Option<u32> {
    let wanted = match slug {
        "optimization" => "performance",
        other => other,
    };
    let map = cf_categories(client, class).await?;
    map.get(wanted).copied()
}

async fn cf_categories(
    client: &reqwest::Client,
    class: u32,
) -> Option<HashMap<String, u32>> {
    if let Some(map) = CF_CATEGORIES.get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .ok()
        .and_then(|all| {
            all.get(&class)
                .filter(|(at, _)| at.elapsed() < CATEGORY_TTL)
                .map(|(_, map)| map.clone())
        })
    {
        return Some(map);
    }

    let list: CfCategoryList = cf_json(
        client,
        "/categories",
        &[
            ("gameId", "432".to_string()),
            ("classId", class.to_string()),
        ],
    )
    .await
    .ok()?;
    let map: HashMap<String, u32> = list
        .data
        .into_iter()
        .filter_map(|entry| {
            let slug = entry.slug.trim().to_ascii_lowercase();
            if slug.is_empty() {
                None
            } else {
                Some((slug, entry.id))
            }
        })
        .collect();
    if map.is_empty() {
        return None;
    }
    if let Ok(mut all) = CF_CATEGORIES
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
    {
        all.insert(class, (Instant::now(), map.clone()));
    }
    Some(map)
}

/// Modrinth 的依赖关系直接就是这些词；认不出的（比如 unsupported）就不展示。
fn dep_kind_mr(raw: &str) -> Option<&'static str> {
    match raw.trim() {
        "required" => Some("required"),
        "optional" => Some("optional"),
        "incompatible" => Some("incompatible"),
        "embedded" => Some("embedded"),
        _ => None,
    }
}

/// CurseForge 用编号：1 内嵌、2 可选、3 必需、5 冲突；工具类依赖不展示。
fn dep_kind_cf(raw: u32) -> Option<&'static str> {
    match raw {
        3 => Some("required"),
        2 => Some("optional"),
        1 => Some("embedded"),
        5 => Some("incompatible"),
        _ => None,
    }
}

/// 编号带平台前缀：mr: 指 Modrinth，cf: 指 CurseForge。
/// 老前端可能还传不带前缀的 Modrinth 编号，继续按 Modrinth 处理。
fn split_id(raw: &str) -> Result<(&'static str, String), String> {
    let raw = raw.trim();
    if raw.is_empty() {
        return Err("没有拿到要查看的项目".to_string());
    }
    let (platform, rest) = if let Some(rest) = raw.strip_prefix("cf:") {
        ("cf", rest)
    } else if let Some(rest) = raw.strip_prefix("mr:") {
        ("mr", rest)
    } else {
        ("mr", raw)
    };
    let id = rest.trim();
    if id.is_empty() {
        return Err("没有拿到要查看的项目".to_string());
    }
    if id.contains('/') || id.contains('?') || id.contains('#') || id.contains(':') {
        return Err("这个项目的编号不对劲，回去重新选一个。".to_string());
    }
    Ok((platform, id.to_string()))
}

fn cf_mod_id(id: &str) -> Result<u64, String> {
    id.parse::<u64>()
        .map_err(|_| "这个项目的编号不对劲，回去重新选一个。".to_string())
}

/* ---------------- 搜索 ---------------- */

/// 两个站都有的项目合成一张卡：以 Modrinth 条目为主，累计下载量、并起筛选项。
/// 只有 CurseForge 才有的条目补在后面，最后统一按热度排。
fn merge_pages(mut items: Vec<SearchItem>, curseforge: Vec<SearchItem>) -> Vec<SearchItem> {
    let mut matched = vec![false; curseforge.len()];
    for item in items.iter_mut() {
        let found = curseforge
            .iter()
            .enumerate()
            .position(|(index, other)| !matched[index] && same_project(item, other));
        let Some(index) = found else { continue };
        matched[index] = true;
        let other = &curseforge[index];
        push_unique(&mut item.sources, "curseforge".to_string());
        // 记下另一侧的编号，详情和版本列表就不用再找一遍
        if let Some(cf_id) = other.curseforge_id {
            item.curseforge_id = Some(cf_id);
            remember_cf_id(&item.id, cf_id);
        }
        item.downloads = item.downloads.saturating_add(other.downloads);
        for category in &other.categories {
            push_unique(&mut item.categories, category.clone());
        }
        for version in &other.game_versions {
            push_unique(&mut item.game_versions, version.clone());
        }
        for loader in &other.loaders {
            push_unique(&mut item.loaders, loader.clone());
        }
    }
    for (index, item) in curseforge.into_iter().enumerate() {
        if !matched[index] {
            items.push(item);
        }
    }
    // 排序稳定，下载量相同的保持原来两边的先后
    items.sort_by(|left, right| right.downloads.cmp(&left.downloads));
    items
}

/// Modrinth 的 facets 是「同一层或、跨层且」的结构，所以每个条件单独放一层。
fn mr_facets(
    kind: &str,
    game_version: Option<&str>,
    loader: Option<&str>,
    category: Option<&str>,
) -> Result<String, String> {
    let mut facets: Vec<Vec<String>> = vec![vec![format!("project_type:{kind}")]];
    if let Some(version) = game_version {
        facets.push(vec![format!("versions:{version}")]);
    }
    // 加载器只对模组有意义；材质包、光影就算传了也不按它筛
    if kind == "mod" {
        if let Some(loader) = loader {
            facets.push(vec![format!("categories:{loader}")]);
        }
    }
    if let Some(category) = category {
        facets.push(vec![format!("categories:{category}")]);
    }
    serde_json::to_string(&facets)
        .map_err(|_| "这次的筛选条件没发出去，改一下再试。".to_string())
}

/// 只问 Modrinth 的一页：先用它把列表铺出来，慢的那一路随后再合。
async fn mr_search(
    client: &reqwest::Client,
    kind: &str,
    query: &str,
    game_version: Option<&str>,
    loader: Option<&str>,
    category: Option<&str>,
    offset: u32,
) -> Result<SearchPage, String> {
    let mr_params = [
        ("query", query.trim().to_string()),
        ("limit", PAGE.to_string()),
        ("offset", offset.to_string()),
        ("index", "relevance".to_string()),
        ("facets", mr_facets(kind, game_version, loader, category)?),
    ];
    let raw: RawSearch = mr_json(client, "/search", &mr_params).await?;
    Ok(SearchPage {
        items: raw.hits.into_iter().map(SearchItem::from).collect(),
        total: raw.total_hits.min(u32::MAX as u64) as u32,
        offset,
    })
}

/// CurseForge 的一页。分类在那边对不上时返回 None，整个 CF 那一路安静跳过。
async fn cf_search(
    client: &reqwest::Client,
    kind: &str,
    query: &str,
    game_version: Option<&str>,
    loader: Option<&str>,
    category: Option<&str>,
    offset: u32,
) -> Result<Option<SearchPage>, String> {
    // CurseForge 默认排序很飘，搜 sodium 时正主会掉到第三页；按热度排才稳得住。
    let mut cf_params: Vec<(&str, String)> = vec![
        ("gameId", "432".to_string()),
        ("classId", cf_class(kind).to_string()),
        ("index", offset.to_string()),
        ("pageSize", PAGE.to_string()),
        ("sortField", "2".to_string()),
        ("sortOrder", "desc".to_string()),
    ];
    if let Some(category) = category {
        let Some(category_id) = cf_category_id(client, cf_class(kind), category).await else {
            return Ok(None);
        };
        cf_params.push(("categoryId", category_id.to_string()));
    }
    if !query.trim().is_empty() {
        cf_params.push(("searchFilter", query.trim().to_string()));
    }
    if let Some(version) = game_version {
        cf_params.push(("gameVersion", version.to_string()));
    }
    if kind == "mod" {
        if let Some(loader) = loader {
            if let Some(value) = cf_loader(loader) {
                cf_params.push(("modLoaderType", value.to_string()));
            }
        }
    }

    let page: CfPage = cf_json(client, "/mods/search", &cf_params).await?;
    Ok(Some(SearchPage {
        items: page.data.into_iter().map(SearchItem::from).collect(),
        total: page.pagination.total_count.min(u32::MAX as u64) as u32,
        offset,
    }))
}

/* ---------------- 搜索 ---------------- */

/// 只问 Modrinth 的一页，带 60 秒缓存：切成别的标签再切回来不该再等网络。
async fn mr_page_cached(
    client: &reqwest::Client,
    kind: &str,
    query: &str,
    game_version: Option<&str>,
    loader: Option<&str>,
    category: Option<&str>,
    offset: u32,
) -> Result<SearchPage, String> {
    let key = search_key("mr", kind, query, game_version, loader, category, offset);
    if let Some(hit) = cache_get(&SEARCH_CACHE, &key, SEARCH_TTL) {
        return Ok(hit);
    }
    let page = mr_search(client, kind, query, game_version, loader, category, offset).await?;
    cache_put(&SEARCH_CACHE, key, page.clone());
    Ok(page)
}

/// CurseForge 的一页，同样带缓存；分类在那边对不上时返回 None，这一路安静跳过。
async fn cf_page_cached(
    client: &reqwest::Client,
    kind: &str,
    query: &str,
    game_version: Option<&str>,
    loader: Option<&str>,
    category: Option<&str>,
    offset: u32,
) -> Option<SearchPage> {
    let key = search_key("cf", kind, query, game_version, loader, category, offset);
    if let Some(hit) = cache_get(&SEARCH_CACHE, &key, SEARCH_TTL) {
        return Some(hit);
    }
    // 分类对不上、镜像挂了都当「这一路这次没有」，不影响 Modrinth 的结果
    let page = cf_search(client, kind, query, game_version, loader, category, offset)
        .await
        .ok()
        .flatten()?;
    cache_put(&SEARCH_CACHE, key, page.clone());
    Some(page)
}

/// 只查 Modrinth：先让列表有东西可显示，再拿合并结果替换。
pub async fn search_mr(
    kind: &str,
    query: &str,
    game_version: Option<String>,
    loader: Option<String>,
    category: Option<String>,
    offset: Option<u32>,
) -> Result<SearchPage, String> {
    let kind = project_type(kind)?;
    let game_version = tidy(game_version);
    let loader = tidy(loader);
    let category = tidy(category).filter(|value| !value.eq_ignore_ascii_case("all"));
    let client = client();
    mr_page_cached(
        &client,
        kind,
        query,
        game_version.as_deref(),
        loader.as_deref(),
        category.as_deref(),
        offset.unwrap_or(0),
    )
    .await
}

pub async fn search(
    kind: &str,
    query: &str,
    game_version: Option<String>,
    loader: Option<String>,
    category: Option<String>,
    offset: Option<u32>,
) -> Result<SearchPage, String> {
    let kind = project_type(kind)?;
    let offset = offset.unwrap_or(0);
    let game_version = tidy(game_version);
    let loader = tidy(loader);
    let category = tidy(category).filter(|value| !value.eq_ignore_ascii_case("all"));

    let key = search_key(
        "all",
        kind,
        query,
        game_version.as_deref(),
        loader.as_deref(),
        category.as_deref(),
        offset,
    );
    if let Some(hit) = cache_get(&SEARCH_CACHE, &key, SEARCH_TTL) {
        return Ok(hit);
    }

    let client = client();
    // CurseForge 那边的搜索在镜像上常常要十几秒。先让它在自己的任务里跑，
    // 只等一小会儿：赶上就合并，赶不上就先按 Modrinth 出结果；
    // 它跑完会把那一页写进缓存，用户下次翻到这页时直接补上。
    let mut cf_task = tokio::spawn({
        let client = client.clone();
        let kind = kind.to_string();
        let query = query.to_string();
        let game_version = game_version.clone();
        let loader = loader.clone();
        let category = category.clone();
        async move {
            let page = cf_page_cached(
                &client,
                &kind,
                &query,
                game_version.as_deref(),
                loader.as_deref(),
                category.as_deref(),
                offset,
            );
            tokio::time::timeout(CF_BUDGET, page).await.ok().flatten()
        }
    });

    let (mirror, waited) = tokio::join!(
        mr_page_cached(
            &client,
            kind,
            query,
            game_version.as_deref(),
            loader.as_deref(),
            category.as_deref(),
            offset,
        ),
        async { tokio::time::timeout(CF_HEADSTART, &mut cf_task).await },
    );
    let deferred = waited.is_err();
    let cf_page = match waited {
        Ok(Ok(page)) => page,
        _ => None,
    };

    // 两边都没结果（不是「空结果」）才报网络问题
    if mirror.is_err() && cf_page.is_none() {
        return Err(NO_NETWORK.to_string());
    }

    let mut total = 0u64;
    let mr_items = match mirror {
        Ok(page) => {
            total = total.saturating_add(page.total as u64);
            page.items
        }
        // Modrinth 全连不上时只影响这一路，CurseForge 有货就先给它
        Err(_) => Vec::new(),
    };
    let cf_items = match cf_page {
        Some(page) => {
            total = total.saturating_add(page.total as u64);
            page.items
        }
        // 没赶上、或者分类对不上被跳过，就把这一路当空
        None => Vec::new(),
    };

    let page = SearchPage {
        items: merge_pages(mr_items, cf_items),
        // 两张表的条目会重叠，去重后总数只会更少，所以加起来是个上限估算
        total: total.min(u32::MAX as u64) as u32,
        offset,
    };
    // CurseForge 没赶上就先不存这份「不完整」的合并页，
    // 否则它补回来之后还会被这里的旧结果顶掉。
    if !deferred {
        cache_put(&SEARCH_CACHE, key, page.clone());
    }
    Ok(page)
}

/// 推荐名单：装完基本不会卸的那几个，按 slug 认，换镜像也不影响。
const RECOMMENDED: &[&str] = &[
    "sodium",
    "iris",
    "fabric-api",
    "lithium",
    "immediatelyfast",
    "ferrite-core",
    "modmenu",
    "jei",
    "xaeros-minimap",
    "appleskin",
    "continuity",
    "krypton",
    "c2me-fabric",
    "complementary-reimagined",
    "bsl-shaders",
    "fresh-animations",
];

fn is_recommended(slug: &str) -> bool {
    RECOMMENDED.contains(&slug.to_ascii_lowercase().as_str())
}

impl From<RawHit> for SearchItem {
    fn from(hit: RawHit) -> Self {
        let loaders = hit
            .categories
            .iter()
            .filter(|category| LOADERS.contains(&category.to_ascii_lowercase().as_str()))
            .cloned()
            .collect();
        let id = format!("mr:{}", hit.project_id);
        let recommended = is_recommended(&hit.slug);
        // 之前搜过一次的话，另一侧的编号已经在手边了
        let curseforge_id = known_cf_id(&id);
        Self {
            id,
            slug: hit.slug,
            title: hit.title,
            description: hit.description,
            icon_url: hit.icon_url.filter(|url| !url.trim().is_empty()),
            downloads: hit.downloads,
            categories: hit.categories,
            game_versions: hit.versions,
            loaders,
            author: hit.author,
            sources: vec!["modrinth".to_string()],
            curseforge_id,
            recommended,
        }
    }
}

impl From<CfMod> for SearchItem {
    fn from(project: CfMod) -> Self {
        let mut categories = Vec::new();
        for category in &project.categories {
            push_unique(&mut categories, category.name.to_lowercase());
        }
        let mut game_versions = Vec::new();
        let mut loaders = Vec::new();
        for index in &project.latest_files_indexes {
            push_unique(&mut game_versions, index.game_version.clone());
            if let Some(loader) = index.mod_loader.and_then(loader_name) {
                push_unique(&mut loaders, loader.to_string());
            }
        }
        let icon_url = project.logo.as_ref().and_then(|logo| {
            tidy(logo.thumbnail_url.clone().or_else(|| logo.url.clone()))
        });
        let number = project.id;
        let recommended = is_recommended(&project.slug);
        Self {
            id: format!("cf:{number}"),
            slug: project.slug,
            title: project.name,
            description: project.summary,
            icon_url,
            downloads: project.download_count,
            categories,
            game_versions,
            loaders,
            author: project
                .authors
                .first()
                .map(|author| author.name.clone())
                .unwrap_or_default(),
            sources: vec!["curseforge".to_string()],
            curseforge_id: Some(number),
            recommended,
        }
    }
}

/* ---------------- 项目详情 ---------------- */

pub async fn project(id: &str) -> Result<ProjectDetail, String> {
    let (platform, id) = split_id(id)?;
    // 详情页来回切标签很常见，5 分钟内直接给同一份，别再问一遍
    let key = format!("{platform}:{id}");
    if let Some(hit) = cache_get(&PROJECT_CACHE, &key, PROJECT_TTL) {
        return Ok(hit);
    }
    let client = client();
    let detail = match platform {
        "cf" => cf_project(&client, &id).await?,
        _ => mr_project(&client, &id).await?,
    };
    cache_put(&PROJECT_CACHE, key, detail.clone());
    Ok(detail)
}

async fn mr_project(client: &reqwest::Client, id: &str) -> Result<ProjectDetail, String> {
    let raw: RawProject = mr_json(client, &format!("/project/{id}"), &[]).await?;
    let project_id = if raw.id.trim().is_empty() {
        id.to_string()
    } else {
        raw.id.clone()
    };
    let mut sources = vec!["modrinth".to_string()];
    // 搜索合并过的话就知道它在 CurseForge 那边的编号，详情页可以直接给出双源版本
    let curseforge_id = known_cf_id(&project_id);
    if curseforge_id.is_some() {
        sources.push("curseforge".to_string());
    }

    Ok(ProjectDetail {
        id: format!("mr:{project_id}"),
        slug: raw.slug,
        title: raw.title,
        description: raw.description,
        body: raw.body,
        icon_url: raw.icon_url.filter(|url| !url.trim().is_empty()),
        // 没有地址的图片前端渲染不出来，干脆不给；顺序保持资源站原来的
        gallery: raw
            .gallery
            .into_iter()
            .filter_map(|image| {
                let url = image.url?;
                if url.trim().is_empty() {
                    return None;
                }
                Some(GalleryImage {
                    url,
                    title: image.title.filter(|t| !t.trim().is_empty()),
                    description: image.description.filter(|d| !d.trim().is_empty()),
                })
            })
            .collect(),
        categories: raw.categories,
        downloads: raw.downloads,
        game_versions: raw.game_versions,
        loaders: raw.loaders,
        source_url: raw.source_url.filter(|url| !url.trim().is_empty()),
        issues_url: raw.issues_url.filter(|url| !url.trim().is_empty()),
        author: String::new(),
        sources,
        curseforge_id,
    })
}

async fn cf_project(client: &reqwest::Client, id: &str) -> Result<ProjectDetail, String> {
    let number = cf_mod_id(id)?;
    let detail: CfDetail = cf_json(client, &format!("/mods/{number}"), &[]).await?;
    let raw = detail
        .data
        .ok_or_else(|| "这个项目在 CurseForge 上找不到了，回去重新选一个。".to_string())?;

    let mut categories = Vec::new();
    for category in &raw.categories {
        push_unique(&mut categories, category.name.to_lowercase());
    }
    let mut game_versions = Vec::new();
    let mut loaders = Vec::new();
    for index in &raw.latest_files_indexes {
        push_unique(&mut game_versions, index.game_version.clone());
        if let Some(loader) = index.mod_loader.and_then(loader_name) {
            push_unique(&mut loaders, loader.to_string());
        }
    }
    let icon_url = raw
        .logo
        .as_ref()
        .and_then(|logo| tidy(logo.thumbnail_url.clone().or_else(|| logo.url.clone())));

    Ok(ProjectDetail {
        id: format!("cf:{}", raw.id),
        slug: raw.slug,
        title: raw.name,
        description: raw.summary.clone(),
        // CurseForge 的 /description 路径在镜像上不可用，简介原文就是详情正文
        body: raw.summary,
        icon_url,
        gallery: raw
            .screenshots
            .into_iter()
            .filter_map(|shot| {
                let url = shot.url?;
                if url.trim().is_empty() {
                    return None;
                }
                Some(GalleryImage {
                    url,
                    title: shot.title.filter(|title| !title.trim().is_empty()),
                    description: None,
                })
            })
            .collect(),
        categories,
        downloads: raw.download_count,
        game_versions,
        loaders,
        source_url: raw.links.source_url.filter(|url| !url.trim().is_empty()),
        issues_url: raw.links.issues_url.filter(|url| !url.trim().is_empty()),
        author: raw
            .authors
            .first()
            .map(|author| author.name.clone())
            .unwrap_or_default(),
        sources: vec!["curseforge".to_string()],
        curseforge_id: Some(raw.id),
    })
}

/* ---------------- 版本列表 ---------------- */

pub async fn versions(
    id: &str,
    game_version: Option<String>,
    loader: Option<String>,
) -> Result<Vec<ResVersion>, String> {
    let (platform, id) = split_id(id)?;
    let game_version = tidy(game_version);
    let loader = tidy(loader);
    let key = format!(
        "{platform}:{id}|{}|{}",
        clean(game_version.as_deref()),
        clean(loader.as_deref())
    );
    if let Some(hit) = cache_get(&VERSIONS_CACHE, &key, VERSIONS_TTL) {
        return Ok(hit);
    }
    let client = client();
    let slow = || "这份文件清单取得有点慢，稍后再试一次。".to_string();
    let (list, complete) = match platform {
        "cf" => {
            let got = tokio::time::timeout(
                CF_VERSIONS_LIMIT,
                cf_versions(&client, &id, game_version, loader),
            )
            .await;
            match got {
                Ok(Ok(list)) => (list, true),
                Ok(Err(why)) => return Err(why),
                Err(_) => return Err(slow()),
            }
        }
        _ => match tokio::time::timeout(
            VERSIONS_LIMIT,
            mr_versions_merged(&client, &id, game_version, loader),
        )
        .await
        {
            Ok(Ok(pair)) => pair,
            Ok(Err(why)) => return Err(why),
            Err(_) => return Err(slow()),
        },
    };
    // 另一半没赶上的话这份列表是不全的，只把它交出去、不记下来，
    // 下一次还会再问一遍，等它补齐之后再进缓存。
    // 空列表也不记：那样一个资源会在一整分钟里都显示成「一份文件都没有」。
    if complete && !list.is_empty() {
        cache_put(&VERSIONS_CACHE, key, list.clone());
    }
    Ok(list)
}

/// 合并项目两边的版本都要给：Modrinth 排在前面，CurseForge 接在后面。
/// 返回值里第二项表示另一半是否赶上了：没赶上就别把半份列表缓存 60 秒。
async fn mr_versions_merged(
    client: &reqwest::Client,
    id: &str,
    game_version: Option<String>,
    loader: Option<String>,
) -> Result<(Vec<ResVersion>, bool), String> {
    // 两路同时跑：查 CurseForge 那边是哪个编号、再拉文件，这一串常常要两三秒，
    // 只给很短一段预算，超时就先把 Modrinth 那份交给界面。
    let curseforge = async {
        // 另一边是哪个项目：搜索时记过就直接用，没记过就拿两边一致的 slug 去对一次
        let cf_id = match known_cf_id(id) {
            Some(number) => Some(number),
            None => find_cf_id(client, id).await,
        };
        let Some(cf_id) = cf_id else {
            return Vec::new();
        };
        remember_cf_id(id, cf_id);
        // 另一侧没回应不该让整页版本变成报错，Modrinth 的照样能看
        cf_versions(client, &cf_id.to_string(), game_version.clone(), loader.clone())
            .await
            .unwrap_or_default()
    };
    let (list, waited) = tokio::join!(
        mr_versions(client, id, game_version.clone(), loader.clone()),
        async { tokio::time::timeout(CF_TAIL_BUDGET, curseforge).await },
    );
    let mut list = list?;
    let complete = waited.is_ok();
    list.extend(waited.unwrap_or_default());
    Ok((list, complete))
}

/// mr:AANobbMI 在 CurseForge 那边对应哪个编号：两边 slug 一致，且得是同一种资源，
/// 否则搜 iris 会碰上同为 iris 的整合包。
async fn find_cf_id(client: &reqwest::Client, id: &str) -> Option<u64> {
    let project: RawProject = mr_json(client, &format!("/project/{id}"), &[]).await.ok()?;
    let slug = project.slug.trim().to_ascii_lowercase();
    if slug.is_empty() {
        return None;
    }
    let params = [
        ("gameId", "432".to_string()),
        ("slug", slug.clone()),
        ("pageSize", "20".to_string()),
    ];
    let page: CfPage = cf_json(client, "/mods/search", &params).await.ok()?;
    let found = page.data.into_iter().find(|project| {
        project.slug.trim().eq_ignore_ascii_case(&slug)
            && matches!(project.class_id, Some(6) | Some(12) | Some(6552))
    })?;
    Some(found.id)
}

/// 前置模组的名字和图标要另外问：Modrinth 一次能带 8 个，多了就分几回。
async fn mr_briefs(client: &reqwest::Client, ids: &[String]) -> HashMap<String, RawBrief> {
    let mut out = HashMap::new();
    if ids.is_empty() {
        return out;
    }
    let mut tasks: tokio::task::JoinSet<Vec<RawBrief>> = tokio::task::JoinSet::new();
    for chunk in ids.chunks(8) {
        let Ok(list) = serde_json::to_string(chunk) else {
            continue;
        };
        let client = client.clone();
        tasks.spawn(async move {
            mr_json::<Vec<RawBrief>>(&client, "/projects", &[("ids", list)])
                .await
                .unwrap_or_default()
        });
    }
    // 前置的名字只是锦上添花：整页版本可能有几百个前置，等太久就先出清单，名字空着也不挡下载
    let deadline = tokio::time::Instant::now() + Duration::from_secs(4);
    while !tasks.is_empty() {
        match tokio::time::timeout_at(deadline, tasks.join_next()).await {
            Ok(Some(Ok(list))) => {
                for brief in list {
                    out.insert(brief.id.clone(), brief);
                }
            }
            Ok(Some(Err(_))) => {}
            Ok(None) => break,
            Err(_) => {
                tasks.abort_all();
                break;
            }
        }
    }
    out
}

/// CurseForge 的前置资料：优先批量问，镜像不支持 POST 就退成逐个小并发。
async fn cf_briefs(client: &reqwest::Client, ids: &[u64]) -> HashMap<u64, (String, String)> {
    let mut out = HashMap::new();
    for chunk in ids.chunks(50) {
        let body = serde_json::json!({ "modIds": chunk });
        if let Ok(batch) = cf_post_json::<CfModsBatch>(client, "/mods", &body).await {
            for project in batch.data {
                let icon = project
                    .logo
                    .as_ref()
                    .and_then(|logo| tidy(logo.thumbnail_url.clone().or_else(|| logo.url.clone())))
                    .unwrap_or_default();
                out.insert(project.id, (project.name, icon));
            }
            continue;
        }

        let mut tasks = tokio::task::JoinSet::new();
        for &id in chunk {
            let client = client.clone();
            tasks.spawn(async move {
                let detail = cf_json::<CfDetail>(&client, &format!("/mods/{id}"), &[])
                    .await
                    .ok();
                (id, detail.and_then(|detail| detail.data))
            });
        }
        while let Some(joined) = tasks.join_next().await {
            if let Ok((id, Some(project))) = joined {
                let icon = project
                    .logo
                    .as_ref()
                    .and_then(|logo| tidy(logo.thumbnail_url.clone().or_else(|| logo.url.clone())))
                    .unwrap_or_default();
                out.insert(id, (project.name, icon));
            }
        }
    }
    out
}

async fn mr_versions(
    client: &reqwest::Client,
    id: &str,
    game_version: Option<String>,
    loader: Option<String>,
) -> Result<Vec<ResVersion>, String> {
    let mut params: Vec<(&str, String)> = Vec::new();
    if let Some(version) = game_version {
        let list = serde_json::to_string(&[version])
            .map_err(|_| "这次的筛选条件没发出去，改一下再试。".to_string())?;
        params.push(("game_versions", list));
    }
    if let Some(loader) = loader {
        let list = serde_json::to_string(&[loader])
            .map_err(|_| "这次的筛选条件没发出去，改一下再试。".to_string())?;
        params.push(("loaders", list));
    }

    let raw: Vec<RawVersion> =
        mr_json_race(client, &format!("/project/{id}/version"), &params).await?;
    net_log(format!("{id} 有 {} 份版本记录", raw.len()));

    // 前置模组只回编号，先把整页版本里出现过的编号收齐，再一次性问名字
    let mut dep_ids: Vec<String> = Vec::new();
    for version in &raw {
        for dep in &version.dependencies {
            let Some(dep_id) = dep.project_id.as_deref().map(str::trim) else {
                continue;
            };
            if dep_id.is_empty() || dep_id == id {
                continue;
            }
            if !dep_ids.iter().any(|known| known == dep_id) {
                dep_ids.push(dep_id.to_string());
            }
        }
    }
    let briefs = mr_briefs(client, &dep_ids).await;
    net_log(format!("{id} 前置 {} 个", dep_ids.len()));

    let mut list: Vec<ResVersion> = raw
        .into_iter()
        .map(|version| {
            let file = version
                .files
                .iter()
                .find(|file| file.primary)
                .or_else(|| version.files.first())
                .filter(|file| !file.url.trim().is_empty())
                .map(|file| {
                    let sha512 = file.hashes.get("sha512").cloned();
                    // 下载那一步只拿得到地址，校验值在这里顺手记下来
                    remember_hash(&file.url, sha512.as_deref());
                    ResFile {
                        url: file.url.clone(),
                        filename: file.filename.clone(),
                        size: file.size,
                        sha512,
                    }
                });
            let deps = version
                .dependencies
                .iter()
                .filter_map(|dep| {
                    let kind = dep_kind_mr(&dep.dependency_type)?;
                    let dep_id = dep.project_id.as_deref()?.trim();
                    if dep_id.is_empty() || dep_id == id {
                        return None;
                    }
                    let brief = briefs.get(dep_id);
                    Some(Dep {
                        id: format!("mr:{dep_id}"),
                        title: brief.map(|brief| brief.title.clone()).unwrap_or_default(),
                        icon_url: brief
                            .and_then(|brief| brief.icon_url.clone())
                            .unwrap_or_default(),
                        kind: kind.to_string(),
                    })
                })
                .collect();
            ResVersion {
                id: version.id,
                name: version.name,
                version_number: version.version_number,
                game_versions: version.game_versions,
                loaders: version.loaders,
                date_published: version.date_published,
                downloads: version.downloads,
                file,
                source: "modrinth".to_string(),
                deps,
            }
        })
        .collect();

    // 新的排前面；时间都是同一时区的标准写法，按字符串倒序就够
    list.sort_by(|a, b| b.date_published.cmp(&a.date_published));
    Ok(list)
}

async fn cf_versions(
    client: &reqwest::Client,
    id: &str,
    game_version: Option<String>,
    loader: Option<String>,
) -> Result<Vec<ResVersion>, String> {
    let number = cf_mod_id(id)?;
    let mut params: Vec<(&str, String)> = vec![("pageSize", "50".to_string())];
    if let Some(version) = &game_version {
        params.push(("gameVersion", version.clone()));
    }
    if let Some(value) = loader.as_deref().and_then(cf_loader) {
        params.push(("modLoaderType", value.to_string()));
    }

    let files: CfFiles = cf_json(client, &format!("/mods/{number}/files"), &params).await?;

    // 前置只给 modId；同样先收齐再批量问，别一个文件问一次
    let mut dep_ids: Vec<u64> = Vec::new();
    for file in &files.data {
        for dep in &file.dependencies {
            if dep.mod_id == 0 || dep.mod_id == number {
                continue;
            }
            if !dep_ids.contains(&dep.mod_id) {
                dep_ids.push(dep.mod_id);
            }
        }
    }
    let briefs = cf_briefs(client, &dep_ids).await;

    let mut list = Vec::new();
    for file in files.data {
        let raw_versions = file.game_versions;
        // 镜像不一定老实按参数过滤，拿回来后再核对一遍
        if let Some(wanted) = &game_version {
            if !raw_versions
                .iter()
                .any(|version| version.eq_ignore_ascii_case(wanted))
            {
                continue;
            }
        }

        let mut loaders = Vec::new();
        for item in &file.mod_loaders {
            if let Some(name) = loader_from_id(&item.id) {
                push_unique(&mut loaders, name.to_string());
            }
        }
        // 文件接口的 modLoaders 经常是空的，加载器名字混在 gameVersions 里
        for version in &raw_versions {
            if let Some(name) = loader_from_id(version) {
                push_unique(&mut loaders, name.to_string());
            }
        }
        if let Some(wanted) = &loader {
            if !loaders.iter().any(|item| item.eq_ignore_ascii_case(wanted)) {
                continue;
            }
        }

        // 界面只该看到 1.20.1 这种版本号，"Fabric"、"Client" 是接口的杂质
        let mut game_versions: Vec<String> = raw_versions
            .iter()
            .filter(|version| is_game_version(version))
            .cloned()
            .collect();
        if game_versions.is_empty() {
            game_versions = raw_versions;
        }

        let filename = if file.file_name.trim().is_empty() {
            file.display_name.clone()
        } else {
            file.file_name
        };
        let download = tidy(file.download_url).map(|url| ResFile {
            url,
            filename,
            size: file.file_length,
            // CurseForge 的文件清单只给 md5 / sha1，不给 sha512；这一侧就只能靠大小兜底
            sha512: None,
        });

        let deps = file
            .dependencies
            .iter()
            .filter_map(|dep| {
                let kind = dep_kind_cf(dep.relation_type)?;
                if dep.mod_id == 0 || dep.mod_id == number {
                    return None;
                }
                let brief = briefs.get(&dep.mod_id);
                Some(Dep {
                    id: format!("cf:{}", dep.mod_id),
                    title: brief.map(|(title, _)| title.clone()).unwrap_or_default(),
                    icon_url: brief.map(|(_, icon)| icon.clone()).unwrap_or_default(),
                    kind: kind.to_string(),
                })
            })
            .collect();

        list.push(ResVersion {
            id: file.id.to_string(),
            name: file.display_name.clone(),
            version_number: file.display_name,
            game_versions,
            loaders,
            date_published: file.file_date,
            downloads: file.download_count,
            file: download,
            source: "curseforge".to_string(),
            deps,
        });
    }

    list.sort_by(|left, right| right.date_published.cmp(&left.date_published));
    Ok(list)
}

/* ---------------- 下载 ---------------- */

/// 校验不过时的说法：用户不需要知道是哪个算法，只需要知道「再试一次」有用。
const BAD_FILE: &str = "这个文件下下来是坏的（校验没过），再试一次。";

/// 记下某个文件地址的 sha512，供真正下载时核对。地址是唯一的，重复读到直接覆盖。
fn remember_hash(url: &str, sha512: Option<&str>) {
    let Some(hash) = sha512.map(str::trim).filter(|h| h.len() == 128) else {
        return;
    };
    let key = url.trim().to_string();
    if key.is_empty() {
        return;
    }
    let Ok(mut map) = FILE_HASHES
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
    else {
        return;
    };
    if map.len() >= FILE_HASHES_CAP && !map.contains_key(&key) {
        map.clear();
    }
    map.insert(key, hash.to_ascii_lowercase());
}

fn known_hash(url: &str) -> Option<String> {
    FILE_HASHES
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .ok()?
        .get(url.trim())
        .cloned()
}

/// 镜像站是按 cdn.modrinth.com 之后那段路径镜像文件的，拼得出来就多一条线路。
/// 拼不出来只走原址——猜一个不存在的地址只会浪费一次失败等待。
fn mirror_url(url: &str) -> Option<String> {
    const HEAD: &str = "https://cdn.modrinth.com/";
    let url = url.trim();
    if !url.to_ascii_lowercase().starts_with(HEAD) {
        return None;
    }
    let rest = &url[HEAD.len()..];
    if rest.is_empty() {
        return None;
    }
    Some(format!("https://mod.mcimirror.top/{rest}"))
}

fn sha512_matches(path: &Path, want: &str) -> bool {
    let want = want.trim().to_ascii_lowercase();
    if want.is_empty() {
        return true;
    }
    nl_net::sha512_of(path)
        .map(|got| got == want)
        .unwrap_or(false)
}

/// 文件名必须只是“一个名字”：不能借分隔符或 `..` 指到目录外面去。
fn clean_name(raw: &str) -> Result<String, String> {
    let name = raw.trim();
    let bad = name.is_empty()
        || name == "."
        || name.contains("..")
        || name.contains('/')
        || name.contains('\\')
        || name.ends_with('.')
        || name.ends_with(' ')
        || name.chars().any(|c| (c as u32) < 0x20);
    if bad {
        return Err("这个文件名不对劲，换一个名字再试一次。".to_string());
    }
    Ok(name.to_string())
}

/// 同名文件不覆盖：名字后面加 (2)、(3) 一路往后找一个空位。
fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let path = Path::new(name);
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| name.to_string());
    let extension = path
        .extension()
        .map(|e| e.to_string_lossy().to_string())
        .filter(|e| !e.is_empty());
    for index in 2..1000 {
        let candidate = match &extension {
            Some(extension) => format!("{stem} ({index}).{extension}"),
            None => format!("{stem} ({index})"),
        };
        let path = dir.join(candidate);
        if !path.exists() {
            return path;
        }
    }
    // 实在挤不出空位就带上时间戳，总比覆盖别人的文件强
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    dir.join(format!("{stem}-{stamp}"))
}

/// 先问一下文件多大，进度条才有百分比；问不到就接着下，工序不能卡在这。
async fn remote_size(client: &reqwest::Client, url: &str) -> Option<u64> {
    let res = client
        .head(url)
        .timeout(Duration::from_secs(8))
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    res.content_length()
}

#[tauri::command]
pub async fn lumen_res_download(
    _app: AppHandle,
    state: State<'_, Arc<Hub>>,
    url: String,
    dir: String,
    filename: String,
    label: String,
    size: Option<u64>,
) -> Result<(), String> {
    let target_dir = PathBuf::from(dir.trim());
    if target_dir.as_os_str().is_empty() {
        return Err("还没选好放到哪个文件夹，挑一个位置再试一次。".to_string());
    }
    if !target_dir.is_dir() {
        return Err("这个下载位置打不开了，换一个文件夹再试一次。".to_string());
    }
    let name = clean_name(&filename)?;
    if !url.trim().to_ascii_lowercase().starts_with("http") {
        return Err("这个下载地址用不了，过一会儿再试一次。".to_string());
    }

    let dest = unique_path(&target_dir, &name);
    let shown = tidy(Some(label)).unwrap_or_else(|| name.clone());
    let progress = Arc::clone(&state.inner().progress);
    let task_id = format!("res-download-{}", SEQ.fetch_add(1, Ordering::Relaxed));
    progress.begin(&task_id, &format!("下载 {shown}"));

    let url = url.trim().to_string();
    let hint = size.filter(|s| *s > 0);
    // 原址和镜像站都排上，谁先回谁下；镜像地址拼不出来就只有原址一条
    let mut urls = vec![url.clone()];
    if let Some(mirror) = mirror_url(&url) {
        urls.push(mirror);
    }
    // 版本列表那一步看到的 sha512；没有（CurseForge 的文件不带）就只核对大小
    let sha512 = known_hash(&url);
    tauri::async_runtime::spawn(async move {
        let client = client();
        progress.phase(&task_id, "下载中");
        // 资源站给了文件大小就直接用，省一次 HEAD；没给再去问服务器
        let mut known = hint.unwrap_or(0);
        if known == 0 {
            if let Some(size) = remote_size(&client, &url).await {
                known = size;
            }
        }
        if known > 0 {
            progress.total(&task_id, known);
        }
        let mut on_bytes = {
            let progress = Arc::clone(&progress);
            let task_id = task_id.clone();
            move |bytes: u64| progress.bump(&task_id, bytes)
        };
        // 已经知道大小就别再问一次服务器：少一个往返，也少一次被慢线路拖住的可能
        let known_size = (known > 0).then_some(known);
        match nl_net::download_many(&client, &urls, &dest, known_size, &mut on_bytes).await {
            Ok(_) => {
                // 并存几条路由换来的是快；下来的到底是不是那份文件，得校验值说了算
                if let Some(want) = sha512.as_deref() {
                    if !sha512_matches(&dest, want) {
                        let _ = std::fs::remove_file(&dest);
                        progress.fail(&task_id);
                        progress.detail(&task_id, BAD_FILE);
                        return;
                    }
                }
                progress.finish(&task_id);
            }
            Err(message) => {
                // 失败原因得让用户看见，先把话写进这一条任务的说明里再收尾
                progress.fail(&task_id);
                progress.detail(&task_id, &message);
            }
        }
    });

    Ok(())
}

/* ---------------- 检查目录 ---------------- */

/// 统一成小写、只用反斜杠、去掉结尾多余的斜杠，再按路径段比较；
/// 否则大小写和分隔符的差别会把「就在游戏目录里」判成「不在」。
fn norm(path: &str) -> PathBuf {
    let mut text = path.trim().replace('/', "\\").to_ascii_lowercase();
    while text.len() > 3 && text.ends_with('\\') {
        text.pop();
    }
    PathBuf::from(text)
}

pub fn check_dir_with(game_dir: &str, dir: &str, kind: &str) -> Result<DirHint, String> {
    let expected = folder_of(kind)?;
    let game = game_dir.trim();
    if game.is_empty() {
        return Err("还没有设置游戏目录，先在设置里挑一个位置。".to_string());
    }

    let game_path = norm(game);
    let dir_path = norm(dir);
    let expected_path = game_path.join(expected);

    Ok(DirHint {
        dir: dir.to_string(),
        // 判断的是「在里面」，不是「相等」：往 mods 的子目录里放也算对
        inside_game: dir_path.starts_with(&game_path),
        correct_folder: dir_path.starts_with(&expected_path),
        game_dir: game.to_string(),
        expected_folder: Path::new(game)
            .join(expected)
            .to_string_lossy()
            .to_string(),
        exists: Path::new(dir.trim()).is_dir(),
    })
}

#[tauri::command]
pub fn lumen_check_dir(
    state: State<'_, Arc<Hub>>,
    dir: String,
    kind: String,
) -> Result<DirHint, String> {
    let game = state.game_dir().to_string_lossy().to_string();
    check_dir_with(&game, &dir, &kind)
}

/* ---------------- 命令层 ---------------- */

#[tauri::command]
pub async fn lumen_res_search(
    kind: String,
    query: String,
    game_version: Option<String>,
    loader: Option<String>,
    category: Option<String>,
    offset: Option<u32>,
) -> Result<SearchPage, String> {
    search(&kind, &query, game_version, loader, category, offset).await
}

/// 只查 Modrinth：界面先用它把列表铺出来，慢的那一路随后再合。
#[tauri::command]
pub async fn lumen_res_search_mr(
    kind: String,
    query: String,
    game_version: Option<String>,
    loader: Option<String>,
    category: Option<String>,
    offset: Option<u32>,
) -> Result<SearchPage, String> {
    search_mr(&kind, &query, game_version, loader, category, offset).await
}

#[tauri::command]
pub async fn lumen_res_project(id: String) -> Result<ProjectDetail, String> {
    project(&id).await
}

/// 某一条路的当前入口，给设置页显示「现在走的是哪个镜像」。
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MirrorPick {
    route: String,
    url: String,
    rtt_ms: u64,
}

/// 启动时先敲一下两路镜像：把最快入口测出来，顺便把连接热好，
/// 这样用户点进「下载」时不用再等一轮测速（首次请求实测要 3 秒左右）。
#[tauri::command]
pub async fn lumen_res_ping() -> Vec<MirrorPick> {
    let (mr, cf) = tokio::join!(
        mirrors::base(Route::Modrinth),
        mirrors::base(Route::CurseForge)
    );
    vec![
        MirrorPick {
            route: "modrinth".into(),
            url: mr.url,
            rtt_ms: mr.rtt_ms,
        },
        MirrorPick {
            route: "curseforge".into(),
            url: cf.url,
            rtt_ms: cf.rtt_ms,
        },
    ]
}

#[tauri::command]
pub async fn lumen_res_versions(
    id: String,
    game_version: Option<String>,
    loader: Option<String>,
) -> Result<Vec<ResVersion>, String> {
    versions(&id, game_version, loader).await
}

/* ---------------- 简介翻译 ---------------- */

/// 翻译缓存放在应用自己的数据目录里，跟账号、设置这些放一起。
fn translate_path() -> Option<PathBuf> {
    let base = std::env::var_os("APPDATA")?;
    Some(
        PathBuf::from(base)
            .join("com.novalink.lumennext")
            .join("translate.json"),
    )
}

/// 第一次用到时从盘上读一次；之后都走内存，免得每句简介都碰磁盘。
fn translate_store() -> &'static Mutex<HashMap<String, String>> {
    TRANSLATE.get_or_init(|| {
        let mut map = HashMap::new();
        if let Some(path) = translate_path() {
            if let Ok(text) = std::fs::read_to_string(&path) {
                if let Ok(loaded) = parse::<HashMap<String, String>>(&text) {
                    map = loaded;
                }
            }
        }
        Mutex::new(map)
    })
}

/// 临时文件写完再改名，中途断电也不会留下半截缓存。
fn save_translate(map: &HashMap<String, String>) {
    let Some(path) = translate_path() else {
        return;
    };
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let Ok(text) = serde_json::to_string(map) else {
        return;
    };
    let tmp = path.with_extension("json.tmp");
    if std::fs::write(&tmp, text).is_ok() {
        let _ = std::fs::rename(&tmp, &path);
    }
}

/// 空串、纯数字、已经是中文的都不值得再问一次翻译。
fn needs_translation(text: &str) -> bool {
    let text = text.trim();
    if text.is_empty() {
        return false;
    }
    if text
        .chars()
        .any(|c| ('\u{3400}'..='\u{9fff}').contains(&c))
    {
        return false;
    }
    text.chars().any(|c| c.is_ascii_alphabetic())
}

/// 地址里的中文和符号得先转义，不然请求会断在半路。
fn urlencode(text: &str) -> String {
    let mut out = String::new();
    for byte in text.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            b' ' => out.push_str("%20"),
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// 翻译站偶尔会带回 HTML 实体，解码成用户看得懂的字。
fn decode_entities(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(start) = rest.find('&') {
        out.push_str(&rest[..start]);
        let tail = &rest[start..];
        let end = tail.find(';').filter(|end| *end <= 12);
        let Some(end) = end else {
            out.push('&');
            rest = &tail[1..];
            continue;
        };
        let entity = &tail[1..end];
        let decoded = match entity {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            _ => {
                let code = if let Some(hex) = entity
                    .strip_prefix("#x")
                    .or_else(|| entity.strip_prefix("#X"))
                {
                    u32::from_str_radix(hex, 16).ok()
                } else if let Some(dec) = entity.strip_prefix('#') {
                    dec.parse::<u32>().ok()
                } else {
                    None
                };
                code.and_then(char::from_u32)
            }
        };
        match decoded {
            Some(ch) => {
                out.push(ch);
                rest = &tail[end + 1..];
            }
            None => {
                out.push('&');
                rest = &tail[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// 翻译站会给译文套 `<g id="...">` 之类的标记，去了再压掉多余空白。
/// 它还会在没译出来的词前面加 ★ 当作占位，那也不是正文。
fn clean_translation(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut inside = false;
    for ch in raw.chars() {
        match ch {
            '<' => inside = true,
            '>' => inside = false,
            _ if !inside => out.push(ch),
            _ => {}
        }
    }
    decode_entities(&out)
        .chars()
        .filter(|ch| !matches!(ch, '★' | '☆'))
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

async fn google_translate(client: &reqwest::Client, text: &str) -> Option<String> {
    let url = format!(
        "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q={}",
        urlencode(text)
    );
    let res = client
        .get(url)
        .timeout(Duration::from_secs(8))
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let body = res.text().await.ok()?;
    let value: serde_json::Value = serde_json::from_str(&body).ok()?;
    let mut out = String::new();
    for piece in value.get(0)?.as_array()? {
        if let Some(part) = piece.get(0).and_then(|part| part.as_str()) {
            out.push_str(part);
        }
    }
    let done = clean_translation(&out);
    if done.is_empty() {
        None
    } else {
        Some(done)
    }
}

async fn mymemory_translate(client: &reqwest::Client, text: &str) -> Option<String> {
    let url = format!(
        "https://api.mymemory.translated.net/get?q={}&langpair=en|zh-CN",
        urlencode(text)
    );
    let res = client
        .get(url)
        .timeout(Duration::from_secs(12))
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let body = res.text().await.ok()?;
    let value: serde_json::Value = serde_json::from_str(&body).ok()?;
    // 超出免费额度时它仍回 200，但正文是一句英文提示，不能当成译文
    let status = value
        .get("responseStatus")
        .and_then(|status| status.as_u64())
        .unwrap_or(200);
    if status != 200 {
        return None;
    }
    let raw = value.get("responseData")?.get("translatedText")?.as_str()?;
    let done = clean_translation(raw);
    if done.is_empty() {
        None
    } else {
        Some(done)
    }
}

/// 谷歌那条免费接口按 IP 限速，隔得太近就会回 429；
/// 所有请求在这里排队，宁可慢一点，也别整段拿不到译文。
static LAST_CALL: std::sync::Mutex<Option<Instant>> = std::sync::Mutex::new(None);

async fn throttle() {
    let wait = {
        let mut last = match LAST_CALL.lock() {
            Ok(last) => last,
            Err(_) => return,
        };
        let now = Instant::now();
        let wait = last
            .map(|at| Duration::from_millis(320).saturating_sub(now.saturating_duration_since(at)))
            .unwrap_or_default();
        *last = Some(now + wait);
        wait
    };
    if !wait.is_zero() {
        tokio::time::sleep(wait).await;
    }
}

async fn translate_one(client: &reqwest::Client, text: &str) -> Option<String> {
    // 两轮：第一轮多半撞上限流，歇一下再问常常就通了
    for attempt in 0..2 {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_millis(700)).await;
        }
        throttle().await;
        if let Some(done) = google_translate(client, text).await {
            return Some(done);
        }
        throttle().await;
        if let Some(done) = mymemory_translate(client, text).await {
            return Some(done);
        }
    }
    None
}

/// 一句一句翻太慢，一批同时问；超过 20 条就分批，整体 25 秒收尾。
pub async fn translate_texts(texts: Vec<String>) -> Result<Vec<String>, String> {
    let mut results = texts.clone();
    let store = translate_store();
    let mut missing: Vec<usize> = Vec::new();
    {
        let cache = store
            .lock()
            .map_err(|_| "翻译缓存暂时读不出来，稍后再试一次。".to_string())?;
        for (index, text) in texts.iter().enumerate() {
            if let Some(done) = cache.get(text) {
                results[index] = done.clone();
                continue;
            }
            if needs_translation(text) {
                missing.push(index);
            }
        }
    }
    if missing.is_empty() {
        return Ok(results);
    }

    let client = client();
    let deadline = Instant::now() + TRANSLATE_LIMIT;
    let mut learned: Vec<(String, String)> = Vec::new();
    for chunk in missing.chunks(TRANSLATE_BATCH) {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break;
        }
        let mut tasks = tokio::task::JoinSet::new();
        for &index in chunk {
            let client = client.clone();
            let text = texts[index].clone();
            tasks.spawn(async move { (index, translate_one(&client, &text).await) });
        }
        let finished = tokio::time::timeout(left, async {
            while let Some(joined) = tasks.join_next().await {
                if let Ok((index, Some(done))) = joined {
                    results[index] = done.clone();
                    learned.push((texts[index].clone(), done));
                }
            }
        })
        .await;
        if finished.is_err() {
            // 时间到了：还没回来的先留原文，下次再翻，别让整页跟着等
            tasks.abort_all();
            break;
        }
    }

    // 并发那一轮里被限流的几条，改成一条一条补一遍：慢一点，但基本都能翻出来
    let retry: Vec<usize> = missing
        .iter()
        .copied()
        .filter(|&index| results[index] == texts[index] && needs_translation(&texts[index]))
        .collect();
    for index in retry {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break;
        }
        let source = texts[index].clone();
        if let Ok(Some(done)) = tokio::time::timeout(left, translate_one(&client, &source)).await {
            results[index] = done.clone();
            learned.push((source, done));
        }
        tokio::time::sleep(Duration::from_millis(120)).await;
    }

    if !learned.is_empty() {
        if let Ok(mut cache) = store.lock() {
            for (source, done) in &learned {
                cache.insert(source.clone(), done.clone());
            }
            let snapshot = cache.clone();
            drop(cache);
            save_translate(&snapshot);
        }
    }
    Ok(results)
}

/// 界面上那些英文名字和简介需要中文时，走这里；单条失败只回原文，不让整页空掉。
#[tauri::command]
pub async fn lumen_translate(texts: Vec<String>) -> Result<Vec<String>, String> {
    translate_texts(texts).await
}

/// 资源筛选里的「游戏版本」下拉项。`type` 是官方清单里的分类（release / snapshot / old_alpha / old_beta）。
#[derive(Clone, Serialize, Deserialize)]
pub struct GameVersionOption {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
}

const MANIFEST_URL: &str = "https://launchermeta.mojang.com/mc/game/version_manifest_v2.json";
/// 版本清单一年也就更新几十次，缓存半天完全够用，还能让启动器打开就出下拉。
const GAME_VERSIONS_SECS: u64 = 6 * 60 * 60;

fn read_versions_cache(path: &Path) -> Option<Vec<GameVersionOption>> {
    let meta = std::fs::metadata(path).ok()?;
    let age = meta.modified().ok()?.elapsed().ok()?;
    if age.as_secs() > GAME_VERSIONS_SECS {
        return None;
    }
    let raw = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

/// 取全量游戏版本：先看缓存，没有再问官方清单。
/// 拿不到时回空列表——界面会退回只显示自己装过的那些，不至于把下拉弄成空白。
pub async fn game_versions(data_dir: &Path) -> Vec<GameVersionOption> {
    let cache = data_dir.join("game-versions.json");
    if let Some(list) = read_versions_cache(&cache) {
        return list;
    }
    let client = crate::install::http();
    let request = client.get(MANIFEST_URL).header("User-Agent", UA).send();
    let raw = match tokio::time::timeout(Duration::from_secs(20), request).await {
        Ok(Ok(res)) if res.status().is_success() => match res.text().await {
            Ok(text) => text,
            Err(_) => return Vec::new(),
        },
        _ => return Vec::new(),
    };
    let parsed: serde_json::Value = match serde_json::from_str(&raw) {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };
    let list: Vec<GameVersionOption> = parsed
        .get("versions")
        .and_then(|v| v.as_array())
        .map(|rows| {
            rows.iter()
                .filter_map(|row| {
                    Some(GameVersionOption {
                        id: row.get("id")?.as_str()?.to_string(),
                        kind: row.get("type")?.as_str()?.to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    if !list.is_empty() {
        if let Ok(text) = serde_json::to_string(&list) {
            let _ = std::fs::write(&cache, text);
        }
    }
    list
}
