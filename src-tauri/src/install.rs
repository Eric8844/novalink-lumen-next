//! 装一个版本：版本信息、核心文件、依赖库、资源文件，全程挂在同一条进度上。
//!
//! 进度按字节算，不按文件个数算——这样界面上的速度和剩余量才是真的。

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;

use crate::progress::Progress;

const FILE_WORKERS: usize = 96;
const UA: &str = "NovaLinkLumenNext/0.1";
/// 校验不过时的说法：用户不需要知道是哪个算法，只需要知道「再试一次」是有用的。
const BAD_FILE: &str = "这个文件下下来是坏的（校验没过），再试一次。";

pub fn http() -> reqwest::Client {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .user_agent(UA)
        // 几十个依赖库同时下：连接池要够大，否则排队等连接比下载还久
        .pool_max_idle_per_host(FILE_WORKERS)
        .tcp_nodelay(true)
        .build()
        .unwrap_or_default()
}

/// 失败时把「哪一步 + 为什么」写进任务，并把这一次新写的版本目录整个撤掉。
///
/// 撤掉的理由很实际：留着半个版本，列表里会显示一个能点、但一点就崩的条目。
fn settle(
    progress: &Arc<Progress>,
    task: &str,
    game: &Path,
    id: &str,
    fresh: bool,
    result: &Result<(), String>,
) {
    match result {
        Ok(()) => progress.finish(task),
        Err(e) => {
            if e.starts_with("已停下") {
                progress.fail_with(task, "已停下");
            } else {
                let phase = progress.phase_of(task);
                progress.fail_with(task, &format!("在「{phase}」这一步没成功：{e}"));
            }
            if fresh {
                let _ = std::fs::remove_dir_all(game.join("versions").join(id));
            }
        }
    }
}

pub async fn get_json(client: &reqwest::Client, url: &str) -> Result<Value, String> {
    let text = client
        .get(url)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| "连不上下载服务器，检查网络后再试一次。".to_string())?
        .error_for_status()
        .map_err(|_| "这个版本的资料现在拿不到，过一会儿再试一次。".to_string())?
        .text()
        .await
        .map_err(|_| "资料没读完整，再试一次。".to_string())?;
    serde_json::from_str(&text).map_err(|_| "资料格式看不懂，可能是服务器那边出了问题。".to_string())
}

fn rule_hits(rule: &Value) -> bool {
    // 启动器自己没有 quickPlay / has_custom_resolution 这类开关，
    // 带 features 的规则一律当不命中，否则会把三份互斥参数同时塞进命令行。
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

pub fn allows(lib: &Value) -> bool {
    match lib.get("rules").and_then(|r| r.as_array()) {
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

struct Item {
    url: String,
    dest: PathBuf,
    size: u64,
    /// 官方资料里给的 sha1；有就校验，没有（maven 坐标拼出来的那些）只按大小认。
    sha1: Option<String>,
}

fn sha1_matches(path: &Path, want: &str) -> bool {
    let want = want.trim().to_ascii_lowercase();
    if want.is_empty() {
        return true;
    }
    nl_net::sha1_of(path)
        .map(|got| got == want)
        .unwrap_or(false)
}

/// 目标位置上的这份文件算不算「已经好了」：大小对得上，有校验值就再核内容。
///
/// `Some(false)` 表示「位置上有个东西，但它是坏的/没下完的」——调用方要删掉重下，
/// 留着只会让游戏读到一个半截的包。`None` 表示那里本来就是空的。
fn existing_ok(item: &Item) -> Option<bool> {
    let len = std::fs::metadata(&item.dest).ok()?.len();
    if len == 0 {
        return Some(false);
    }
    // 大小未知（maven 坐标推出来的）就没有尺子，只能信它存在
    if item.size > 0 && len != item.size {
        return Some(false);
    }
    match item.sha1.as_deref() {
        Some(want) => Some(sha1_matches(&item.dest, want)),
        None => Some(true),
    }
}

/// 只有 maven 坐标的依赖（Fabric / Quilt 的 profile 就是这样）按坐标推出下载地址与落盘路径
fn maven_of(lib: &Value) -> Option<(String, PathBuf)> {
    let name = lib.get("name").and_then(|v| v.as_str())?;
    let mut parts = name.split(':');
    let group = parts.next()?;
    let artifact = parts.next()?;
    let version = parts.next()?;
    let base = lib
        .get("url")
        .and_then(|v| v.as_str())
        .unwrap_or("https://libraries.minecraft.net/");
    let path = format!(
        "{}/{}/{}/{}-{}.jar",
        group.replace('.', "/"),
        artifact,
        version,
        artifact,
        version
    );
    let url = format!("{}/{}", base.trim_end_matches('/'), path);
    Some((url, PathBuf::from(path)))
}

fn natives_dest(dir: &Path) -> PathBuf {
    dir.join("natives")
}

fn extract_natives(jar: &Path, dir: &Path) -> Result<(), String> {
    let file = std::fs::File::open(jar).map_err(|_| "打不开依赖包".to_string())?;
    let mut zip = zip::ZipArchive::new(file).map_err(|_| "依赖包解不开".to_string())?;
    std::fs::create_dir_all(dir).map_err(|_| "建不出目录".to_string())?;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|_| "依赖包解不开".to_string())?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().to_string();
        if name.starts_with("META-INF/") || !name.to_ascii_lowercase().ends_with(".dll") {
            continue;
        }
        let target = dir.join(Path::new(&name).file_name().unwrap_or_default());
        let mut out = std::fs::File::create(&target).map_err(|_| "写不出解包文件".to_string())?;
        std::io::copy(&mut entry, &mut out).map_err(|_| "解包失败".to_string())?;
    }
    Ok(())
}

/// 安装前给界面看的东西：需要哪个 Java、要下多少、有几个文件
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionDetail {
    pub id: String,
    pub kind: String,
    pub java_major: i64,
    pub total_bytes: u64,
    pub client_bytes: u64,
    pub asset_bytes: u64,
    pub library_count: u32,
}

pub async fn detail(client: &reqwest::Client, id: &str, url: &str) -> Result<VersionDetail, String> {
    let json = get_json(client, url).await?;
    let java_major = json
        .pointer("/javaVersion/majorVersion")
        .and_then(|v| v.as_i64())
        .unwrap_or(8);
    let client_bytes = json
        .pointer("/downloads/client/size")
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let mut lib_bytes = 0u64;
    let mut library_count = 0u32;
    if let Some(libs) = json.get("libraries").and_then(|v| v.as_array()) {
        for lib in libs {
            if !allows(lib) {
                continue;
            }
            if let Some(art) = lib.pointer("/downloads/artifact") {
                lib_bytes += art.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
                library_count += 1;
            }
        }
    }
    // 资源清单里只有个数和大小，得再取一次才能算准
    let asset_bytes = match json.pointer("/assetIndex/url").and_then(|v| v.as_str()) {
        Some(index_url) => match get_json(client, index_url).await {
            Ok(index) => index
                .get("objects")
                .and_then(|v| v.as_object())
                .map(|objects| {
                    objects
                        .values()
                        .filter_map(|meta| meta.get("size").and_then(|v| v.as_u64()))
                        .sum::<u64>()
                })
                .unwrap_or(0),
            Err(_) => 0,
        },
        None => 0,
    };
    Ok(VersionDetail {
        id: id.to_string(),
        kind: json
            .get("type")
            .and_then(|v| v.as_str())
            .unwrap_or("release")
            .to_string(),
        java_major,
        total_bytes: client_bytes + lib_bytes + asset_bytes,
        client_bytes,
        asset_bytes,
        library_count,
    })
}

fn guard(progress: &Arc<Progress>, task: &str) -> Result<(), String> {
    if progress.is_cancelled(task) {
        Err("已停下".to_string())
    } else {
        Ok(())
    }
}

/// 盯着「停下」那只手：按下就返回，让外面用 select! 立刻放弃这一份下载
async fn until_cancelled(progress: Arc<Progress>, task: String) {
    loop {
        if progress.is_cancelled(&task) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(120)).await;
    }
}

/// 下载一份文件，旁边一直盯着「停下」：用户在进度条上按下停止时，
/// 不必等这一份几百兆的文件下完，当前这个 future 直接丢掉。
async fn download_or_stop<F>(
    progress: &Arc<Progress>,
    task: &str,
    fut: F,
) -> Result<(), String>
where
    F: std::future::Future<Output = Result<u64, String>>,
{
    tokio::select! {
        r = fut => r.map(|_| ()),
        _ = until_cancelled(Arc::clone(progress), task.to_string()) => Err("已停下".to_string()),
    }
}

async fn pull(
    progress: Arc<Progress>,
    client: reqwest::Client,
    task: String,
    item: Item,
) -> Result<(), String> {
    match existing_ok(&item) {
        Some(true) => {
            // 已经在了：把这段字节记进进度，免得进度条卡在中间
            if item.size > 0 {
                progress.bump(&task, item.size);
            }
            return Ok(());
        }
        Some(false) => {
            // 上次下到一半、或者内容就是坏的：留着会被当成现成的，删掉重下
            let _ = std::fs::remove_file(&item.dest);
        }
        None => {}
    }
    // 没有预期大小的（maven 坐标推出的）不计进度数字，免得多出来的字节把百分比顶过头
    if item.size == 0 {
        match tokio::time::timeout(
            Duration::from_secs(90),
            download_or_stop(
                &progress,
                &task,
                nl_net::download_known(&client, &item.url, &item.dest, None, &mut |_: u64| {}),
            ),
        )
        .await
        {
            Ok(r) => {
                r?;
            }
            Err(_) => return Err("下载太慢了，先停下".to_string()),
        }
        return Ok(());
    }
    let p = Arc::clone(&progress);
    let t = task.clone();
    let size = item.size;
    let mut on_bytes = move |n: u64| p.bump(&t, n);
    match tokio::time::timeout(
        Duration::from_secs(120),
        download_or_stop(
            &progress,
            &task,
            nl_net::download_known(&client, &item.url, &item.dest, Some(size), &mut on_bytes),
        ),
    )
    .await
    {
        Ok(r) => {
            r?;
        }
        Err(_) => return Err("下载太慢了，先停下".to_string()),
    }
    // 下载器只保证字节数量和落盘，内容对不对得这里说了算
    if let Some(want) = item.sha1.as_deref() {
        if !sha1_matches(&item.dest, want) {
            let _ = std::fs::remove_file(&item.dest);
            return Err(BAD_FILE.to_string());
        }
    }
    Ok(())
}

pub async fn install(
    progress: Arc<Progress>,
    client: reqwest::Client,
    game: PathBuf,
    id: String,
    url: String,
) -> Result<(), String> {
    let task = format!("install:{id}");
    let fresh = !game.join("versions").join(&id).exists();
    progress.begin(&task, &format!("安装 {id}"));
    let result = async {
        progress.phase(&task, "获取版本信息");
        let json = get_json(&client, &url).await?;
        run_json(&progress, &client, &game, &id, &json, &task).await
    }
    .await;
    settle(&progress, &task, &game, &id, fresh, &result);
    result
}

/// 已经拿到版本资料时走这条（模组加载器装完后合并出来的那份就是）
pub async fn install_json(
    progress: Arc<Progress>,
    client: reqwest::Client,
    game: PathBuf,
    id: String,
    json: Value,
) -> Result<(), String> {
    let task = format!("install:{id}");
    let fresh = !game.join("versions").join(&id).exists();
    progress.begin(&task, &format!("安装 {id}"));
    let result = run_json(&progress, &client, &game, &id, &json, &task).await;
    settle(&progress, &task, &game, &id, fresh, &result);
    result
}

async fn run_json(
    progress: &Arc<Progress>,
    client: &reqwest::Client,
    game: &Path,
    id: &str,
    json: &Value,
    task: &str,
) -> Result<(), String> {
    guard(progress, task)?;

    let vdir = game.join("versions").join(id);
    tokio::fs::create_dir_all(&vdir)
        .await
        .map_err(|_| "建不出版本目录".to_string())?;
    tokio::fs::write(
        vdir.join(format!("{id}.json")),
        serde_json::to_string_pretty(&json).map_err(|_| "版本信息写不出来".to_string())?,
    )
    .await
    .map_err(|_| "版本信息写不出来".to_string())?;

    // 核心文件
    progress.phase(task, "核心文件");
    let client_dl = json
        .pointer("/downloads/client")
        .ok_or("这个版本没有核心文件")?;
    let client_url = client_dl
        .get("url")
        .and_then(|v| v.as_str())
        .ok_or("这个版本没有核心文件")?;
    let client_size = client_dl.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
    progress.total(task, client_size);
    {
        let dest = vdir.join(format!("{id}.jar"));
        let want = client_dl
            .get("sha1")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        // 大小对得上、校验值也对得上，这份核心文件才算真的在
        let done = client_size > 0
            && std::fs::metadata(&dest).map(|m| m.len() == client_size).unwrap_or(false)
            && want.as_deref().map(|w| sha1_matches(&dest, w)).unwrap_or(true);
        if done {
            progress.bump(task, client_size);
        } else {
            // 大小不对就是上次没下完留下来的，删掉重下，不要接着用
            let _ = std::fs::remove_file(&dest);
            let p = Arc::clone(progress);
            let t = task.to_string();
            let mut on_bytes = move |n: u64| p.bump(&t, n);
            download_or_stop(&progress, task, nl_net::download(client, client_url, &dest, &mut on_bytes)).await?;
            if let Some(want) = want.as_deref() {
                if !sha1_matches(&dest, want) {
                    let _ = std::fs::remove_file(&dest);
                    return Err(BAD_FILE.to_string());
                }
            }
        }
    }
    guard(progress, task)?;

    // 依赖库
    progress.phase(task, "依赖库");
    let mut items: Vec<Item> = Vec::new();
    let mut natives: Vec<Item> = Vec::new();
    if let Some(libs) = json.get("libraries").and_then(|v| v.as_array()) {
        for lib in libs {
            if !allows(lib) {
                continue;
            }
            if let Some(art) = lib.pointer("/downloads/artifact") {
                if let (Some(u), Some(path)) = (
                    art.get("url").and_then(|v| v.as_str()),
                    art.get("path").and_then(|v| v.as_str()),
                ) {
                    items.push(Item {
                        url: u.to_string(),
                        dest: game.join("libraries").join(path),
                        size: art.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
                        sha1: art.get("sha1").and_then(|v| v.as_str()).map(|s| s.to_string()),
                    });
                }
            } else if lib.get("downloads").is_none() {
                // Fabric / Quilt 的 profile 只给 maven 坐标，没有下载信息，按坐标拼出来。
                // 反过来说：`downloads` 存在但没有 artifact 的库（老版本的 lwjgl / twitch 就是这样，
                // 它只有 natives 分类包）不能拼地址——那个主 jar 根本没发布，拼出来就是 404。
                if let Some((u, path)) = maven_of(lib) {
                    items.push(Item {
                        url: u,
                        dest: game.join("libraries").join(path),
                        size: 0,
                        sha1: None,
                    });
                }
            }
            if let Some(cls) = lib.pointer("/downloads/classifiers").and_then(|v| v.as_object()) {
                // 同一份 natives 常见 32 / 64 两个包，优先 64 位那个
                let key = ["natives-windows-64", "natives-windows"]
                    .iter()
                    .find(|want| cls.contains_key(**want))
                    .map(|k| k.to_string())
                    .or_else(|| cls.keys().find(|k| k.contains("natives-windows")).cloned());
                if let Some(key) = key {
                    if let (Some(u), Some(path)) = (
                        cls[&key].get("url").and_then(|v| v.as_str()),
                        cls[&key].get("path").and_then(|v| v.as_str()),
                    ) {
                        natives.push(Item {
                            url: u.to_string(),
                            dest: game.join("libraries").join(path),
                            size: cls[&key].get("size").and_then(|v| v.as_u64()).unwrap_or(0),
                            sha1: cls[&key].get("sha1").and_then(|v| v.as_str()).map(|s| s.to_string()),
                        });
                    }
                }
            }
        }
    }

    // 依赖库偶尔重复列同一份 jar，去掉重复，免得多条任务抢一个文件
    let mut seen: std::collections::HashSet<PathBuf> = std::collections::HashSet::new();
    items.retain(|i| seen.insert(i.dest.clone()));
    natives.retain(|i| seen.insert(i.dest.clone()));

    let total: u64 = items.iter().chain(natives.iter()).map(|i| i.size).sum();
    progress.total(task, total);
    let sem = Arc::new(Semaphore::new(FILE_WORKERS));
    let mut set: JoinSet<Result<(), String>> = JoinSet::new();
    for item in items.into_iter().chain(natives.into_iter()) {
        let sem = Arc::clone(&sem);
        let p = Arc::clone(progress);
        let c = client.clone();
        let t = task.to_string();
        set.spawn(async move {
            let _permit = sem.acquire().await.map_err(|_| "任务被中断".to_string())?;
            if p.is_cancelled(&t) {
                return Err("已停下".to_string());
            }
            pull(p, c, t, item).await
        });
    }
    while let Some(joined) = set.join_next().await {
        match joined {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                set.abort_all();
                return Err(e);
            }
            Err(_) => {
                set.abort_all();
                return Err("下载任务中途退出了".to_string());
            }
        }
    }
    guard(progress, task)?;

    // 解出本地库
    let ndir = natives_dest(&vdir);
    let _ = std::fs::remove_dir_all(&ndir);
    let libs_dir = game.join("libraries");
    if let Some(libs) = json.get("libraries").and_then(|v| v.as_array()) {
        for lib in libs {
            if !allows(lib) {
                continue;
            }
            let Some(cls) = lib.pointer("/downloads/classifiers").and_then(|v| v.as_object()) else {
                continue;
            };
            let Some(key) = cls.keys().find(|k| k.contains("natives-windows")).cloned() else {
                continue;
            };
            if let Some(path) = cls[&key].get("path").and_then(|v| v.as_str()) {
                let jar = libs_dir.join(path);
                if jar.is_file() {
                    extract_natives(&jar, &ndir)?;
                }
            }
        }
    }

    // 资源文件
    progress.phase(task, "资源文件");
    let index_url = json
        .pointer("/assetIndex/url")
        .and_then(|v| v.as_str())
        .ok_or("这个版本没有资源清单")?;
    let index_id = json
        .pointer("/assetIndex/id")
        .and_then(|v| v.as_str())
        .unwrap_or("legacy");
    let index = get_json(client, index_url).await?;
    let indexes_dir = game.join("assets").join("indexes");
    tokio::fs::create_dir_all(&indexes_dir)
        .await
        .map_err(|_| "建不出资源目录".to_string())?;
    tokio::fs::write(
        indexes_dir.join(format!("{index_id}.json")),
        serde_json::to_string(&index).map_err(|_| "资源清单写不出来".to_string())?,
    )
    .await
    .map_err(|_| "资源清单写不出来".to_string())?;

    let objects_root = game.join("assets").join("objects");
    let mut pending: Vec<Item> = Vec::new();
    // 同一份字节常挂在多个资源名下（音效、字体都这样），按目标去重，别让两条下载抢一个文件
    let mut wanted: std::collections::HashSet<PathBuf> = std::collections::HashSet::new();
    if let Some(objects) = index.get("objects").and_then(|v| v.as_object()) {
        for (_name, meta) in objects {
            let Some(hash) = meta.get("hash").and_then(|v| v.as_str()) else {
                continue;
            };
            if hash.len() < 2 {
                continue;
            }
            let dest = objects_root.join(&hash[0..2]).join(hash);
            if !wanted.insert(dest.clone()) {
                continue;
            }
            let item = Item {
                url: format!("https://resources.download.minecraft.net/{}/{}", &hash[0..2], hash),
                dest,
                size: meta.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
                // 资源文件名本身就是它的 sha1，顺手就能核
                sha1: Some(hash.to_string()),
            };
            // 已有但大小或内容对不上的也算半成品：不补的话，缺的那几 KB 会让游戏读坏
            if existing_ok(&item) != Some(true) {
                pending.push(item);
            }
        }
    }

    let total: u64 = pending.iter().map(|i| i.size).sum();
    progress.total(task, total);
    let mut set: JoinSet<Result<(), String>> = JoinSet::new();
    for item in pending {
        let sem = Arc::clone(&sem);
        let p = Arc::clone(progress);
        let c = client.clone();
        let t = task.to_string();
        set.spawn(async move {
            let _permit = sem.acquire().await.map_err(|_| "任务被中断".to_string())?;
            if p.is_cancelled(&t) {
                return Err("已停下".to_string());
            }
            pull(p, c, t, item).await
        });
    }
    while let Some(joined) = set.join_next().await {
        match joined {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                set.abort_all();
                return Err(e);
            }
            Err(_) => {
                set.abort_all();
                return Err("资源下载中途退出了".to_string());
            }
        }
    }

    // 1.6 及更早的版本不按哈希找资源，而是要在 assets/virtual/<id>/ 或 resources/ 下
    // 按原来的文件名摆一份——少这一步，老版本进去就是没声音、没材质。
    let virtual_layout = index.get("virtual").and_then(|v| v.as_bool()).unwrap_or(false);
    let to_resources = index.get("map_to_resources").and_then(|v| v.as_bool()).unwrap_or(false);
    if virtual_layout || to_resources {
        let base = if to_resources {
            game.join("resources")
        } else {
            game.join("assets").join("virtual").join(index_id)
        };
        tokio::fs::create_dir_all(&base)
            .await
            .map_err(|_| "建不出资源目录".to_string())?;
        if let Some(objects) = index.get("objects").and_then(|v| v.as_object()) {
            for (name, meta) in objects {
                let Some(hash) = meta.get("hash").and_then(|v| v.as_str()) else {
                    continue;
                };
                if hash.len() < 2 || name.contains("..") {
                    continue;
                }
                let from = objects_root.join(&hash[0..2]).join(hash);
                let to = base.join(name);
                if to.is_file() {
                    continue;
                }
                if let Some(parent) = to.parent() {
                    let _ = tokio::fs::create_dir_all(parent).await;
                }
                // 同一份字节复制过去就行；硬链接失败（跨盘）时退回复制
                if std::fs::hard_link(&from, &to).is_err() {
                    let _ = std::fs::copy(&from, &to);
                }
            }
        }
    }

    Ok(())
}

/// 只补缺失的核心文件（版本信息损坏时用）
pub async fn repair(
    progress: Arc<Progress>,
    client: reqwest::Client,
    game: PathBuf,
    id: String,
) -> Result<(), String> {
    let vdir = game.join("versions").join(&id);
    let json_path = vdir.join(format!("{id}.json"));
    let text = std::fs::read_to_string(&json_path).map_err(|_| "版本信息不见了，请重新安装".to_string())?;
    let json: Value = serde_json::from_str(&text).map_err(|_| "版本信息损坏，请重新安装".to_string())?;
    let url = json
        .pointer("/downloads/client/url")
        .and_then(|v| v.as_str())
        .ok_or("核心文件地址缺失")?
        .to_string();
    let size = json
        .pointer("/downloads/client/size")
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let task = format!("repair:{id}");
    progress.begin(&task, &format!("补全 {id}"));
    progress.phase(&task, "核心文件");
    progress.total(&task, size);
    let dest = vdir.join(format!("{id}.jar"));
    let want = json
        .pointer("/downloads/client/sha1")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let p = Arc::clone(&progress);
    let t = task.clone();
    let mut on_bytes = move |n: u64| p.bump(&t, n);
    let result = download_or_stop(&progress, &task, nl_net::download(&client, &url, &dest, &mut on_bytes)).await;
    if result.is_err() {
        progress.fail(&task);
        return result.map(|_| ());
    }
    if let Some(want) = want.as_deref() {
        if !sha1_matches(&dest, want) {
            let _ = std::fs::remove_file(&dest);
            progress.fail(&task);
            return Err(BAD_FILE.to_string());
        }
    }

    // 依赖库也补齐：改名或换了加载器的版本常缺几个包，这里顺手补上
    progress.phase(&task, "依赖库");
    let mut items: Vec<Item> = Vec::new();
    if let Some(libs) = json.get("libraries").and_then(|v| v.as_array()) {
        for lib in libs {
            if !allows(lib) {
                continue;
            }
            let item = if let Some(art) = lib.pointer("/downloads/artifact") {
                match (
                    art.get("url").and_then(|v| v.as_str()),
                    art.get("path").and_then(|v| v.as_str()),
                ) {
                    (Some(u), Some(p)) => Some(Item {
                        url: u.to_string(),
                        dest: game.join("libraries").join(p),
                        size: art.get("size").and_then(|v| v.as_u64()).unwrap_or(0),
                        sha1: art.get("sha1").and_then(|v| v.as_str()).map(|s| s.to_string()),
                    }),
                    _ => None,
                }
            } else {
                maven_of(lib).map(|(u, p)| Item {
                    url: u,
                    dest: game.join("libraries").join(p),
                    size: 0,
                    sha1: None,
                })
            };
            if let Some(item) = item {
                if !item.dest.is_file() {
                    items.push(item);
                }
            }
        }
    }
    if !items.is_empty() {
        progress.total(&task, items.iter().map(|i| i.size).sum());
        let mut set: JoinSet<Result<(), String>> = JoinSet::new();
        for item in items {
            set.spawn(pull(Arc::clone(&progress), client.clone(), task.clone(), item));
        }
        while let Some(joined) = set.join_next().await {
            if let Ok(Err(e)) = joined {
                progress.fail(&task);
                return Err(e);
            }
        }
    }
    progress.finish(&task);
    Ok(())
}