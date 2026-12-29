"""Build standalone Windows executable (`dist/OCR_App.exe`) using PyInstaller."""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> int:
    for folder in ("build", "dist"):
        target = ROOT / folder
        if target.exists():
            shutil.rmtree(target)

    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        str(ROOT / "ocr_app.spec"),
    ]
    print("Running:", " ".join(cmd))
    res = subprocess.run(cmd, cwd=str(ROOT))
    if res.returncode != 0:
        return res.returncode

    exe_path = ROOT / "dist" / "OCR_App.exe"
    if not exe_path.exists():
        print("Error: expected executable was not generated:", exe_path)
        return 1

    size_mb = exe_path.stat().st_size / (1024 * 1024)
    print(f"Build succeeded: {exe_path} ({size_mb:.1f} MB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
