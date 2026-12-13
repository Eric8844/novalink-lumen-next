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

/// 打开一个目录时给 explorer 的参数：带引号的路径。
///
/// 引号必须自己写进字符串。路径里常有空格（安装目录就叫 `NovaLink Lumen Next`），
/// 交给 `Command` 自动加引号时 explorer 只认到空格前那一截，找不到就回落到「文档」。
pub fn open_arg(path: &Path) -> String {
    format!("\"{}\"", path.to_string_lossy())
}

/// 在目录里选中一个文件时给 explorer 的参数：`/select,"path"`。
pub fn select_arg(path: &Path) -> String {
    format!("/select,\"{}\"", path.to_string_lossy())
}

/// 用资源管理器打开一个目录（不存在就建出来）。
pub fn open_folder(dir: &Path) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|_| "这个目录建不出来，检查一下读写权限。".to_string())?;
    spawn_explorer(&open_arg(dir))
}

pub(crate) fn spawn_explorer(arg: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt as _;
        let mut cmd = std::process::Command::new("explorer");
        cmd.raw_arg(arg);
        cmd.spawn()
            .map(|_| ())
            .map_err(|e| format!("资源管理器没能打开，稍等一下再试一次：{e}"))
    }
    #[cfg(not(windows))]
    {
        let _ = arg;
        Err("这个平台没有资源管理器。".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folders_keep_their_spaces() {
        let dir = std::env::temp_dir().join("NovaLink Lumen Next").join("mods");
        let arg = open_arg(&dir);
        assert!(arg.starts_with('"') && arg.ends_with('"'), "目录参数必须自带引号：{arg}");
        assert!(arg.contains("NovaLink Lumen Next"), "空格不能被当成参数分隔：{arg}");
    }

    #[test]
    fn files_are_selected_with_a_quoted_path() {
        let file = std::env::temp_dir().join("a b").join("x.jar");
        let arg = select_arg(&file);
        assert!(
            arg.starts_with("/select,\"") && arg.ends_with('"'),
            "选文件的参数要形如 /select,\"path\"：{arg}"
        );
    }
}
