"""Publish the source and assets for the current classroom to a review ZIP."""

import argparse
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist"
MANIFEST = "SHA256SUMS.txt"
FILES = (
    "index.html", "settings.html", "serve.py", "classroom_speech.py",
    "start.bat", "README.md", "投稿提交说明.md", "requirements-interactive.txt",
    "local-avatars/metaperson-sample.glb", "local-avatars/metaperson-male.glb",
    "local-avatars/MetaPerson-NOTICE.txt",
    "docs/虚拟教师_3D资源生成_技术方案设计.docx",
    "docs/01_教学理念与设计依据.md",
    "docs/02_系统架构与技术选型.md",
    "docs/03_TBIR教学行为中间表示规范.md",
    "docs/04_运行与演示指南.md",
    "docs/06_论文写作与实验设计.md",
    "docs/07_实验材料_光的反射.md",
    "docs/08_回归测试清单.md",
    "docs/10_论文材料_理论映射与写作提纲.md",
)
DIRECTORIES = {
    "src": {".js"},
    "styles": {".css"},
    "vendor": {".js", ".txt"},
    "tools": {".py", ".mjs", ".ps1"},
    "docs/images": {".png", ".gif"},
}


def submission_files():
    files = {ROOT / name for name in FILES}
    for track in ("classroom-voice", "water-lesson"):
        for voice in ("gentle", "calm", "en-female", "en-male"):
            for extension in (".json", ".wav"):
                files.add(ROOT / "audio" / "teacher" / f"{track}-{voice}{extension}")
    for extension in (".json", ".wav"):
        files.add(ROOT / "audio" / "teacher" / f"condensation{extension}")
    for folder, extensions in DIRECTORIES.items():
        files.update(path for path in (ROOT / folder).rglob("*")
                     if path.is_file() and path.suffix in extensions)
    for path in sorted(files):
        if not path.is_file():
            raise FileNotFoundError(path)
        if not path.resolve().is_relative_to(ROOT):
            raise ValueError(f"Submission file outside the project: {path}")
        yield path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--date", type=date.fromisoformat,
                        default=datetime.now(timezone(timedelta(hours=8))).date())
    args = parser.parse_args()
    OUT.mkdir(exist_ok=True)
    destination = OUT / f"虚拟教师_投稿提交版_{args.date.isoformat()}.zip"
    manifest = []
    with TemporaryDirectory(dir=OUT) as temp:
        candidate = Path(temp) / destination.name
        with ZipFile(candidate, "w", ZIP_DEFLATED) as archive:
            for path in submission_files():
                name = path.relative_to(ROOT).as_posix()
                content = path.read_bytes()
                archive.writestr(name, content)
                manifest.append(f"{sha256(content).hexdigest()}  {name}\n")
            archive.writestr(MANIFEST, "".join(manifest).encode("utf-8"))
        with ZipFile(candidate) as archive:
            damaged = archive.testzip()
            if damaged:
                raise ValueError(f"ZIP integrity check failed: {damaged}")
        candidate.replace(destination)
    print(f"{len(manifest) + 1} files, {destination.stat().st_size:,} bytes: {destination}")


if __name__ == "__main__":
    main()
