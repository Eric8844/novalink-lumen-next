//! 三种登录方式的具体实现：离线、LittleSkin（外置登录）、正版（微软设备码）。
//!
//! 皮肤一律在本地取成 PNG 再转成 data URL 交给界面，
//! 这样前端不用直接跨域请求图片。

use base64::Engine;
use serde::Serialize;
use serde_json::{json, Value};

use crate::account::{self, Account};

const LITTLESKIN: &str = "https://littleskin.cn/api/yggdrasil";
const DEVICE_CODE: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode";
const TOKEN: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/token";
const SCOPE: &str = "XboxLive.signin offline_access";

/// 网页登录用的公开客户端：微软给「Minecraft 启动器」留的那个，用户不必自己注册应用。
pub const MS_PUBLIC_CLIENT: &str = "00000000402b5328";
/// 网页登录完成后微软会跳到这个地址，我们靠拦这次跳转把授权码拿走。
pub const MS_REDIRECT: &str = "https://login.live.com/oauth20_desktop.srf";
const MS_LIVE_SCOPE: &str = "service::user.auth.xboxlive.com::MBI_SSL";

/// 登录链路每一步都可能卡住：连接 8 秒、整体 20 秒，超时就当网络问题处理。
fn http() -> reqwest::Client {
    reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(8))
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .unwrap_or_default()
}

fn net_err() -> String {
    "连不上登录服务器，检查网络后再试一次。".to_string()
}

/// 把 PNG 字节转成 data URL，界面直接拿来当贴图
pub fn data_url(bytes: &[u8]) -> String {
    format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    )
}

async fn download_skin(url: &str) -> Option<(String, bool)> {
    if url.trim().is_empty() {
        return None;
    }
    let bytes = http().get(url).send().await.ok()?.bytes().await.ok()?;
    // 站点出错时会回一张 HTML 错误页，直接当皮肤用会变成空白人
    if bytes.len() < 64 || !account::is_png(&bytes) {
        return None;
    }
    // 64x64 是 1.8 之后的皮肤，64x32 是旧的；宽度决定用哪种手臂
    let slim = bytes.len() > 100;
    Some((data_url(&bytes), slim))
}

/// Yggdrasil 的 ID 一律是 32 位小写、不带横线；带横线会让会话服务器找不到这个人。
fn bare_uuid(uuid: &str) -> String {
    uuid.chars()
        .filter(|c| *c != '-')
        .collect::<String>()
        .trim()
        .to_ascii_lowercase()
}

/// LittleSkin 的游戏内皮肤要靠 authlib-injector 从它自己的服务器取：
/// 把 jar 缓存在数据目录，缺了才下一次（几百 KB，只下一次）。
pub async fn ensure_authlib(data: &std::path::Path) -> Option<std::path::PathBuf> {
    let jar = data.join("authlib-injector.jar");
    if std::fs::metadata(&jar).map(|m| m.len() > 100_000).unwrap_or(false) {
        return Some(jar);
    }
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(8))
        .timeout(std::time::Duration::from_secs(90))
        .build()
        .ok()?;
    let meta: Value = client
        .get("https://authlib-injector.yushi.moe/artifact/latest.json")
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    let url = meta.get("download_url")?.as_str()?.to_string();
    let bytes = client.get(&url).send().await.ok()?.bytes().await.ok()?;
    if bytes.len() < 100_000 {
        return None;
    }
    std::fs::create_dir_all(data).ok()?;
    std::fs::write(&jar, &bytes).ok()?;
    Some(jar)
}

/// 外置登录的游戏要连的服务器地址，和登录用的是同一个
pub const LITTLESKIN_SERVER: &str = LITTLESKIN;

/// 官方会话服务器给到 profile 这一段；LittleSkin 的 yggdrasil 根下面还要多一节 sessionserver，
/// 少写这一节就会 404（皮肤永远取不到）。
const MOJANG_SESSION: &str = "https://sessionserver.mojang.com/session/minecraft/profile";

fn littleskin_session(base: &str) -> String {
    format!(
        "{}/sessionserver/session/minecraft/profile",
        base.trim_end_matches('/')
    )
}

/// 从 textures 属性里同时挖出皮肤地址和手臂模型（slim = 细手臂）
fn skin_and_model(profile: &Value) -> Option<(String, bool)> {
    let props = profile.get("properties")?.as_array()?;
    let textures = props
        .iter()
        .find(|p| p.get("name").and_then(|v| v.as_str()) == Some("textures"))?;
    let raw = textures.get("value")?.as_str()?;
    let decoded = base64::engine::general_purpose::STANDARD.decode(raw).ok()?;
    let parsed: Value = serde_json::from_slice(&decoded).ok()?;
    let skin = parsed.pointer("/textures/SKIN")?;
    let url = skin.get("url")?.as_str()?.to_string();
    let slim = skin
        .pointer("/metadata/model")
        .and_then(|v| v.as_str())
        .map(|m| m.eq_ignore_ascii_case("slim"))
        .unwrap_or(false);
    Some((url, slim))
}

/// 问一台会话服务器要这个人当前的皮肤。
///
/// 官方和 LittleSkin 的接口只在「根」上不同，profile 这一段是一样的，
/// 所以这里收的已经是拼到 profile 的地址；返回 Ok(None) 表示「没有公开皮肤」，
/// 返回 Err 才是真的没问成（网络、路径、站点报错），调用方要把原因记下来。
async fn session_skin(endpoint: &str, uuid: &str) -> Result<Option<(String, bool)>, String> {
    let id = bare_uuid(uuid);
    if id.is_empty() {
        return Ok(None);
    }
    let resp = http()
        .get(format!("{endpoint}/{id}"))
        .send()
        .await
        .map_err(|_| "连不上皮肤服务器".to_string())?;
    // 204 是标准里的「这个人没有公开资料」，不是错误
    if resp.status().as_u16() == 204 {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!("皮肤服务器回了 {}", resp.status().as_u16()));
    }
    let body: Value = resp
        .json()
        .await
        .map_err(|_| "皮肤资料读不出来".to_string())?;
    let Some((url, slim)) = skin_and_model(&body) else {
        return Ok(None);
    };
    let (data, _) = download_skin(&url)
        .await
        .ok_or_else(|| "皮肤图片没下载下来".to_string())?;
    Ok(Some((data, slim)))
}

/// 直接问「我自己」的资料：会话服务器偶尔不带 textures，这条路更保险
async fn own_skin(token: &str) -> Option<(String, bool)> {
    if token.trim().is_empty() {
        return None;
    }
    let resp = http()
        .get("https://api.minecraftservices.com/minecraft/profile")
        .bearer_auth(token)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let profile: Value = resp.json().await.ok()?;
    let entry = profile
        .get("skins")
        .and_then(|v| v.as_array())
        .and_then(|list| list.first())?;
    let url = entry.get("url")?.as_str()?.to_string();
    let slim = entry
        .get("variant")
        .and_then(|v| v.as_str())
        .map(|v| v.eq_ignore_ascii_case("slim"))
        .unwrap_or(false);
    Some((url, slim))
}

/// 重新从服务器取一次这个账号的皮肤。
///
/// 换账号、刚改过皮肤、在别处改了皮肤，都靠这一趟把本地缓存更新掉。
/// 取不到时不抛错：界面继续用原来那张，但要把原因带回去写日志，
/// 不然「换过皮肤却没变」永远查不出是卡在哪一步。
pub async fn refresh_skin(account: &Account) -> SkinPull {
    let mut notes: Vec<String> = Vec::new();

    match account.kind.as_str() {
        "microsoft" => {
            match session_skin(MOJANG_SESSION, &account.uuid).await {
                Ok(Some((data, slim))) => {
                    return SkinPull {
                        skin: Some((data, Some(slim))),
                        note: None,
                    }
                }
                Ok(None) => notes.push("微软资料里还没有皮肤".to_string()),
                Err(e) => notes.push(format!("会话服务器：{e}")),
            }
            match own_skin(&account.access_token).await {
                Some((url, slim)) => {
                    if let Some((data, _)) = download_skin(&url).await {
                        return SkinPull {
                            skin: Some((data, Some(slim))),
                            note: None,
                        };
                    }
                    notes.push("皮肤图片没下载下来".to_string());
                }
                None => notes.push("自己资料里也没有皮肤".to_string()),
            }
            SkinPull {
                skin: None,
                note: Some(notes.join("；")),
            }
        }
        "littleskin" => match session_skin(&littleskin_session(LITTLESKIN), &account.uuid).await {
            Ok(Some((data, slim))) => SkinPull {
                skin: Some((data, Some(slim))),
                note: None,
            },
            Ok(None) => SkinPull {
                skin: None,
                note: Some("LittleSkin 上还没有设置皮肤".to_string()),
            },
            Err(e) => SkinPull {
                skin: None,
                note: Some(e),
            },
        },
        _ => SkinPull::default(),
    }
}

/// authenticate 回包里挑出来的角色
#[derive(Debug, Clone, PartialEq, Eq)]
struct PickedProfile {
    name: String,
    uuid: String,
}

fn profile_of(value: &Value) -> Option<PickedProfile> {
    let uuid = bare_uuid(value.get("id")?.as_str()?);
    if uuid.is_empty() {
        return None;
    }
    let name = value
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .trim()
        .to_string();
    Some(PickedProfile { name, uuid })
}

/// 规范允许 selectedProfile 为空（多角色号、或者从没选过角色），这时角色只列在
/// availableProfiles 里。顺序就是官网上的顺序，取第一个，不替用户乱挑。
/// 多角色号：把 availableProfiles 全列出来（皮肤等真的切过去再取）。
/// `picked` 是登录时选中的那个 uuid，用来标出「现在用的是它」。
fn all_profiles(value: &Value, picked: &str) -> Vec<account::Profile> {
    value
        .get("availableProfiles")
        .and_then(|v| v.as_array())
        .map(|list| {
            list.iter()
                .filter_map(profile_of)
                .map(|one| account::Profile {
                    id: one.uuid.clone(),
                    name: one.name.clone(),
                    uuid: one.uuid,
                    skin: None,
                    slim: false,
                    owned: true,
                })
                .collect::<Vec<_>>()
        })
        .filter(|list| list.len() > 1)
        .unwrap_or_else(|| Vec::new())
        .into_iter()
        .map(|mut one| {
            // 登录时已经拿到主角色皮肤的，跟着带进去，界面不用为它再请求一次
            if one.uuid == picked {
                one.slim = false;
            }
            one
        })
        .collect()
}

fn pick_profile(value: &Value) -> Option<PickedProfile> {
    value
        .get("selectedProfile")
        .and_then(profile_of)
        .or_else(|| {
            value
                .get("availableProfiles")
                .and_then(|v| v.as_array())
                .and_then(|list| list.iter().find_map(profile_of))
        })
}

/// 按角色查皮肤：LittleSkin 走它的 session server，正版走 Mojang 的公开档案。
/// 公开档案不需要令牌，切换角色时不必重新登录。
pub async fn profile_skin(
    kind: &str,
    server: &str,
    uuid: &str,
) -> Result<Option<(String, bool)>, String> {
    let endpoint = match kind {
        "microsoft" => {
            format!("https://sessionserver.mojang.com/session/minecraft/profile/{uuid}")
        }
        "littleskin" => {
            let base = if server.trim().is_empty() {
                LITTLESKIN.to_string()
            } else {
                server.trim().trim_end_matches('/').to_string()
            };
            format!("{base}/sessionserver/session/minecraft/profile/{uuid}")
        }
        _ => return Ok(None),
    };
    let resp = http().get(endpoint).send().await.map_err(|_| net_err())?;
    if !resp.status().is_success() {
        return Ok(None);
    }
    let value: Value = resp
        .json()
        .await
        .map_err(|_| "档案信息看不懂，过一会儿再试。".to_string())?;
    Ok(skin_and_model(&value))
}

/// 一次皮肤同步的结果：拿到了就换；没拿到要能把原因写进日志，
/// 而不是悄悄留一张旧图让人以为「皮肤没生效」。
#[derive(Debug, Default)]
pub struct SkinPull {
    pub skin: Option<(String, Option<bool>)>,
    pub note: Option<String>,
}

/// 把 Yggdrasil 的拒绝原因翻译成一句人话。
///
/// 密码不对时各家措辞不一样：官方回 `Invalid credentials`，LittleSkin 回中英混排，
/// 也可能只给 401/403 空 body。这几种都归到同一句，不把服务器原文直接摆给用户；
/// 服务器明确说了中文原因（冻结、未验证邮箱等）就照着说，用户看得懂。
fn login_refusal(message: Option<&str>, denied: bool) -> String {
    let low = message.unwrap_or("").to_ascii_lowercase();
    if low.contains("invalid credentials")
        || low.contains("incorrect username or password")
        || low.contains("forbiddenoperationexception")
        || low.contains("unauthorized")
        || low.contains("密码错误")
        || low.contains("用户名或密码")
    {
        return "邮箱或密码不对，检查一下再试。".to_string();
    }
    match message {
        Some(m) if m.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c)) => m.trim().to_string(),
        // 有些站点拒绝时不给原因（LittleSkin 密码不对就是 403 空 body），按凭证错误说
        _ if denied => "邮箱或密码不对，检查一下再试。".to_string(),
        _ => "登录没有成功，过一会儿再试一次。".to_string(),
    }
}

pub async fn login_littleskin(server: &str, email: &str, password: &str) -> Result<Account, String> {
    let base = if server.trim().is_empty() {
        LITTLESKIN.to_string()
    } else {
        server.trim().trim_end_matches('/').to_string()
    };
    let client_token = account::offline_uuid(&format!("{email}:{}", base));
    let body = json!({
        "username": email,
        "password": password,
        "clientToken": client_token,
        "agent": { "name": "Minecraft", "version": 1 },
        "requestUser": false
    });
    let resp = http()
        .post(format!("{base}/authserver/authenticate"))
        .json(&body)
        .send()
        .await
        .map_err(|_| net_err())?;
    let status = resp.status();
    let denied = matches!(status.as_u16(), 401 | 403);
    let text = resp.text().await.map_err(|_| net_err())?;
    if !status.is_success() {
        let message = serde_json::from_str::<Value>(&text)
            .ok()
            .and_then(|v| {
                v.get("errorMessage")
                    .or_else(|| v.get("error"))
                    .and_then(|m| m.as_str())
                    .filter(|m| !m.trim().is_empty())
                    .map(|s| s.to_string())
            });
        // 被拒的原始原因只写日志：服务器有时回中英混排，直接摆到界面上不好看
        if let Some(raw) = message.as_deref() {
            eprintln!("[lumen] LittleSkin 登录被拒（{status}）：{raw}");
        }
        return Err(login_refusal(message.as_deref(), denied));
    }
    let value: Value = serde_json::from_str(&text).map_err(|_| "登录信息看不懂，过一会儿再试。".to_string())?;
    let token = value
        .get("accessToken")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "登录没有返回令牌，过一会儿再试。".to_string())?
        .to_string();
    // selectedProfile 可能为 null（多角色号、没在官网选过角色），角色仍然在 availableProfiles 里
    let picked = pick_profile(&value).ok_or_else(|| {
        "这个账号还没有创建角色，先去 LittleSkin 官网建一个，再回来登录。".to_string()
    })?;
    let name = picked.name;
    let uuid = picked.uuid;
    // 多角色号：界面要能列出全部角色并切换
    let profiles = all_profiles(&value, &uuid);

    // 登录已经成功，皮肤只是加分项：取不到就先不上皮肤，但把原因记进日志，
    // 免得只看到「登录成功但人物还是默认皮肤」却查不到是哪一步。
    let mut skin = None;
    let mut slim = false;
    match session_skin(&littleskin_session(&base), &uuid).await {
        Ok(Some((data, is_slim))) => {
            skin = Some(data);
            slim = is_slim;
        }
        Ok(None) => eprintln!("[lumen] LittleSkin 账号 {uuid} 还没有设置皮肤，先用默认皮肤"),
        Err(reason) => eprintln!("[lumen] LittleSkin 账号 {uuid} 的皮肤没取到：{reason}"),
    }

    Ok(Account {
        id: account::stable_id("littleskin", &uuid),
        kind: "littleskin".to_string(),
        name,
        uuid: uuid.clone(),
        access_token: token,
        client_token,
        skin,
        slim,
        profiles,
        picked: Some(uuid),
    })
}

pub async fn login_offline(name: &str) -> Result<Account, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("先起一个名字再登录。".to_string());
    }
    // 离线档案没有官方皮肤可问，统一用程序里画的那张默认皮肤
    Ok(Account {
        id: account::stable_id("offline", &account::offline_uuid(name)),
        kind: "offline".to_string(),
        name: name.to_string(),
        uuid: account::offline_uuid(name),
        access_token: String::new(),
        client_token: String::new(),
        skin: None,
        slim: false,
        profiles: Vec::new(),
        picked: None,
    })
}

/* ---------------- 正版（微软设备码） ---------------- */

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceFlow {
    pub device_code: String,
    pub user_code: String,
    /// 给用户看的基础登录地址，本身不带验证码
    pub url: String,
    /// 服务端给的带验证码完整链接，能省掉手动输入；没有就是 None
    pub verification_url_complete: Option<String>,
    pub expires_in: u64,
    pub interval: u64,
}

pub async fn device_start(client_id: &str) -> Result<DeviceFlow, String> {
    if client_id.trim().is_empty() {
        return Err("还没有填正版登录的应用 ID，先到设置里填一个。".to_string());
    }
    let resp = http()
        .post(DEVICE_CODE)
        .form(&[("client_id", client_id.trim()), ("scope", SCOPE)])
        .send()
        .await
        .map_err(|_| net_err())?;
    let status = resp.status();
    let text = resp.text().await.map_err(|_| net_err())?;
    let value: Value = serde_json::from_str(&text)
        .map_err(|_| "登录服务器返回的内容看不懂，过一会儿再试。".to_string())?;
    if !status.is_success() {
        // 发起阶段最常见的失败就是应用 ID 填错，别把原始报文甩给用户
        let code = value.get("error").and_then(|v| v.as_str()).unwrap_or_default();
        return Err(match code {
            "invalid_client" | "unauthorized_client" => {
                "这个应用 ID 不认，检查设置里填的那一串再试。".to_string()
            }
            "invalid_request" | "invalid_scope" => {
                "发起登录的请求有问题，核对应用 ID 之后再试。".to_string()
            }
            _ => "正版登录没能发起，检查应用 ID 和网络后再试一次。".to_string(),
        });
    }
    let device_code = value
        .get("device_code")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .trim()
        .to_string();
    let user_code = value
        .get("user_code")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .trim()
        .to_string();
    if device_code.is_empty() || user_code.is_empty() {
        return Err("登录码没有拿到，重新发起一次登录。".to_string());
    }
    let url = value
        .get("verification_uri")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("https://microsoft.com/link")
        .to_string();
    let verification_url_complete = value
        .get("verification_uri_complete")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    Ok(DeviceFlow {
        device_code,
        user_code,
        url,
        verification_url_complete,
        expires_in: value.get("expires_in").and_then(|v| v.as_u64()).unwrap_or(900),
        interval: value.get("interval").and_then(|v| v.as_u64()).unwrap_or(5),
    })
}

/// 一次轮询的结果：要么还在等（account 为空），要么已经拿到账号。
pub struct PollOutcome {
    pub account: Option<Account>,
    /// 服务端要求放慢时，下次轮询建议等的秒数
    pub poll_hint: Option<u64>,
}

/// 设备码登录还在等用户操作时的提示：把服务端给的人话说明挑出来，
/// 去掉内部编号前缀、截成一句，避免把整段诊断信息甩给用户。
fn poll_failure(value: &Value) -> String {
    let raw = value
        .get("error_description")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    let first_line = raw.split(['\r', '\n']).next().unwrap_or("").trim();
    if first_line.is_empty() {
        return "登录没有完成，重新发起一次登录。".to_string();
    }
    // 说明前面常挂着一个内部错误编号，只留冒号后的人话部分
    let mut message = first_line
        .split_once(": ")
        .map(|(_, rest)| rest)
        .unwrap_or(first_line)
        .trim()
        .to_string();
    if message.chars().count() > 120 {
        message = message.chars().take(120).collect::<String>() + "…";
    }
    format!("登录没有完成：{message}")
}

/// 轮询一次：还在等就给出空结果，成功就返回账号。
pub async fn device_poll(client_id: &str, device_code: &str) -> Result<PollOutcome, String> {
    let resp = http()
        .post(TOKEN)
        .form(&[
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ("client_id", client_id.trim()),
            ("device_code", device_code),
        ])
        .send()
        .await
        .map_err(|_| net_err())?;
    let status = resp.status();
    let text = resp.text().await.map_err(|_| net_err())?;
    let value: Value = serde_json::from_str(&text)
        .map_err(|_| "登录服务器返回的内容看不懂，过一会儿再试。".to_string())?;
    if !status.is_success() {
        let code = value.get("error").and_then(|v| v.as_str()).unwrap_or_default();
        return match code {
            "authorization_pending" => Ok(PollOutcome {
                account: None,
                poll_hint: None,
            }),
            "slow_down" => Ok(PollOutcome {
                account: None,
                // 规范要求每次在现有间隔上再加 5 秒；服务端给了新间隔就按它的来
                poll_hint: Some(
                    value
                        .get("interval")
                        .and_then(|v| v.as_u64())
                        .filter(|seconds| *seconds > 0)
                        .unwrap_or(10),
                ),
            }),
            "expired_token" => Err("这个验证码过期了，重新发起一次登录。".to_string()),
            "authorization_declined" | "access_denied" => Err("你取消了这次登录。".to_string()),
            _ => Err(poll_failure(&value)),
        };
    }
    let ms_token = value
        .get("access_token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "登录没有返回令牌，过一会儿再试。".to_string())?;
    let account = sign_in_with_ms(ms_token).await?;
    Ok(PollOutcome {
        account: Some(account),
        poll_hint: None,
    })
}

/// Xbox 的拒绝码有时是数字、有时是字符串，两种都认
fn xerr_of(value: &Value) -> Option<i64> {
    match value.get("XErr") {
        Some(Value::Number(n)) => n.as_i64(),
        Some(Value::String(s)) => s.trim().parse().ok(),
        _ => None,
    }
}

/// Xbox 拒绝登录时的常见原因，给用户一条能照着做的下一步
fn xsts_denied(xerr: Option<i64>) -> String {
    match xerr {
        Some(2148916233) => "这个微软账号还没有 Xbox 档案，先到 xbox.com 建一个档案再登录。".to_string(),
        Some(2148916238) => "这个账号还没成年，需要家长在微软家庭设置里同意之后才能登录。".to_string(),
        Some(2148916235) => "这个账号所在地区暂时不能登录 Minecraft 正版。".to_string(),
        Some(2148916236) | Some(2148916237) => {
            "这个账号还需要在 Xbox 上完成成人验证，弄好之后再试。".to_string()
        }
        _ => "这个 Xbox 账号暂时不能用来登录 Minecraft，去 xbox.com 看一眼账号状态，或者换一个账号。"
            .to_string(),
    }
}

/// 用微软账号换一张 Xbox Live 门票。令牌前缀两种都用得到：
/// 网页授权码流程签出来的是 `t=`，设备码流程（v2.0）是 `d=`。
async fn xbl_ticket(ms_token: &str, prefix: &str) -> Result<(String, String), String> {
    let resp = http()
        .post("https://user.auth.xboxlive.com/user/authenticate")
        .json(&json!({
            "Properties": { "AuthMethod": "RPS", "SiteName": "user.auth.xboxlive.com", "RpsTicket": format!("{prefix}{ms_token}") },
            "RelyingParty": "http://auth.xboxlive.com",
            "TokenType": "JWT"
        }))
        .send()
        .await
        .map_err(|_| net_err())?;
    if !resp.status().is_success() {
        // 走到这里基本是微软令牌本身失效了，重新发起最快
        return Err("这次登录已经失效了，重新发起一次登录。".to_string());
    }
    let xbox: Value = resp
        .json()
        .await
        .map_err(|_| "登录信息看不懂，过一会儿再试。".to_string())?;
    let token = xbox.get("Token").and_then(|v| v.as_str()).unwrap_or_default().to_string();
    let uhs = xbox
        .pointer("/DisplayClaims/xui/0/uhs")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    if token.is_empty() || uhs.is_empty() {
        return Err("微软账号登录没有通过，重新发起一次登录。".to_string());
    }
    Ok((token, uhs))
}

async fn sign_in_with_ms(ms_token: &str) -> Result<Account, String> {
    let (xbox_token, uhs) = match xbl_ticket(ms_token, "d=").await {
        Ok(pair) => pair,
        Err(first) => xbl_ticket(ms_token, "t=").await.map_err(|_| first)?,
    };

    let resp = http()
        .post("https://xsts.auth.xboxlive.com/xsts/authorize")
        .json(&json!({
            "Properties": { "SandboxId": "RETAIL", "UserTokens": [xbox_token] },
            "RelyingParty": "rp://api.minecraftservices.com/",
            "TokenType": "JWT"
        }))
        .send()
        .await
        .map_err(|_| net_err())?;
    let status = resp.status();
    if !status.is_success() {
        if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
            return Err("登录试得太频繁了，等一分钟再试。".to_string());
        }
        // 401 在这里不是网络问题，是 Xbox 明确拒绝了这个账号；
        // 拒绝原因在 XErr 里，解析不出来就按通用原因提示
        let body: Value = resp.json().await.unwrap_or(Value::Null);
        return Err(xsts_denied(xerr_of(&body)));
    }
    let xsts: Value = resp
        .json()
        .await
        .map_err(|_| "登录信息看不懂，过一会儿再试。".to_string())?;
    let xsts_token = xsts.get("Token").and_then(|v| v.as_str()).unwrap_or_default();
    let uhs = xsts
        .pointer("/DisplayClaims/xui/0/uhs")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or(uhs);
    if xsts_token.is_empty() {
        return Err("Xbox 账号登录没有通过，重新发起一次登录。".to_string());
    }

    let resp = http()
        .post("https://api.minecraftservices.com/authentication/login_with_xbox")
        .json(&json!({ "identityToken": format!("XBL3.0 x={uhs};{xsts_token}") }))
        .send()
        .await
        .map_err(|_| net_err())?;
    let status = resp.status();
    if !status.is_success() {
        return Err(match status.as_u16() {
            401 => "这个账号还不能登录 Java 版，确认一下有没有购买过 Minecraft。".to_string(),
            429 => "登录试得太频繁了，等一分钟再试。".to_string(),
            _ => "正版登录没有通过，过一会儿再试一次。".to_string(),
        });
    }
    let mc: Value = resp
        .json()
        .await
        .map_err(|_| "登录信息看不懂，过一会儿再试。".to_string())?;
    let access = mc
        .get("access_token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "正版登录没有拿到令牌，过一会儿再试。".to_string())?
        .to_string();

    let resp = http()
        .get("https://api.minecraftservices.com/minecraft/profile")
        .bearer_auth(&access)
        .send()
        .await
        .map_err(|_| net_err())?;
    let status = resp.status();
    if !status.is_success() {
        return Err(if status == reqwest::StatusCode::NOT_FOUND {
            "这个账号还没有 Minecraft 角色，先到官网起个名字。".to_string()
        } else if status == reqwest::StatusCode::UNAUTHORIZED {
            "登录信息失效了，重新发起一次登录。".to_string()
        } else {
            "账号资料没有拿到，过一会儿再试。".to_string()
        });
    }
    let profile: Value = resp
        .json()
        .await
        .map_err(|_| "账号资料没有拿到，过一会儿再试。".to_string())?;
    let name = profile
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .trim()
        .to_string();
    let uuid = profile
        .get("id")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    if name.is_empty() {
        return Err("这个账号还没有 Minecraft 角色，先到官网起个名字。".to_string());
    }
    // 没上传皮肤时 skins 可能是空数组，字段也可能是空的：都当没有皮肤处理，不算失败
    let skin_entry = profile
        .get("skins")
        .and_then(|v| v.as_array())
        .and_then(|list| list.first());
    let skin_url = skin_entry
        .and_then(|s| s.get("url"))
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    let variant = skin_entry
        .and_then(|s| s.get("variant"))
        .and_then(|v| v.as_str())
        .unwrap_or("CLASSIC");
    let mut skin = None;
    if let Some((data, _)) = download_skin(skin_url).await {
        skin = Some(data);
    }
    Ok(Account {
        id: account::stable_id("microsoft", &uuid),
        kind: "microsoft".to_string(),
        name,
        uuid,
        access_token: access,
        client_token: String::new(),
        skin,
        slim: variant.eq_ignore_ascii_case("slim"),
        // 正版账号也可能有多个角色（多档案），登录接口只回一个，
        // 列表在设置里点开时再按档案查（profile_skin 用的是公开档案）。
        profiles: Vec::new(),
        picked: None,
    })
}
/// 登录窗口要打开的地址：能在里面用微软账号登录，成功后跳到 MS_REDIRECT。
pub fn authorize_url(client_id: &str) -> String {
    let id = if client_id.trim().is_empty() { MS_PUBLIC_CLIENT } else { client_id.trim() };
    format!(
        "https://login.live.com/oauth20_authorize.srf?client_id={id}&response_type=code&redirect_uri=https%3A%2F%2Flogin.live.com%2Foauth20_desktop.srf&scope=service%3A%3Auser.auth.xboxlive.com%3A%3AMBI_SSL&prompt=select_account"
    )
}

/// 这次跳转是不是「登录完成」的回调地址。
pub fn is_redirect(url: &str) -> bool {
    url.starts_with(MS_REDIRECT)
}

/// 从回调地址里取出授权码；用户点了取消就带 error 回来。
pub fn code_from_redirect(url: &str) -> Result<String, String> {
    let query = url.split_once('?').map(|(_, q)| q).unwrap_or("");
    let mut code = String::new();
    for pair in query.split('&') {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        match key {
            "code" => code = value.to_string(),
            "error" => {
                return Err("这次登录被取消了，想登再点一次就行。".to_string());
            }
            _ => {}
        }
    }
    if code.is_empty() {
        return Err("登录没有完成，重新点一次登录。".to_string());
    }
    Ok(code)
}

/// 拿授权码换微软令牌，再换 Xbox / Minecraft 那一套。
pub async fn login_with_code(client_id: &str, code: &str) -> Result<Account, String> {
    let id = if client_id.trim().is_empty() { MS_PUBLIC_CLIENT } else { client_id.trim() };
    let resp = http()
        .post("https://login.live.com/oauth20_token.srf")
        .form(&[
            ("client_id", id),
            ("code", code),
            ("grant_type", "authorization_code"),
            ("redirect_uri", MS_REDIRECT),
            ("scope", MS_LIVE_SCOPE),
        ])
        .send()
        .await
        .map_err(|_| net_err())?;
    if !resp.status().is_success() {
        return Err("这次登录没有完成，重新点一次登录。".to_string());
    }
    let body: Value = resp
        .json()
        .await
        .map_err(|_| "登录信息看不懂，过一会儿再试。".to_string())?;
    let token = body.get("access_token").and_then(|v| v.as_str()).unwrap_or_default().to_string();
    if token.is_empty() {
        return Err("微软没有返回登录令牌，重新点一次登录。".to_string());
    }
    sign_in_with_ms(&token).await
}

/* ---------------- 正版皮肤上传 ---------------- */

/// 官方只收 multipart 表单。为了不给整个工程多引一套表单依赖，
/// 这里手写最小的一份：两个字段（variant、file），足够对上接口要求。
#[allow(dead_code)]
fn skin_form(boundary: &str, png: &[u8], variant: &str) -> Vec<u8> {
    let mut body = Vec::with_capacity(png.len() + 512);
    body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"variant\"\r\n\r\n{variant}\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"skin.png\"\r\nContent-Type: image/png\r\n\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(png);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    body
}

/// 把一张 PNG 传到正版账号上，成功后返回官方给的新皮肤地址（有时不给，不算失败）。
///
/// 命令层在 lib.rs 里接线，接线前先标住，免得每次编译都刷一条未使用。
#[allow(dead_code)]
pub async fn upload_skin(token: &str, png: &[u8], slim: bool) -> Result<Option<String>, String> {
    if token.trim().is_empty() {
        return Err("这个账号没有正版登录凭据，重新登录一次再试。".to_string());
    }
    if !account::is_png(png) {
        return Err("这个文件不是 PNG 图片，换一张皮肤再试。".to_string());
    }
    // 边界串带时间戳，避免和图片字节里的内容撞上
    let boundary = format!(
        "----lumen-skin-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    );
    let variant = if slim { "slim" } else { "classic" };
    let resp = http()
        .post("https://api.minecraftservices.com/minecraft/profile/skins")
        .bearer_auth(token.trim())
        .header(
            reqwest::header::CONTENT_TYPE,
            format!("multipart/form-data; boundary={boundary}"),
        )
        .body(skin_form(&boundary, png, variant))
        .send()
        .await
        .map_err(|_| net_err())?;
    let status = resp.status();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err("这次的登录凭据过期了，重新登录一次再试。".to_string());
    }
    if !status.is_success() {
        return Err("皮肤没有传上去，过一会儿再试一次。".to_string());
    }
    // 回包里带着角色资料（和登录时那份同构），顺手把新皮肤地址取出来给界面刷新用
    let value: Value = resp.json().await.unwrap_or(Value::Null);
    Ok(value
        .pointer("/skins/0/url")
        .and_then(|v| v.as_str())
        .filter(|url| !url.trim().is_empty())
        .map(|url| url.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picked(value: Value) -> Option<(String, String)> {
        pick_profile(&value).map(|p| (p.name, p.uuid))
    }

    #[test]
    fn profile_uses_selected_when_present() {
        let value = json!({
            "accessToken": "t",
            "selectedProfile": { "id": "fc8f39c74c6f4d15806393f76cafc3fe", "name": "LittleSkin" },
            "availableProfiles": [{ "id": "97680b82f3e84740ae26e4089ad2d9aa", "name": "notch" }]
        });
        assert_eq!(
            picked(value),
            Some(("LittleSkin".to_string(), "fc8f39c74c6f4d15806393f76cafc3fe".to_string()))
        );
    }

    #[test]
    fn profile_falls_back_to_first_available() {
        // 没在官网选过角色时 selectedProfile 就是 null，角色只在 availableProfiles 里
        let value = json!({
            "accessToken": "t",
            "selectedProfile": null,
            "availableProfiles": [
                { "id": "97680b82f3e84740ae26e4089ad2d9aa", "name": "notch" },
                { "id": "df273bda10b94aa18db345574d5a1e1d", "name": "Steve" }
            ]
        });
        assert_eq!(
            picked(value),
            Some(("notch".to_string(), "97680b82f3e84740ae26e4089ad2d9aa".to_string()))
        );
    }

    #[test]
    fn profile_missing_both_is_none() {
        assert_eq!(picked(json!({ "accessToken": "t", "selectedProfile": null })), None);
        assert_eq!(picked(json!({ "accessToken": "t", "availableProfiles": [] })), None);
    }

    #[test]
    fn profile_with_blank_id_falls_through() {
        // 有的站点会回一个只有 name 的空壳，别让空 ID 顶掉真正的角色
        let value = json!({
            "selectedProfile": { "id": "", "name": "" },
            "availableProfiles": [{ "id": "df273bda10b94aa18db345574d5a1e1d", "name": "Steve" }]
        });
        assert_eq!(
            picked(value),
            Some(("Steve".to_string(), "df273bda10b94aa18db345574d5a1e1d".to_string()))
        );
    }

    #[test]
    fn uuid_loses_dashes_and_lowercases() {
        assert_eq!(
            bare_uuid("FC8F39C7-4C6F-4D15-8063-93F76CAFC3FE"),
            "fc8f39c74c6f4d15806393f76cafc3fe"
        );
        assert_eq!(
            bare_uuid("fc8f39c74c6f4d15806393f76cafc3fe"),
            "fc8f39c74c6f4d15806393f76cafc3fe"
        );
        assert_eq!(bare_uuid("  "), "");
    }

    #[test]
    fn session_paths_match_both_services() {
        // 官方给的根已经到 profile；LittleSkin 的根只到 yggdrasil，必须补 sessionserver
        assert_eq!(
            littleskin_session("https://littleskin.cn/api/yggdrasil/"),
            "https://littleskin.cn/api/yggdrasil/sessionserver/session/minecraft/profile"
        );
        assert_eq!(
            MOJANG_SESSION,
            "https://sessionserver.mojang.com/session/minecraft/profile"
        );
    }

    #[test]
    fn refusal_maps_credentials_in_any_wording() {
        for raw in [
            "Invalid credentials",
            "ForbiddenOperationException",
            "\u{7528}\u{6237}\u{540d}\u{6216}\u{5bc6}\u{7801}\u{9519}\u{8bef}\u{3002}Incorrect username or password.",
            "Unauthorized",
        ] {
            assert_eq!(
                login_refusal(Some(raw), false),
                "\u{90ae}\u{7bb1}\u{6216}\u{5bc6}\u{7801}\u{4e0d}\u{5bf9}\u{ff0c}\u{68c0}\u{67e5}\u{4e00}\u{4e0b}\u{518d}\u{8bd5}\u{3002}",
                "{raw}"
            );
        }
    }

    #[test]
    fn refusal_keeps_chinese_reason_and_hides_english_noise() {
        assert_eq!(
            login_refusal(Some("\u{8be5}\u{8d26}\u{53f7}\u{5df2}\u{88ab}\u{51bb}\u{7ed3}"), true),
            "\u{8be5}\u{8d26}\u{53f7}\u{5df2}\u{88ab}\u{51bb}\u{7ed3}"
        );
        assert_eq!(
            login_refusal(Some("Internal Server Error"), false),
            "\u{767b}\u{5f55}\u{6ca1}\u{6709}\u{6210}\u{529f}\u{ff0c}\u{8fc7}\u{4e00}\u{4f1a}\u{513f}\u{518d}\u{8bd5}\u{4e00}\u{6b21}\u{3002}"
        );
    }

    #[test]
    fn refusal_treats_empty_403_as_bad_credentials() {
        assert_eq!(
            login_refusal(None, true),
            "\u{90ae}\u{7bb1}\u{6216}\u{5bc6}\u{7801}\u{4e0d}\u{5bf9}\u{ff0c}\u{68c0}\u{67e5}\u{4e00}\u{4e0b}\u{518d}\u{8bd5}\u{3002}"
        );
    }
}
