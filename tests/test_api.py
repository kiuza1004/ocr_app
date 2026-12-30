"""FastAPI integration tests for web UI serving, corner detection, preview, and OCR."""

from __future__ import annotations

import json

from fastapi.testclient import TestClient

from app.main import app
from tests.test_preprocess import _render_sample_document_bytes, _simulate_camera_photo_bytes


def test_web_ui_and_health_endpoints() -> None:
    with TestClient(app) as client:
        index_res = client.get("/")
        assert index_res.status_code == 200
        assert "스마트 문서 OCR" in index_res.text

        js_res = client.get("/static/app.js")
        assert js_res.status_code == 200

        health_res = client.get("/api/health")
        assert health_res.status_code == 200
        data = health_res.json()
        assert data["status"] == "ok"
        assert data["version"] == "2.0.0"
        assert set(["ko", "en", "ja", "zh"]).issubset(set(data["supported_ocr_langs"]))
        assert data["models_ready"] is True


def test_detect_corners_preview_and_ocr_flow() -> None:
    clean_bytes = _render_sample_document_bytes()
    cam_bytes = _simulate_camera_photo_bytes(clean_bytes)

    with TestClient(app) as client:
        corner_res = client.post(
            "/api/detect-corners",
            files={"file": ("cam.jpg", cam_bytes, "image/jpeg")},
        )
        assert corner_res.status_code == 200
        corner_data = corner_res.json()
        assert corner_data["detected"] is True
        assert len(corner_data["corners"]) == 4
        assert corner_data["normalized_image"].startswith("data:image/jpeg;base64,")

        corners_str = json.dumps(corner_data["corners"])

        preview_res = client.post(
            "/api/preview",
            files={"file": ("cam.jpg", cam_bytes, "image/jpeg")},
            data={
                "corners_json": corners_str,
                "rotate_deg": "0",
                "mode": "auto_scan",
                "auto_deskew": "true",
            },
        )
        assert preview_res.status_code == 200
        prev_data = preview_res.json()
        assert prev_data["processed_image"].startswith("data:image/jpeg;base64,")
        assert prev_data["width"] > 400 and prev_data["height"] > 300

        ocr_res = client.post(
            "/api/ocr",
            files={"file": ("cam.jpg", cam_bytes, "image/jpeg")},
            data={
                "corners_json": corners_str,
                "rotate_deg": "0",
                "mode": "auto_scan",
                "auto_deskew": "true",
            },
        )
        assert ocr_res.status_code == 200
        ocr_data = ocr_res.json()
        assert "스마트오피스" in ocr_data["text"]
        assert "48,500원" in ocr_data["text"]
        assert ocr_data["stats"]["block_count"] >= 5
        assert ocr_data["stats"]["avg_confidence"] >= 0.85
        assert len(ocr_data["blocks"]) == ocr_data["stats"]["block_count"]


def test_invalid_inputs_return_clear_400_errors() -> None:
    with TestClient(app) as client:
        bad_file = client.post(
            "/api/detect-corners",
            files={"file": ("bad.txt", b"not an image", "text/plain")},
        )
        assert bad_file.status_code == 400

        clean_bytes = _render_sample_document_bytes()
        bad_mode = client.post(
            "/api/ocr",
            files={"file": ("doc.png", clean_bytes, "image/png")},
            data={"mode": "unknown_mode"},
        )
        assert bad_mode.status_code == 400

        bad_corners = client.post(
            "/api/preview",
            files={"file": ("doc.png", clean_bytes, "image/png")},
            data={"corners_json": "[[0,0],[1,1]]"},
        )
        assert bad_corners.status_code == 400

        bad_translate = client.post(
            "/api/translate",
            json={"text": "   ", "source_lang": "auto", "target_lang": "en"},
        )
        assert bad_translate.status_code == 400

        bad_lang = client.post(
            "/api/translate",
            json={"text": "안녕하세요", "source_lang": "auto", "target_lang": "invalid"},
        )
        assert bad_lang.status_code == 400
