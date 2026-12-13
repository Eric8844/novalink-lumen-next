//! 把文件/文件夹扔进 Windows 回收站，而不是直接抹掉。
//! 用 Shell 的 SHFileOperationW：它和资源管理器右键「删除」是同一条路，
//! 用户后悔了还能从回收站里找回来。

use std::os::windows::ffi::OsStrExt;
use std::path::Path;

#[cfg(windows)]
mod imp {
    use super::*;
    use windows_sys::Win32::UI::Shell::{
        SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FO_DELETE,
        SHFILEOPSTRUCTW,
    };

    /// 路径必须以两个 NUL 结尾：SHFileOperation 用它判断列表结束。
    fn wide_list(path: &Path) -> Vec<u16> {
        let mut out: Vec<u16> = path.as_os_str().encode_wide().collect();
        out.push(0);
        out.push(0);
        out
    }

    pub fn to_recycle_bin(path: &Path) -> Result<(), String> {
        if !path.exists() {
            return Err("这个文件夹已经不在了。".into());
        }
        let mut from = wide_list(path);
        let mut op: SHFILEOPSTRUCTW = unsafe { std::mem::zeroed() };
        op.wFunc = FO_DELETE as u32;
        op.pFrom = from.as_mut_ptr();
        op.fFlags = (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI) as u16;
        let code = unsafe { SHFileOperationW(&mut op) };
        if code != 0 || op.fAnyOperationsAborted != 0 {
            return Err(format!(
                "没能把它放进回收站（代码 {code}）。关掉占用这个目录的程序再试。"
            ));
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;

    pub fn to_recycle_bin(path: &Path) -> Result<(), String> {
        std::fs::remove_dir_all(path).map_err(|e| format!("删不掉这个目录：{e}"))
    }
}

pub fn to_recycle_bin(path: &Path) -> Result<(), String> {
    imp::to_recycle_bin(path)
}
