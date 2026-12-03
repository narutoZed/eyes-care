"""Build an offline Windows ZIP from a verified Electron release and the shared scenes.

python tools/package_windows.py x64 electron-vVERSION-win32-x64.zip output.zip
python tools/package_windows.py arm64 electron-vVERSION-win32-arm64.zip output.zip
"""

import argparse
import hashlib
import json
import shutil
import tempfile
import zipfile
from pathlib import Path


def build(arch, runtime_zip, destination):
    project = Path(__file__).resolve().parents[1]
    windows = project / "windows"
    config = json.loads((windows / "runtime.json").read_text(encoding="utf-8"))
    digest = hashlib.sha256()
    with runtime_zip.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b""):
            digest.update(chunk)
    if digest.hexdigest() != config["sha256"][arch]:
        raise ValueError(f"Expected Electron {config['version']} for Windows {arch}")

    manifest = json.loads((windows / "package.json").read_text(encoding="utf-8"))
    manifest["main"] = "windows/main.cjs"
    destination.parent.mkdir(parents=True, exist_ok=True)
    # Place the temporary output on the same filesystem so replacement is atomic.
    with tempfile.TemporaryDirectory(dir=destination.parent) as temp:
        staged = Path(temp) / "package.zip"
        with (
            zipfile.ZipFile(runtime_zip) as runtime,
            zipfile.ZipFile(
                staged, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=5
            ) as out,
        ):
            names = {"electron.exe": "望远.exe", "electron_wer.dll": "望远_wer.dll"}
            for item in runtime.infolist():
                if item.is_dir() or item.filename == "resources/default_app.asar":
                    continue
                name = names.get(item.filename, item.filename)
                with (
                    runtime.open(item) as src,
                    out.open("Wangyuan/" + name, "w") as dst,
                ):
                    shutil.copyfileobj(src, dst, 1 << 20)
            app = "Wangyuan/resources/app/"
            out.writestr(app + "package.json", json.dumps(manifest, ensure_ascii=False))
            for name in ("main.cjs", "clock.cjs", "preload.cjs", "desktop.cjs", "build-native.cjs", "icon.png"):
                out.write(windows / name, app + "windows/" + name)
            for path in sorted((windows / "native").iterdir()):
                if path.suffix in {".scr", ".cs", ".manifest"}:
                    out.write(path, app + "windows/native/" + path.name)
            for path in sorted((windows / "ui").iterdir()):
                if path.is_file():
                    out.write(path, app + "windows/ui/" + path.name)
            for path in sorted((project / "src").rglob("*")):
                if path.name == "植被采样-苹果.js":
                    continue
                if path.is_file() and path.suffix.lower() in {
                    ".html",
                    ".js",
                    ".jpg",
                    ".png",
                    ".webp",
                    ".mp4",
                    ".css",
                    ".txt",
                }:
                    out.write(path, app + path.relative_to(project).as_posix())
        staged.replace(destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("arch", choices=["x64", "arm64"])
    parser.add_argument("runtime_zip", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    build(args.arch, args.runtime_zip, args.destination)
