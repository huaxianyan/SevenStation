#!/usr/bin/env python3
"""Checks that every file carrying the release version agrees with the requested one.

Run by the release workflow before anything is built, and usable locally:

    python .github/scripts/verify-release.py 0.5.26
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

# Files where the version is embedded in a build file rather than a JSON document.
PATTERN_CHECKS = (
    ("src/SevenStation.Core/SevenStation.Core.csproj", r"<Version>([^<]+)</Version>"),
    ("src/SevenStation.Control/Cargo.toml", r'(?m)^version\s*=\s*"([^"]+)"'),
    ("src/SevenStation.Desktop/Cargo.toml", r'(?m)^version\s*=\s*"([^"]+)"'),
    ("src/SevenStation.Android/app/build.gradle.kts", r'val androidVersion\s*=\s*"([^"]+)"'),
)

JSON_CHECKS = (
    "src/SevenStation.Control/tauri.conf.json",
    "src/SevenStation.Desktop/tauri.conf.json",
)


def main() -> int:
    if len(sys.argv) != 2:
        print("用法：verify-release.py <版本>", file=sys.stderr)
        return 2

    want = sys.argv[1].strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", want):
        print(f"版本号格式不对：{want}（要 x.y.z）", file=sys.stderr)
        return 2

    problems = []

    for rel, pattern in PATTERN_CHECKS:
        text = (ROOT / rel).read_text(encoding="utf-8")
        match = re.search(pattern, text)
        if not match:
            problems.append(f"{rel}：找不到版本号")
        elif match.group(1) != want:
            problems.append(f"{rel}：{match.group(1)}，应为 {want}")

    for rel in JSON_CHECKS:
        data = json.loads((ROOT / rel).read_text(encoding="utf-8"))
        got = str(data.get("version", ""))
        if got != want:
            problems.append(f"{rel}：{got}，应为 {want}")

    if not (ROOT / "docs/release-notes" / f"v{want}.md").exists():
        problems.append(f"缺少发布说明 docs/release-notes/v{want}.md")
    # 页面正文单独一份：它要过 40 行与文体门禁，完整文档可以写多长都行。
    if not (ROOT / "docs/release-notes" / f"v{want}.release.md").exists():
        problems.append(f"缺少页面正文 docs/release-notes/v{want}.release.md")

    if problems:
        print("版本号不一致：", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1

    print(f"版本 {want} 在六处一致，发布说明存在")
    return 0


if __name__ == "__main__":
    sys.exit(main())
