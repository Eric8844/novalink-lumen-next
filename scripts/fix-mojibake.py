#!/usr/bin/env python3
"""把被当成 GBK 读坏的 UTF-8 文件还原（UTF-8 文本按 GBK 解码后的样子）。

思路：当前字符串 → 按 GBK 编回字节 → 再按 UTF-8 解码。能还原就还原，不能就跳过。
"""
import codecs
import pathlib
import sys

ROOTS = [
    "examples/plugins",
    "plugins",
    "EXTENSIONS.md",
    "PLUGIN_SPEC.md",
]
SUFFIX = {".js", ".css", ".md", ".ts", ".html", ".json", ".toml"}
SUSPECT = set("锛鑷鐣涓鏄杩绠銆鈥")

def looks_broken(text: str) -> bool:
    hits = sum(1 for ch in text if ch in SUSPECT)
    return hits >= 3

def files() -> list:
    out = []
    for root in ROOTS:
        p = pathlib.Path(root)
        if p.is_file():
            out.append(p)
        elif p.is_dir():
            out.extend([f for f in p.rglob("*") if f.is_file() and f.suffix in SUFFIX])
    return out

def main() -> int:
    fixed = 0
    for path in files():
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            print(f"skip (not utf-8): {path}")
            continue
        if not looks_broken(text):
            continue
        try:
            restored = text.encode("gbk").decode("utf-8")
        except (UnicodeEncodeError, UnicodeDecodeError) as e:
            print(f"skip (cannot round-trip): {path} — {e}")
            continue
        path.write_text(restored, encoding="utf-8", newline="\n")
        fixed += 1
        print(f"fixed {path}")
    print(f"done, fixed {fixed}")
    return 0

if __name__ == "__main__":
    sys.exit(main())
