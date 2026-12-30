"""Unit and API integration tests for free OCR translation."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.core.translator import (
    TranslationError,
    detect_script_language,
    split_text_chunks,
    translate_text,
)
from app.main import app


def test_detect_script_and_chunking() -> None:
    assert detect_script_language("안녕하세요 테스트") == "ko"
    assert detect_script_language("こんにちはテスト") == "ja"
    assert detect_script_language("你好世界") == "zh-CN"
    assert detect_script_language("Hello World 123") == "en"

    text = "첫번째 줄입니다.\n두번째 줄입니다.\n세번째 줄입니다."
    chunks = split_text_chunks(text, max_chars=20)
    assert len(chunks) >= 2
    assert "".join(chunks) == text


def test_translate_google_primary_and_mymemory_fallback() -> None:
    def mock_google_ok(url: str):
        assert "translate.googleapis.com" in url
        return [[["Hello world", "안녕하세요", None, None, 3]], None, "ko"]

    res1 = translate_text("안녕하세요", "auto", "en", http_get_json=mock_google_ok)
    assert res1["translated_text"] == "Hello world"
    assert res1["detected_source"] == "ko"
    assert res1["provider"] == "google_free"

    def mock_fallback_only(url: str):
        if "translate.googleapis.com" in url:
            raise RuntimeError("primary blocked")
        assert "api.mymemory.translated.net" in url
        assert "langpair=ko%7Cen" in url
        return {"responseStatus": 200, "responseData": {"translatedText": "Hello fallback"}}

    res2 = translate_text("안녕하세요", "auto", "en", http_get_json=mock_fallback_only)
    assert res2["translated_text"] == "Hello fallback"
    assert res2["detected_source"] == "ko"
    assert res2["provider"] == "mymemory_free"


def test_translate_raises_when_all_providers_fail() -> None:
    def mock_fail(_: str):
        raise RuntimeError("network offline")

    try:
        translate_text("테스트", "ko", "en", http_get_json=mock_fail)
        raise AssertionError("Expected TranslationError")
    except TranslationError as exc:
        assert "인터넷 연결" in str(exc)


def test_translate_api_endpoint_uses_monkeypatched_service(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.api.routes.translate_text",
        lambda text, source_lang, target_lang: {
            "translated_text": f"[{target_lang}] {text}",
            "detected_source": "ko",
            "target_lang": target_lang,
            "provider": "google_free",
        },
    )
    with TestClient(app) as client:
        res = client.post(
            "/api/translate",
            json={"text": "거래명세서", "source_lang": "auto", "target_lang": "en"},
        )
        assert res.status_code == 200
        data = res.json()
        assert data["translated_text"] == "[en] 거래명세서"
        assert data["detected_source"] == "ko"
