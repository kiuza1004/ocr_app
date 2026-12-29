"""Resource path resolution compatible with source execution and PyInstaller bundles."""

from pathlib import Path
import sys


def get_base_dir() -> Path:
    """Return the root directory containing bundled assets (`app/`, `models/`)."""
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)
    return Path(__file__).resolve().parent.parent.parent


def get_models_dir() -> Path:
    """Return the directory storing ONNX OCR models and character dictionaries."""
    return get_base_dir() / "models"


def get_static_dir() -> Path:
    """Return the directory storing frontend static assets."""
    return get_base_dir() / "app" / "static"
