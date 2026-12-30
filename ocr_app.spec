# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec for Smart Document OCR Web App (single-file Windows executable)."""

from pathlib import Path
from PyInstaller.utils.hooks import collect_data_files, collect_submodules

PROJECT_DIR = Path(SPECPATH)

rapidocr_datas = [
    (src, dest)
    for src, dest in collect_data_files("rapidocr_onnxruntime")
    if not src.endswith(("ch_PP-OCRv4_det_infer.onnx", "ch_PP-OCRv4_rec_infer.onnx"))
]

datas = [
    (str(PROJECT_DIR / "app" / "static"), "app/static"),
    (str(PROJECT_DIR / "models"), "models"),
] + rapidocr_datas

hiddenimports = (
    collect_submodules("uvicorn")
    + collect_submodules("rapidocr_onnxruntime")
    + collect_submodules("pymupdf")
    + ["multipart", "python_multipart", "cv2", "onnxruntime", "PIL", "fitz", "pymupdf", "sqlite3"]
)

a = Analysis(
    [str(PROJECT_DIR / "run.py")],
    pathex=[str(PROJECT_DIR)],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["tkinter", "matplotlib", "scipy", "pandas", "sympy.testing"],
    noarchive=False,
    optimize=0,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name="OCR_App",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
