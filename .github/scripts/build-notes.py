#!/usr/bin/env python3
"""Appends the build information table to a version's release notes.

    python .github/scripts/build-notes.py <版本> > release-notes.md

Reads the packages from dist/ and the commit from GITHUB_SHA (falls back to `git rev-parse HEAD`),
so the table always describes the artifacts that are about to be published.
"""
import hashlib
import os
import subprocess
import sys
from pathlib import Path

DIST = Path("dist")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def size_mb(path: Path) -> str:
    return f"{path.stat().st_size / (1024 * 1024):.1f} MB"


def commit() -> str:
    from_env = os.environ.get("GITHUB_SHA", "").strip()
    if from_env:
        return from_env
    return subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()


def main() -> int:
    # The console code page on Windows is not UTF-8; the notes are always UTF-8.
    sys.stdout.reconfigure(encoding="utf-8")

    if len(sys.argv) != 2:
        print("用法：build-notes.py <版本>", file=sys.stderr)
        return 2
    version = sys.argv[1].strip()

    products = [
        ("Seven Station Core 产物", f"SevenStationCore-Setup-{version}.exe"),
        ("Seven Station 客户端产物", f"SevenStation-Setup-{version}.exe"),
        ("Android 客户端产物", f"SevenStation-Android-{version}.apk"),
    ]

    missing = [name for _, name in products if not (DIST / name).exists()]
    if missing:
        print("dist 里缺产物：" + "、".join(missing), file=sys.stderr)
        return 1

    notes = Path(f"docs/release-notes/v{version}.release.md")
    if not notes.exists():
        print(f"缺少页面正文 {notes}", file=sys.stderr)
        return 1

    print(notes.read_text(encoding="utf-8").rstrip())
    print()
    print("## 构建信息")
    print()
    print("| 项 | 值 |")
    print("| --- | --- |")
    print(f"| 版本 | `{version}` |")
    print("| 平台 | `Windows` x64 与 `Android` arm64 |")
    print("| 运行时 | `.NET 10`（Seven Station Core 自包含）、WebView2（客户端）、Android 17 及以上 |")
    print(
        "| 安装形态 | 两个 setup.exe，MSI 作 payload：Seven Station Core 注册服务 "
        "`SevenStationCore`（系统账户、开机自启）并带 Seven Station Control；客户端装开始菜单与桌面快捷方式；"
        "Android 一个 APK |"
    )
    print("| 数据目录 | `%ProgramData%\\SevenStation.Core` 与 `%LOCALAPPDATA%\\SevenStation`（卸载保留） |")
    print(f"| 源码提交 | `{commit()}` |")
    for label, name in products:
        path = DIST / name
        print(f"| {label} | `{name}`（{size_mb(path)}） |")
        print(f"| {label} SHA-256 | `{sha256(path)}` |")

    return 0


if __name__ == "__main__":
    sys.exit(main())
