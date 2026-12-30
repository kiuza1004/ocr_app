"""HTTP API routes for document corner detection, preprocessing preview, and OCR."""

from __future__ import annotations

import json
from typing import List, Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from app import BUILD_DATE, __version__
from app.core.ocr_engine import get_ocr_engine
from app.core.paths import get_models_dir
from app.core.preprocess import (
    EnhanceMode,
    compute_sharpness_score,
    decode_image_bytes,
    detect_document_corners,
    encode_image_base64,
    preprocess_pipeline,
)
from app.core.translator import TranslationError, translate_text

router = APIRouter(prefix="/api", tags=["ocr"])

MAX_UPLOAD_BYTES = 25 * 1024 * 1024
ALLOWED_MODES = {"auto_scan", "bw_scan", "color_clear", "original"}


async def _read_validated_upload(file: UploadFile) -> bytes:
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="업로드된 파일이 비어 있습니다.")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="파일 크기는 25MB 이하만 지원합니다.")
    return raw


def _parse_corners(corners_json: Optional[str]) -> Optional[List[List[float]]]:
    if not corners_json or not corners_json.strip():
        return None
    try:
        parsed = json.loads(corners_json)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail=f"잘못된 모서리 좌표 JSON입니다: {exc}") from exc

    if not isinstance(parsed, list) or len(parsed) != 4:
        raise HTTPException(status_code=400, detail="모서리 좌표는 4개여야 합니다.")

    clean: List[List[float]] = []
    for pt in parsed:
        if not isinstance(pt, (list, tuple)) or len(pt) != 2:
            raise HTTPException(status_code=400, detail="각 모서리 좌표는 [x, y] 형식이어야 합니다.")
        try:
            clean.append([float(pt[0]), float(pt[1])])
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail="모서리 좌표는 숫자여야 합니다.") from exc
    return clean


def _validate_mode(mode: str) -> EnhanceMode:
    if mode not in ALLOWED_MODES:
        raise HTTPException(status_code=400, detail=f"지원하지 않는 보정 모드입니다: {mode}")
    return mode  # type: ignore[return-value]


@router.get("/health")
def health_check() -> dict:
    """Report backend readiness and model file availability."""
    models_dir = get_models_dir()
    required = ["v5_mobile_det.onnx", "korean_v5_rec.onnx", "korean_v5_dict.txt"]
    models_ready = all((models_dir / name).exists() for name in required)
    return {
        "status": "ok" if models_ready else "degraded",
        "version": __version__,
        "build_date": BUILD_DATE,
        "engine": "RapidOCR PP-OCRv5 Korean (ONNX)",
        "models_ready": models_ready,
    }


@router.post("/detect-corners")
async def detect_corners_endpoint(file: UploadFile = File(...)) -> dict:
    """Decode uploaded image with EXIF orientation and detect primary document quadrilateral."""
    raw = await _read_validated_upload(file)
    try:
        image = decode_image_bytes(raw)
        sharpness = compute_sharpness_score(image)
        corner_info = detect_document_corners(image)
        preview_url = encode_image_base64(image, ext=".jpg", quality=90)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "width": int(image.shape[1]),
        "height": int(image.shape[0]),
        "sharpness": sharpness,
        "detected": corner_info["detected"],
        "corners": corner_info["corners"],
        "normalized_image": preview_url,
    }


@router.post("/preview")
async def preview_preprocess_endpoint(
    file: UploadFile = File(...),
    corners_json: Optional[str] = Form(default=None),
    rotate_deg: int = Form(default=0),
    mode: str = Form(default="auto_scan"),
    auto_deskew: bool = Form(default=True),
) -> dict:
    """Return preprocessed document preview without running full OCR inference."""
    raw = await _read_validated_upload(file)
    corners = _parse_corners(corners_json)
    valid_mode = _validate_mode(mode)

    try:
        prep = preprocess_pipeline(
            raw,
            corners=corners,
            rotate_deg=rotate_deg,
            mode=valid_mode,
            auto_deskew=auto_deskew,
        )
        preview_url = encode_image_base64(prep["processed_image"], ext=".jpg", quality=92)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "processed_image": preview_url,
        "width": prep["width"],
        "height": prep["height"],
        "sharpness_before": prep["sharpness_before"],
        "sharpness_after": prep["sharpness_after"],
        "deskew_angle": prep["deskew_angle"],
    }


@router.post("/ocr")
async def run_ocr_endpoint(
    file: UploadFile = File(...),
    corners_json: Optional[str] = Form(default=None),
    rotate_deg: int = Form(default=0),
    mode: str = Form(default="auto_scan"),
    auto_deskew: bool = Form(default=True),
) -> dict:
    """Preprocess document image and execute Korean+English OCR."""
    raw = await _read_validated_upload(file)
    corners = _parse_corners(corners_json)
    valid_mode = _validate_mode(mode)

    try:
        prep = preprocess_pipeline(
            raw,
            corners=corners,
            rotate_deg=rotate_deg,
            mode=valid_mode,
            auto_deskew=auto_deskew,
        )
        processed_img = prep["processed_image"]
        engine = get_ocr_engine()
        ocr_res = engine.recognize(processed_img)
        processed_url = encode_image_base64(processed_img, ext=".jpg", quality=92)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    stats = dict(ocr_res["stats"])
    stats["sharpness_before"] = prep["sharpness_before"]
    stats["sharpness_after"] = prep["sharpness_after"]
    stats["deskew_angle"] = prep["deskew_angle"]

    return {
        "text": ocr_res["text"],
        "lines": ocr_res["lines"],
        "blocks": ocr_res["blocks"],
        "stats": stats,
        "processed_image": processed_url,
    }


class TranslateRequest(BaseModel):
    text: str
    source_lang: str = "auto"
    target_lang: str = "en"


@router.post("/translate")
def translate_endpoint(body: TranslateRequest) -> dict:
    """Translate recognized OCR text using zero-cost public translation providers."""
    try:
        return translate_text(
            text=body.text,
            source_lang=body.source_lang,
            target_lang=body.target_lang,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except TranslationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
