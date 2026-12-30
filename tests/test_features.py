"""Tests for v2.0.0 features: multilingual OCR, PDF render/searchable PDF, structured extraction, history."""

from __future__ import annotations

import io
from pathlib import Path

import fitz
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from app.core.pdf_tools import build_searchable_pdf, render_pdf_pages
from app.core.structured import extract_structured
from app.main import app


def _render_text_image_bytes(lines: list[str], font_path: str = "C:/Windows/Fonts/malgun.ttf") -> bytes:
    img = Image.new("RGB", (960, 420), (250, 250, 250))
    draw = ImageDraw.Draw(img)
    font = ImageFont.truetype(font_path, 32) if Path(font_path).exists() else ImageFont.load_default()
    y = 50
    for ln in lines:
        draw.text((40, y), ln, fill=(20, 20, 20), font=font)
        y += 75
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_multilingual_ocr_languages_via_api() -> None:
    en_img = _render_text_image_bytes(
        ["Monthly Invoice #2026-09", "Total Amount: $1,250.00"],
        font_path="C:/Windows/Fonts/arial.ttf",
    )
    with TestClient(app) as client:
        res_en = client.post(
            "/api/ocr",
            files={"file": ("en.png", en_img, "image/png")},
            data={"ocr_lang": "en", "mode": "original", "auto_deskew": "false"},
        )
        assert res_en.status_code == 200
        data_en = res_en.json()
        assert data_en["stats"]["ocr_lang"] == "en"
        assert "Invoice" in data_en["text"]
        assert "1,250" in data_en["text"]

    # Japanese font check (Yu Gothic or Meiryo on Windows)
    jp_font = next(
        (p for p in ("C:/Windows/Fonts/msgothic.ttc", "C:/Windows/Fonts/YuGothM.ttc", "C:/Windows/Fonts/meiryo.ttc") if Path(p).exists()),
        None,
    )
    if jp_font:
        ja_img = _render_text_image_bytes(["本日のランチメニュー", "ラーメン 950円"], font_path=jp_font)
        with TestClient(app) as client:
            res_ja = client.post(
                "/api/ocr",
                files={"file": ("ja.png", ja_img, "image/png")},
                data={"ocr_lang": "ja", "mode": "original", "auto_deskew": "false"},
            )
            assert res_ja.status_code == 200
            assert res_ja.json()["stats"]["ocr_lang"] == "ja"
            assert len(res_ja.json()["text"]) > 2


def test_pdf_render_and_searchable_pdf_roundtrip() -> None:
    doc = fitz.open()
    for idx in (1, 2):
        page = doc.new_page(width=595, height=400)
        page.insert_text(fitz.Point(60, 120), f"PDF OCR Page {idx} - SmartOffice 2026", fontsize=24)
    pdf_bytes = doc.tobytes()
    doc.close()

    with TestClient(app) as client:
        render_res = client.post(
            "/api/pdf/render",
            files={"file": ("sample.pdf", pdf_bytes, "application/pdf")},
            data={"max_pages": "5", "dpi": "120"},
        )
        assert render_res.status_code == 200
        rendered = render_res.json()
        assert rendered["total_pages"] == 2
        assert rendered["rendered_pages"] == 2
        p1 = rendered["pages"][0]

        export_res = client.post(
            "/api/export-pdf",
            json={
                "pages": [
                    {
                        "image_data_url": p1["image_data_url"],
                        "width": p1["width"],
                        "height": p1["height"],
                        "ocr_lang": "ko",
                        "blocks": [
                            {
                                "box": [[50, 80], [450, 80], [450, 130], [50, 130]],
                                "text": "스마트오피스 검색가능 PDF 테스트",
                            }
                        ],
                    }
                ]
            },
        )
        assert export_res.status_code == 200
        assert export_res.headers["content-type"].startswith("application/pdf")
        out_doc = fitz.open(stream=export_res.content, filetype="pdf")
        extracted = out_doc[0].get_text("text")
        out_doc.close()
        assert "스마트오피스" in extracted


def test_structured_extraction_table_receipt_card() -> None:
    blocks = [
        {"box": [[20, 20], [120, 20], [120, 50], [20, 50]], "text": "품목"},
        {"box": [[220, 20], [300, 20], [300, 50], [220, 50]], "text": "수량"},
        {"box": [[380, 20], [480, 20], [480, 50], [380, 50]], "text": "금액"},
        {"box": [[20, 75], [150, 75], [150, 105], [20, 105]], "text": "A4용지"},
        {"box": [[230, 75], [270, 75], [270, 105], [230, 105]], "text": "2"},
        {"box": [[380, 75], [480, 75], [480, 105], [380, 105]], "text": "19,800원"},
    ]
    tbl = extract_structured("table", "", blocks)
    assert tbl["col_count"] == 3
    assert tbl["rows"][0] == ["품목", "수량", "금액"]
    assert tbl["rows"][1] == ["A4용지", "2", "19,800원"]
    assert "A4용지,2" in tbl["csv_text"]

    receipt_txt = "상호명: (주)스마트오피스\n사업자번호: 123-45-67890\n2026-12-30 14:20\n합계금액: 48,500원"
    rec = extract_structured("receipt", receipt_txt)
    fields_map = {f["label"]: f["value"] for f in rec["fields"]}
    assert "스마트오피스" in fields_map["상호명"]
    assert fields_map["사업자번호"] == "123-45-67890"
    assert fields_map["합계금액"] == "48,500원"

    card_txt = "(주)스마트오피스\n홍길동 팀장\n010-9876-5432\nhong@smartoffice.kr\n서울특별시 강남구 테헤란로 152"
    card = extract_structured("card", card_txt)
    card_map = {f["label"]: f["value"] for f in card["fields"]}
    assert card_map["휴대전화"] == "010-9876-5432"
    assert card_map["이메일"] == "hong@smartoffice.kr"


def test_history_crud_api(tmp_path, monkeypatch) -> None:
    db_file = tmp_path / "test_history.db"
    monkeypatch.setenv("OCR_APP_HISTORY_DB", str(db_file))

    with TestClient(app) as client:
        clear_res = client.delete("/api/history")
        assert clear_res.status_code == 200

        add_res = client.post(
            "/api/history",
            json={
                "ocr_lang": "ko",
                "text": "테스트 히스토리 문서 2026",
                "translated_text": "Test history document 2026",
                "target_lang": "en",
                "avg_confidence": 0.96,
            },
        )
        assert add_res.status_code == 200
        item_id = add_res.json()["item"]["id"]

        list_res = client.get("/api/history?q=히스토리")
        assert list_res.status_code == 200
        assert len(list_res.json()["items"]) == 1

        del_res = client.delete(f"/api/history/{item_id}")
        assert del_res.status_code == 200
        assert client.get("/api/history").json()["items"] == []
