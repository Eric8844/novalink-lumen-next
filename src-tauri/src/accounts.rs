//! 多账号：把登录过的账号都留在本机，并记住当前用的是哪一个。
//!
//! 数据在 `accounts.json` 里。单账号时代留下的 `account.json` 只在第一次启动时
//! 被包成一条记录，原文件原地留着，用户想回退到旧版本也还在。

use std::collections::HashSet;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::account::{self, Account};
use crate::auth;

/// 存档格式版本。以后改结构时靠它认老文件。
pub const VERSION: u32 = 1;

/// 皮肤图的合理上限：超过这个大小基本是挑错文件了，没必要整份读进内存。
const SKIN_MAX_BYTES: u64 = 2 * 1024 * 1024;

/// 认得出是真 PNG 的皮肤才留下；早期版本把站点错误页存进来过。
const SKIN_PREFIX: &str = "data:image/png;base64,iVBOR";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Store {
    pub version: u32,
    /// 当前账号的 id；一条都没有时是 None
    pub current: Option<String>,
    pub items: Vec<Account>,
}

impl Default for Store {
    fn default() -> Self {
        Self {
            version: VERSION,
            current: None,
            items: Vec::new(),
        }
    }
}

pub fn file(dir: &Path) -> PathBuf {
    dir.join("accounts.json")
}

/* ---------------- 读写 ---------------- */

/// 读全部账号；文件不存在时顺手把单账号时代的数据迁移过来。
pub fn load_all(dir: &Path) -> Store {
    let path = file(dir);
    if path.exists() {
        let text = std::fs::read_to_string(&path).unwrap_or_default();
        let Ok(mut store) = serde_json::from_str::<Store>(&text) else {
            // 文件坏了不能悄悄覆盖：挪成 .bak 留证据，这次先按空列表走
            let _ = std::fs::rename(&path, dir.join("accounts.json.bak"));
            return Store::default();
        };
        if tidy(&mut store) {
            let _ = save_all(dir, &store);
        }
        return store;
    }

    let mut store = Store::default();
    if let Some(legacy) = account::load(dir) {
        store.current = Some(legacy.id.clone());
        store.items.push(legacy);
        let _ = save_all(dir, &store);
    }
    store
}

pub fn save_all(dir: &Path, s: &Store) -> io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let text = serde_json::to_string_pretty(s)
        .map_err(|e| io::Error::new(io::ErrorKind::Other, e))?;
    // 先写临时文件再换名：写到一半断电也不会留下半截列表
    let tmp = dir.join("accounts.json.tmp");
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, file(dir))
}

/// 读进来之后把能修的修好，返回“是否改动过”。
fn tidy(store: &mut Store) -> bool {
    let mut changed = false;
    if store.version != VERSION {
        store.version = VERSION;
        changed = true;
    }
    for item in &mut store.items {
        if item.id.trim().is_empty() {
            item.id = account::stable_id(&item.kind, &item.uuid);
            changed = true;
        }
        let broken = item
            .skin
            .as_deref()
            .map(|skin| !skin.starts_with(SKIN_PREFIX))
            .unwrap_or(false);
        if broken {
            item.skin = None;
            changed = true;
        }
    }
    // 同一个人被存了两遍（老版本的重复登录）时只留第一条
    let mut seen = HashSet::new();
    let before = store.items.len();
    store.items.retain(|item| seen.insert(item.id.clone()));
    if store.items.len() != before {
        changed = true;
    }
    let current_ok = match store.current.as_deref() {
        Some(id) => store.items.iter().any(|item| item.id == id),
        None => store.items.is_empty(),
    };
    if !current_ok {
        store.current = store.items.first().map(|item| item.id.clone());
        changed = true;
    }
    changed
}

/* ---------------- 增删改查 ---------------- */

/// 加一个账号。同一个人（kind + uuid）再登一次就是更新那条，不会多出一行。
pub fn add(dir: &Path, acc: Account) -> Store {
    let mut store = load_all(dir);
    let mut acc = acc;
    if acc.id.trim().is_empty() {
        acc.id = account::stable_id(&acc.kind, &acc.uuid);
    }
    let id = acc.id.clone();
    match store.items.iter().position(|item| item.id == id) {
        Some(index) => store.items[index] = acc,
        None => store.items.push(acc),
    }
    // 刚登录成功的账号就是用户下一步要用的那个
    store.current = Some(id);
    let _ = save_all(dir, &store);
    store
}

pub fn switch(dir: &Path, id: &str) -> Option<Account> {
    let mut store = load_all(dir);
    let found = store.items.iter().find(|item| item.id == id)?.clone();
    store.current = Some(found.id.clone());
    let _ = save_all(dir, &store);
    Some(found)
}

pub fn remove(dir: &Path, id: &str) -> Store {
    let mut store = load_all(dir);
    store.items.retain(|item| item.id != id);
    // 删掉的正好是当前账号时顺延到列表里的第一个，别把界面留在“没有账号”上
    let current_ok = match store.current.as_deref() {
        Some(current) => store.items.iter().any(|item| item.id == current),
        None => false,
    };
    if !current_ok {
        store.current = store.items.first().map(|item| item.id.clone());
    }
    let _ = save_all(dir, &store);
    store
}

pub fn rename(dir: &Path, id: &str, name: &str) -> Result<Account, String> {
    let clean = clean_name(name)?;
    let mut store = load_all(dir);
    let slot = store
        .items
        .iter_mut()
        .find(|item| item.id == id)
        .ok_or_else(|| "这个账号已经不在列表里了，刷新一下再试。".to_string())?;
    slot.name = clean;
    let updated = slot.clone();
    let _ = save_all(dir, &store);
    Ok(updated)
}

/// 存一张本地 PNG 皮肤。`slim` 只在明确要改手臂模型时才传，传 None 就是保持原样。
pub fn set_skin(dir: &Path, id: &str, png: &[u8], slim: Option<bool>) -> Result<Account, String> {
    if !account::is_png(png) {
        return Err("这个文件不是 PNG 图片，换一张皮肤再试。".to_string());
    }
    let mut store = load_all(dir);
    let slot = store
        .items
        .iter_mut()
        .find(|item| item.id == id)
        .ok_or_else(|| "这个账号已经不在列表里了，刷新一下再试。".to_string())?;
    slot.skin = Some(auth::data_url(png));
    if let Some(slim) = slim {
        slot.slim = slim;
    }
    let updated = slot.clone();
    let _ = save_all(dir, &store);
    Ok(updated)
}

/// 从磁盘上的图片导入皮肤：界面挑完文件后直接把路径传进来，省得整张图过一遍 IPC。
#[allow(dead_code)]
pub fn set_skin_from_path(
    dir: &Path,
    id: &str,
    path: &Path,
    slim: Option<bool>,
) -> Result<Account, String> {
    let meta = std::fs::metadata(path).map_err(|_| "这张皮肤读不出来，换一张试试。".to_string())?;
    if meta.len() > SKIN_MAX_BYTES {
        return Err("这张皮肤文件太大了，挑一张 64×64 的 PNG 皮肤。".to_string());
    }
    let png = std::fs::read(path).map_err(|_| "这张皮肤读不出来，换一张试试。".to_string())?;
    set_skin(dir, id, &png, slim)
}

/// 从服务器取回来的皮肤直接落库：这里拿到的是已经编好的 data URL，不必再解一遍。
pub fn set_skin_data(
    dir: &Path,
    id: &str,
    data_url: &str,
    slim: Option<bool>,
) -> Result<Account, String> {
    if !data_url.starts_with("data:image/png;base64,") {
        return Err("服务器给的皮肤不是 PNG，先留着原来那张。".to_string());
    }
    let mut store = load_all(dir);
    let slot = store
        .items
        .iter_mut()
        .find(|item| item.id == id)
        .ok_or_else(|| "这个账号已经不在列表里了，刷新一下再试。".to_string())?;
    slot.skin = Some(data_url.to_string());
    if let Some(slim) = slim {
        slot.slim = slim;
    }
    let updated = slot.clone();
    let _ = save_all(dir, &store);
    Ok(updated)
}

/// 把账号下查到的角色列表写回去（皮肤是查一次存一次，下次打开不用再等）。
pub fn set_profiles(
    dir: &Path,
    id: &str,
    list: Vec<account::Profile>,
) -> Result<Account, String> {
    let mut store = load_all(dir);
    let slot = store
        .items
        .iter_mut()
        .find(|item| item.id == id)
        .ok_or_else(|| "这个账号已经不在列表里了，刷新一下再试。".to_string())?;
    slot.profiles = list;
    let updated = slot.clone();
    let _ = save_all(dir, &store);
    Ok(updated)
}

/// 换角色：名字、uuid、皮肤一起换，游戏里跟着用新的那个。
/// 只换账号里记着的角色信息；皮肤由调用方再去服务器拉一次。
pub fn pick_profile(dir: &Path, id: &str, uuid: &str) -> Result<Account, String> {
    let mut store = load_all(dir);
    let slot = store
        .items
        .iter_mut()
        .find(|item| item.id == id)
        .ok_or_else(|| "这个账号已经不在列表里了，刷新一下再试。".to_string())?;
    let target = slot
        .profiles
        .iter()
        .find(|one| one.uuid == uuid)
        .cloned()
        .ok_or_else(|| "这个账号下没有这个角色，刷新一下再试。".to_string())?;
    slot.name = target.name;
    slot.uuid = target.uuid.clone();
    slot.skin = target.skin;
    slot.slim = target.slim;
    slot.picked = Some(target.uuid);
    let updated = slot.clone();
    let _ = save_all(dir, &store);
    Ok(updated)
}

pub fn current(dir: &Path) -> Option<Account> {
    let store = load_all(dir);
    let id = store.current?;
    store.items.into_iter().find(|item| item.id == id)
}

/* ---------------- 名字 ---------------- */

/// 名字要能直接显示在界面上：去掉首尾空格、不许控制字符和路径符号。
/// 重名是允许的——同一个人可能在两个外置登录站各有一个号。
fn clean_name(raw: &str) -> Result<String, String> {
    let name = raw.trim();
    if name.is_empty() {
        return Err("名字不能是空的。".to_string());
    }
    if name.chars().count() > 32 {
        return Err("名字短一点，32 个字以内就好。".to_string());
    }
    if name.starts_with('.')
        || name.chars().any(|c| {
            matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
                || (c as u32) < 0x20
        })
    {
        return Err("名字里不能有 / \\ : * ? \" < > | 这些符号。".to_string());
    }
    Ok(name.to_string())
}
