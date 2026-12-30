"""Free zero-cost translation client with Google GTX primary and MyMemory fallback."""

from __future__ import annotations

import json
import re
import urllib.error
import urllib.parse
import urllib.request
from typing import Callable, Dict, List, Optional, Tuple

SUPPORTED_LANGUAGES: Dict[str, str] = {
    "auto": "자동 감지",
    "ko": "한국어",
    "en": "영어",
    "ja": "일본어",
    "zh-CN": "중국어(간체)",
    "zh-TW": "중국어(번체)",
    "vi": "베트남어",
    "es": "스페인어",
    "fr": "프랑스어",
    "de": "독일어",
}

TARGET_LANGUAGES: Dict[str, str] = {
    k: v for k, v in SUPPORTED_LANGUAGES.items() if k != "auto"
}

MAX_TRANSLATE_CHARS = 10000


class TranslationError(RuntimeError):
    """Raised when translation fails across all free providers."""


def detect_script_language(text: str) -> str:
    """Heuristically guess primary language code from Unicode script ranges."""
    if re.search(r"[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]", text):
        return "ko"
    if re.search(r"[\u3040-\u309f\u30a0-\u30ff]", text):
        return "ja"
    if re.search(r"[\u4e00-\u9fff]", text):
        return "zh-CN"
    return "en"


def split_text_chunks(text: str, max_chars: int = 1200) -> List[str]:
    """Split text into chunks preserving line breaks without exceeding `max_chars`."""
    if len(text) <= max_chars:
        return [text]

    chunks: List[str] = []
    current_lines: List[str] = []
    current_len = 0

    for line in text.splitlines(keepends=True):
        if len(line) > max_chars:
            if current_lines:
                chunks.append("".join(current_lines))
                current_lines = []
                current_len = 0
            for start in range(0, len(line), max_chars):
                chunks.append(line[start : start + max_chars])
            continue

        if current_len + len(line) > max_chars and current_lines:
            chunks.append("".join(current_lines))
            current_lines = [line]
            current_len = len(line)
        else:
            current_lines.append(line)
            current_len += len(line)

    if current_lines:
        chunks.append("".join(current_lines))
    return chunks


def _default_http_get_json(url: str, timeout: float = 12.0) -> object:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0",
            "Accept": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _translate_via_google_gtx(
    text: str,
    source_lang: str,
    target_lang: str,
    http_get_json: Callable[[str], object],
) -> Tuple[str, str]:
    chunks = split_text_chunks(text, max_chars=1200)
    translated_parts: List[str] = []
    detected_lang = source_lang

    for chunk in chunks:
        if not chunk.strip():
            translated_parts.append(chunk)
            continue
        params = urllib.parse.urlencode(
            {
                "client": "gtx",
                "sl": source_lang,
                "tl": target_lang,
                "dt": "t",
                "q": chunk,
            }
        )
        url = f"https://translate.googleapis.com/translate_a/single?{params}"
        data = http_get_json(url)
        if not isinstance(data, list) or not data or not isinstance(data[0], list):
            raise TranslationError("Google 번역 응답 형식이 올바르지 않습니다.")

        piece = "".join(
            str(seg[0]) for seg in data[0] if isinstance(seg, list) and seg and seg[0] is not None
        )
        translated_parts.append(piece)
        if source_lang == "auto" and len(data) > 2 and isinstance(data[2], str) and data[2]:
            detected_lang = data[2]

    return "".join(translated_parts), detected_lang


def _translate_via_mymemory(
    text: str,
    source_lang: str,
    target_lang: str,
    http_get_json: Callable[[str], object],
) -> Tuple[str, str]:
    resolved_src = detect_script_language(text) if source_lang == "auto" else source_lang
    if resolved_src == target_lang:
        return text, resolved_src

    chunks = split_text_chunks(text, max_chars=400)
    translated_parts: List[str] = []

    for chunk in chunks:
        if not chunk.strip():
            translated_parts.append(chunk)
            continue
        params = urllib.parse.urlencode(
            {
                "q": chunk,
                "langpair": f"{resolved_src}|{target_lang}",
            }
        )
        url = f"https://api.mymemory.translated.net/get?{params}"
        data = http_get_json(url)
        if not isinstance(data, dict) or data.get("responseStatus") != 200:
            raise TranslationError("MyMemory 번역 요청이 실패했습니다.")
        resp_data = data.get("responseData") or {}
        translated = resp_data.get("translatedText")
        if not isinstance(translated, str):
            raise TranslationError("MyMemory 응답에 번역 텍스트가 없습니다.")
        translated_parts.append(translated)

    return "".join(translated_parts), resolved_src


def translate_text(
    text: str,
    source_lang: str = "auto",
    target_lang: str = "en",
    http_get_json: Optional[Callable[[str], object]] = None,
) -> Dict[str, str]:
    """Translate text using free endpoints with automatic provider fallback."""
    cleaned = (text or "").strip()
    if not cleaned:
        raise ValueError("번역할 텍스트가 비어 있습니다.")
    if len(cleaned) > MAX_TRANSLATE_CHARS:
        raise ValueError(f"한 번에 번역할 수 있는 최대 길이({MAX_TRANSLATE_CHARS}자)를 초과했습니다.")
    if source_lang not in SUPPORTED_LANGUAGES:
        raise ValueError(f"지원하지 않는 원본 언어입니다: {source_lang}")
    if target_lang not in TARGET_LANGUAGES:
        raise ValueError(f"지원하지 않는 번역 대상 언어입니다: {target_lang}")

    if source_lang != "auto" and source_lang == target_lang:
        return {
            "translated_text": text,
            "detected_source": source_lang,
            "target_lang": target_lang,
            "provider": "none",
        }

    fetcher = http_get_json or _default_http_get_json
    errors: List[str] = []

    try:
        translated, detected = _translate_via_google_gtx(text, source_lang, target_lang, fetcher)
        return {
            "translated_text": translated,
            "detected_source": detected,
            "target_lang": target_lang,
            "provider": "google_free",
        }
    except Exception as exc:
        errors.append(f"primary: {exc}")

    try:
        translated, detected = _translate_via_mymemory(text, source_lang, target_lang, fetcher)
        return {
            "translated_text": translated,
            "detected_source": detected,
            "target_lang": target_lang,
            "provider": "mymemory_free",
        }
    except Exception as exc:
        errors.append(f"fallback: {exc}")

    raise TranslationError(
        "무료 번역 서버에 연결할 수 없습니다. 인터넷 연결 상태를 확인한 뒤 다시 시도해 주세요. "
        f"({'; '.join(errors)})"
    )
