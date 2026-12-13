//! 账号：离线、LittleSkin、正版（微软）三种登录都落到这一份文件里。
//!
//! 令牌只存在本机，不上传；退出登录就是把这份文件删掉。

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Account {
    /// 这条账号在本地列表里的标识：同一种登录方式 + 同一个 UUID 就是同一个人
    pub id: String,
    /// offline / littleskin / microsoft
    pub kind: String,
    pub name: String,
    pub uuid: String,
    pub access_token: String,
    pub client_token: String,
    /// 皮肤以 data:image/png;base64 形式缓存，避免前端跨域取不到
    pub skin: Option<String>,
    pub slim: bool,
    /// 这个账号下的角色。LittleSkin / 微软的多角色号会有好几条；
    /// 离线账号永远只有它自己一条。老存档没有这个字段，读出来是空的。
    #[serde(default)]
    pub profiles: Vec<Profile>,
    /// 当前用的是哪个角色（uuid）。空 = 主角色，也就是 name/uuid 字段本身。
    #[serde(default)]
    pub picked: Option<String>,
}

/// 一个角色：同一个账号下可以有好几个，各自的皮肤不一样。
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub uuid: String,
    pub skin: Option<String>,
    pub slim: bool,
    /// true = 服务器认过的角色；false = 离线角色
    pub owned: bool,
}

impl Default for Account {
    fn default() -> Self {
        Self {
            id: String::new(),
            kind: "offline".to_string(),
            name: String::new(),
            uuid: String::new(),
            access_token: String::new(),
            client_token: String::new(),
            skin: None,
            slim: false,
            profiles: Vec::new(),
            picked: None,
        }
    }
}

pub fn file(dir: &Path) -> PathBuf {
    dir.join("account.json")
}

pub fn load(dir: &Path) -> Option<Account> {
    let text = std::fs::read_to_string(file(dir)).ok()?;
    let mut account: Account = serde_json::from_str(&text).ok()?;
    if account.name.trim().is_empty() {
        return None;
    }
    // 单账号时代存下来的文件里没有 id，补一个，迁移时才不会留下空标识
    if account.id.trim().is_empty() {
        account.id = stable_id(&account.kind, &account.uuid);
    }
    // 早期版本把站点错误页当皮肤存下来了，这里认不出是真图就不要它
    if let Some(skin) = account.skin.as_deref() {
        if !skin.starts_with("data:image/png;base64,iVBOR") {
            account.skin = None;
        }
    }
    Some(account)
}

pub fn save(dir: &Path, account: &Account) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("建不出数据目录：{e}"))?;
    let text = serde_json::to_string_pretty(account).map_err(|e| format!("账号没法保存：{e}"))?;
    let tmp = dir.join("account.json.tmp");
    std::fs::write(&tmp, text).map_err(|e| format!("账号没法保存：{e}"))?;
    std::fs::rename(&tmp, file(dir)).map_err(|e| format!("账号没法保存：{e}"))
}

pub fn clear(dir: &Path) -> Result<(), String> {
    let path = file(dir);
    if path.exists() {
        std::fs::remove_file(&path).map_err(|e| format!("账号没法清除：{e}"))?;
    }
    Ok(())
}

/// 账号的稳定标识。用 kind + uuid 而不是名字：改名之后还是同一个人。
pub fn stable_id(kind: &str, uuid: &str) -> String {
    format!("{kind}:{uuid}")
}

/// PNG 文件开头固定是这 8 个字节。站点错误页、改了后缀的文件都过不了这一关，
/// 挡在这里总比让界面拿到一张空白贴图强。
pub fn is_png(bytes: &[u8]) -> bool {
    bytes.len() >= 8 && &bytes[..8] == b"\x89PNG\r\n\x1a\n"
}

/// 离线账号的 UUID：按名字算，和游戏里看到的一致
pub fn offline_uuid(name: &str) -> String {
    let digest = md5::compute(format!("OfflinePlayer:{name}").as_bytes());
    let mut bytes = digest.0;
    bytes[6] = (bytes[6] & 0x0f) | 0x30;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    hex::encode(bytes)
}