"""Multilingual local OCR engine powered by RapidOCR (PP-OCRv5 / PP-OCRv3 ONNX)."""

from __future__ import annotations

import threading
import time
from typing import Dict, List, Optional, Tuple

import numpy as np
from rapidocr_onnxruntime import RapidOCR

from app.core.paths import get_models_dir
from app.core.preprocess import OCR_BORDER_PADDING, add_ocr_padding

OCR_MODEL_PROFILES: Dict[str, Dict[str, str]] = {
    "ko": {
        "label": "한국어 + 영어",
        "rec_model": "korean_v5_rec.onnx",
        "rec_dict": "korean_v5_dict.txt",
    },
    "en": {
        "label": "영어 전용",
        "rec_model": "en_v5_rec.onnx",
        "rec_dict": "en_v5_dict.txt",
    },
    "ja": {
        "label": "일본어 + 영어",
        "rec_model": "ja_v3_rec.onnx",
        "rec_dict": "ja_v3_dict.txt",
    },
    "zh": {
        "label": "중국어 + 영어",
        "rec_model": "zh_v5_rec.onnx",
        "rec_dict": "zh_v5_dict.txt",
    },
}


class OCREngine:
    """Thread-safe wrapper around RapidOCR configured for the selected OCR language."""

    def __init__(self, ocr_lang: str = "ko") -> None:
        if ocr_lang not in OCR_MODEL_PROFILES:
            raise ValueError(f"지원하지 않는 OCR 인식 언어입니다: {ocr_lang}")

        self.ocr_lang = ocr_lang
        profile = OCR_MODEL_PROFILES[ocr_lang]
        models_dir = get_models_dir()
        det_path = models_dir / "v5_mobile_det.onnx"
        rec_path = models_dir / profile["rec_model"]
        dict_path = models_dir / profile["rec_dict"]

        missing = [str(p) for p in (det_path, rec_path, dict_path) if not p.exists()]
        if missing:
            raise FileNotFoundError(
                f"필수 OCR 모델 파일을 찾을 수 없습니다: {', '.join(missing)}"
            )

        self._lock = threading.Lock()
        self._engine = RapidOCR(
            use_cls=False,
            text_score=0.45,
            max_side_len=2400,
            min_side_len=30,
            det_model_path=str(det_path),
            det_limit_side_len=800,
            det_limit_type="min",
            det_thresh=0.3,
            det_box_thresh=0.45,
            det_unclip_ratio=1.75,
            rec_model_path=str(rec_path),
            rec_keys_path=str(dict_path),
            rec_img_shape=[3, 48, 320],
        )

    def recognize(self, image_bgr: np.ndarray) -> Dict[str, object]:
        """Run text detection + recognition on a preprocessed BGR image."""
        if image_bgr is None or image_bgr.size == 0:
            raise ValueError("인식할 이미지가 비어 있습니다.")

        orig_h, orig_w = image_bgr.shape[:2]
        padded = add_ocr_padding(image_bgr, pad=OCR_BORDER_PADDING)

        start = time.perf_counter()
        with self._lock:
            raw_results, _ = self._engine(padded, use_cls=False)
        elapsed_ms = round((time.perf_counter() - start) * 1000.0, 1)

        blocks: List[Dict[str, object]] = []
        if raw_results:
            for item in raw_results:
                box, text, conf = item
                clean_text = (text or "").strip()
                if not clean_text:
                    continue

                adj_box = [
                    [
                        int(np.clip(round(float(pt[0]) - OCR_BORDER_PADDING), 0, orig_w)),
                        int(np.clip(round(float(pt[1]) - OCR_BORDER_PADDING), 0, orig_h)),
                    ]
                    for pt in box
                ]
                xs = [p[0] for p in adj_box]
                ys = [p[1] for p in adj_box]
                blocks.append(
                    {
                        "box": adj_box,
                        "text": clean_text,
                        "confidence": round(float(conf), 4),
                        "x_min": min(xs),
                        "y_min": min(ys),
                        "x_max": max(xs),
                        "y_max": max(ys),
                        "cy": (min(ys) + max(ys)) * 0.5,
                        "h": max(1, max(ys) - min(ys)),
                    }
                )

        ordered_blocks, assembled_text, lines = self._group_blocks_into_lines(blocks)

        public_blocks = [
            {
                "id": idx,
                "box": b["box"],
                "text": b["text"],
                "confidence": b["confidence"],
            }
            for idx, b in enumerate(ordered_blocks)
        ]

        avg_conf = (
            round(sum(b["confidence"] for b in public_blocks) / len(public_blocks), 4)
            if public_blocks
            else 0.0
        )

        return {
            "text": assembled_text,
            "lines": lines,
            "blocks": public_blocks,
            "stats": {
                "ocr_lang": self.ocr_lang,
                "block_count": len(public_blocks),
                "line_count": len(lines),
                "avg_confidence": avg_conf,
                "elapsed_ms": elapsed_ms,
                "image_width": orig_w,
                "image_height": orig_h,
            },
        }

    @staticmethod
    def _group_blocks_into_lines(
        blocks: List[Dict[str, object]],
    ) -> Tuple[List[Dict[str, object]], str, List[str]]:
        """Group text boxes by visual horizontal row and join left-to-right."""
        if not blocks:
            return [], "", []

        sorted_by_y = sorted(blocks, key=lambda b: (b["cy"], b["x_min"]))
        rows: List[List[Dict[str, object]]] = []

        for block in sorted_by_y:
            placed = False
            for row in rows:
                row_cy = sum(float(item["cy"]) for item in row) / len(row)
                row_h = sum(float(item["h"]) for item in row) / len(row)
                tol = max(10.0, min(row_h, float(block["h"])) * 0.55)
                if abs(float(block["cy"]) - row_cy) <= tol:
                    row.append(block)
                    placed = True
                    break
            if not placed:
                rows.append([block])

        rows.sort(key=lambda r: min(float(item["y_min"]) for item in r))

        ordered_blocks: List[Dict[str, object]] = []
        lines: List[str] = []
        for row in rows:
            row.sort(key=lambda item: float(item["x_min"]))
            ordered_blocks.extend(row)

            row_parts: List[str] = []
            prev_x_max: Optional[float] = None
            for item in row:
                txt = str(item["text"])
                if prev_x_max is not None:
                    gap = float(item["x_min"]) - prev_x_max
                    char_h = float(item["h"])
                    sep = "   " if gap > char_h * 1.8 else " "
                    row_parts.append(sep + txt)
                else:
                    row_parts.append(txt)
                prev_x_max = float(item["x_max"])

            lines.append("".join(row_parts))

        return ordered_blocks, "\n".join(lines), lines


_engine_instances: Dict[str, OCREngine] = {}
_engine_init_lock = threading.Lock()


def get_ocr_engine(ocr_lang: str = "ko") -> OCREngine:
    """Return a lazily initialized singleton OCREngine instance for `ocr_lang`."""
    if ocr_lang not in OCR_MODEL_PROFILES:
        raise ValueError(f"지원하지 않는 OCR 인식 언어입니다: {ocr_lang}")

    if ocr_lang not in _engine_instances:
        with _engine_init_lock:
            if ocr_lang not in _engine_instances:
                _engine_instances[ocr_lang] = OCREngine(ocr_lang=ocr_lang)
    return _engine_instances[ocr_lang]
