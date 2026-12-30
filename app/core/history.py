"""Local SQLite recognition history storage for desktop / local FastAPI execution."""

from __future__ import annotations

import os
import sqlite3
import threading
from datetime import datetime
from pathlib import Path
from typing import Dict, List, Optional

_DB_LOCK = threading.Lock()
MAX_HISTORY_ROWS = 100


def get_history_db_path() -> Path:
    """Return writable SQLite DB path in the user's home data directory."""
    env_override = os.environ.get("OCR_APP_HISTORY_DB")
    if env_override:
        p = Path(env_override)
        p.parent.mkdir(parents=True, exist_ok=True)
        return p
    base = Path.home() / ".smart_ocr_app"
    base.mkdir(parents=True, exist_ok=True)
    return base / "history.db"


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(get_history_db_path()), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS ocr_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created_at TEXT NOT NULL,
            ocr_lang TEXT NOT NULL,
            text TEXT NOT NULL,
            translated_text TEXT NOT NULL DEFAULT '',
            target_lang TEXT NOT NULL DEFAULT '',
            avg_confidence REAL NOT NULL DEFAULT 0.0,
            thumbnail_url TEXT NOT NULL DEFAULT ''
        )
        """
    )
    conn.commit()
    return conn


def add_history_entry(
    *,
    ocr_lang: str,
    text: str,
    translated_text: str = "",
    target_lang: str = "",
    avg_confidence: float = 0.0,
    thumbnail_url: str = "",
) -> Dict[str, object]:
    """Insert a scan entry and trim older entries beyond `MAX_HISTORY_ROWS`."""
    created_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                """
                INSERT INTO ocr_history (
                    created_at, ocr_lang, text, translated_text, target_lang, avg_confidence, thumbnail_url
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    created_at,
                    ocr_lang,
                    text,
                    translated_text,
                    target_lang,
                    float(avg_confidence),
                    thumbnail_url,
                ),
            )
            new_id = int(cur.lastrowid)
            conn.execute(
                """
                DELETE FROM ocr_history
                WHERE id NOT IN (
                    SELECT id FROM ocr_history ORDER BY id DESC LIMIT ?
                )
                """,
                (MAX_HISTORY_ROWS,),
            )
            conn.commit()
        finally:
            conn.close()

    return {
        "id": new_id,
        "created_at": created_at,
        "ocr_lang": ocr_lang,
        "text": text,
        "translated_text": translated_text,
        "target_lang": target_lang,
        "avg_confidence": float(avg_confidence),
        "thumbnail_url": thumbnail_url,
    }


def list_history(query: str = "", limit: int = 50) -> List[Dict[str, object]]:
    """List saved OCR history entries filtered by optional substring search."""
    q = (query or "").strip()
    lim = max(1, min(MAX_HISTORY_ROWS, int(limit)))
    with _DB_LOCK:
        conn = _connect()
        try:
            if q:
                like = f"%{q}%"
                rows = conn.execute(
                    """
                    SELECT * FROM ocr_history
                    WHERE text LIKE ? OR translated_text LIKE ?
                    ORDER BY id DESC LIMIT ?
                    """,
                    (like, like, lim),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM ocr_history ORDER BY id DESC LIMIT ?",
                    (lim,),
                ).fetchall()
        finally:
            conn.close()

    return [dict(r) for r in rows]


def delete_history_entry(entry_id: int) -> bool:
    """Delete a single history entry by ID."""
    with _DB_LOCK:
        conn = _connect()
        try:
            cur = conn.execute("DELETE FROM ocr_history WHERE id = ?", (entry_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


def clear_history() -> None:
    """Remove all saved history entries."""
    with _DB_LOCK:
        conn = _connect()
        try:
            conn.execute("DELETE FROM ocr_history")
            conn.commit()
        finally:
            conn.close()
