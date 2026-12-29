"""Unit and accuracy tests for document preprocessing and Korean+English OCR."""

from __future__ import annotations

import io
import math
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from app.core.ocr_engine import OCREngine
from app.core.preprocess import (
    compute_sharpness_score,
    decode_image_bytes,
    deskew_image,
    detect_document_corners,
    enhance_document,
    preprocess_pipeline,
    warp_perspective,
)


def _load_korean_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    font_path = Path("C:/Windows/Fonts/malgunbd.ttf" if bold else "C:/Windows/Fonts/malgun.ttf")
    if font_path.exists():
        return ImageFont.truetype(str(font_path), size)
    return ImageFont.load_default()


def _render_sample_document_bytes() -> bytes:
    img = Image.new("RGB", (1100, 700), (250, 250, 248))
    draw = ImageDraw.Draw(img)
    font_lg = _load_korean_font(36, bold=True)
    font_md = _load_korean_font(26, bold=False)

    lines = [
        (font_lg, "거래명세서 및 영수증 (OCR 테스트)"),
        (font_md, "상호명: (주)스마트오피스 / SmartOffice Inc."),
        (font_md, "사업자번호: 123-45-67890   전화: 02-1234-5678"),
        (font_md, "품목1: A4 복사용지 80g (2,500매)    19,800원"),
        (font_md, "품목2: 무선 프리젠터 Logitech R400   28,700원"),
        (font_md, "합계금액: 48,500원 (부가세 포함)"),
        (font_md, "이메일: support@smartoffice.kr"),
    ]
    y = 60
    for font, text in lines:
        draw.text((55, y), text, fill=(20, 20, 25), font=font)
        y += 82

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _simulate_camera_photo_bytes(clean_png: bytes) -> bytes:
    """Create a realistic camera photo with perspective skew, dark desk, uneven shadow, and mild blur."""
    doc = decode_image_bytes(clean_png)
    dh, dw = doc.shape[:2]

    canvas_h, canvas_w = 1050, 1450
    bg = np.full((canvas_h, canvas_w, 3), (45, 50, 58), dtype=np.uint8)

    src = np.array([[0, 0], [dw - 1, 0], [dw - 1, dh - 1], [0, dh - 1]], dtype=np.float32)
    dst = np.array([[180, 110], [1260, 155], [1310, 910], [135, 875]], dtype=np.float32)
    mat = cv2.getPerspectiveTransform(src, dst)
    warped = cv2.warpPerspective(doc, mat, (canvas_w, canvas_h))

    mask = np.zeros((canvas_h, canvas_w), dtype=np.uint8)
    cv2.fillConvexPoly(mask, dst.astype(np.int32), 255)
    mask_3 = cv2.cvtColor(mask, cv2.COLOR_GRAY2BGR) > 0
    composed = np.where(mask_3, warped, bg)

    # Apply uneven directional lighting shadow across the paper
    xs = np.linspace(0.55, 1.05, canvas_w, dtype=np.float32)[None, :]
    ys = np.linspace(0.75, 1.0, canvas_h, dtype=np.float32)[:, None]
    illum = (xs * ys)[:, :, None]
    shaded = np.clip(composed.astype(np.float32) * illum, 0, 255).astype(np.uint8)

    blurred = cv2.GaussianBlur(shaded, (3, 3), 0.7)
    ok, jpg = cv2.imencode(".jpg", blurred, [cv2.IMWRITE_JPEG_QUALITY, 85])
    assert ok
    return jpg.tobytes()


def test_corner_detection_and_perspective_recovery() -> None:
    clean_bytes = _render_sample_document_bytes()
    cam_bytes = _simulate_camera_photo_bytes(clean_bytes)
    cam_img = decode_image_bytes(cam_bytes)

    corner_info = detect_document_corners(cam_img)
    assert corner_info["detected"] is True
    corners = corner_info["corners"]
    assert len(corners) == 4

    warped = warp_perspective(cam_img, corners)
    assert warped.shape[1] > 700 and warped.shape[0] > 450


def test_deskew_corrects_tilted_text() -> None:
    clean_bytes = _render_sample_document_bytes()
    img = decode_image_bytes(clean_bytes)
    h, w = img.shape[:2]
    mat = cv2.getRotationMatrix2D((w / 2.0, h / 2.0), 4.5, 1.0)
    tilted = cv2.warpAffine(img, mat, (w, h), borderValue=(250, 250, 248))

    deskewed, angle = deskew_image(tilted)
    assert abs(angle) > 2.5
    assert deskewed.shape[0] >= h and deskewed.shape[1] >= w
    _, residual_angle = deskew_image(deskewed)
    assert abs(residual_angle) < 1.0


def test_enhance_modes_preserve_readability() -> None:
    clean_bytes = _render_sample_document_bytes()
    img = decode_image_bytes(clean_bytes)
    for mode in ("auto_scan", "bw_scan", "color_clear", "original"):
        out = enhance_document(img, mode=mode)  # type: ignore[arg-type]
        assert out.ndim == 3 and out.shape[2] == 3
        assert compute_sharpness_score(out) > 10.0


def test_camera_photo_end_to_end_ocr_accuracy() -> None:
    clean_bytes = _render_sample_document_bytes()
    cam_bytes = _simulate_camera_photo_bytes(clean_bytes)
    cam_img = decode_image_bytes(cam_bytes)
    corner_info = detect_document_corners(cam_img)
    assert corner_info["detected"] is True

    prep = preprocess_pipeline(
        cam_bytes,
        corners=corner_info["corners"],  # type: ignore[arg-type]
        mode="auto_scan",
        auto_deskew=True,
    )
    engine = OCREngine()
    result = engine.recognize(prep["processed_image"])
    text = str(result["text"])

    expected_tokens = [
        "거래명세서",
        "영수증",
        "스마트오피스",
        "SmartOffice",
        "123-45-67890",
        "02-1234-5678",
        "복사용지",
        "2,500",
        "19,800원",
        "Logitech",
        "28,700원",
        "48,500원",
        "support@smartoffice.kr",
    ]
    matched = [tok for tok in expected_tokens if tok in text]
    assert len(matched) >= 12, f"Recognized text missed tokens. Matched {matched} in:\n{text}"
    assert result["stats"]["avg_confidence"] >= 0.85
