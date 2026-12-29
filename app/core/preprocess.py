"""OpenCV document preprocessing pipeline for crisp camera-captured OCR."""

from __future__ import annotations

import base64
import io
from typing import Dict, List, Literal, Optional, Sequence, Tuple

import cv2
import numpy as np
from PIL import Image, ImageOps

EnhanceMode = Literal["auto_scan", "bw_scan", "color_clear", "original"]

MAX_WORKING_SIDE = 2400
MIN_ENHANCED_SHORT_SIDE = 1100
OCR_BORDER_PADDING = 24


def decode_image_bytes(raw_bytes: bytes) -> np.ndarray:
    """Decode uploaded image bytes with EXIF orientation correction into BGR ndarray."""
    if not raw_bytes:
        raise ValueError("빈 이미지 데이터입니다.")

    try:
        with Image.open(io.BytesIO(raw_bytes)) as pil_img:
            pil_img = ImageOps.exif_transpose(pil_img)
            if pil_img.mode in ("RGBA", "LA") or (
                pil_img.mode == "P" and "transparency" in pil_img.info
            ):
                rgba = pil_img.convert("RGBA")
                white_bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
                composited = Image.alpha_composite(white_bg, rgba).convert("RGB")
                rgb = np.array(composited)
            else:
                rgb = np.array(pil_img.convert("RGB"))
    except Exception as exc:
        raise ValueError(f"이미지 파일을 읽을 수 없습니다: {exc}") from exc

    if rgb.size == 0 or rgb.ndim != 3:
        raise ValueError("유효하지 않은 이미지 형식입니다.")

    return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)


def encode_image_base64(image: np.ndarray, ext: str = ".jpg", quality: int = 92) -> str:
    """Encode BGR image as a data URL suitable for direct frontend preview."""
    params = [cv2.IMWRITE_JPEG_QUALITY, quality] if ext.lower() in (".jpg", ".jpeg") else []
    ok, buf = cv2.imencode(ext, image, params)
    if not ok:
        raise RuntimeError("이미지 인코딩에 실패했습니다.")
    mime = "image/jpeg" if ext.lower() in (".jpg", ".jpeg") else "image/png"
    b64 = base64.b64encode(buf.tobytes()).decode("ascii")
    return f"data:{mime};base64,{b64}"


def compute_sharpness_score(image: np.ndarray) -> float:
    """Compute a resolution-normalized Laplacian sharpness metric (higher = crisper)."""
    h, w = image.shape[:2]
    scale = 1000.0 / max(h, w, 1)
    resized = (
        cv2.resize(image, (max(1, int(w * scale)), max(1, int(h * scale))), interpolation=cv2.INTER_AREA)
        if scale < 1.0
        else image
    )
    gray = cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY) if resized.ndim == 3 else resized
    lap = cv2.Laplacian(gray, cv2.CV_64F)
    return round(float(lap.var()), 2)


def order_quad_points(pts: np.ndarray) -> np.ndarray:
    """Order 4 points consistently as [top-left, top-right, bottom-right, bottom-left]."""
    rect = np.zeros((4, 2), dtype=np.float32)
    pts = np.asarray(pts, dtype=np.float32).reshape(4, 2)
    s = pts.sum(axis=1)
    diff = np.diff(pts, axis=1).reshape(-1)
    rect[0] = pts[np.argmin(s)]
    rect[2] = pts[np.argmax(s)]
    rect[1] = pts[np.argmin(diff)]
    rect[3] = pts[np.argmax(diff)]
    return rect


def detect_document_corners(image: np.ndarray) -> Dict[str, object]:
    """Detect the primary quadrilateral document boundary in normalized [0..1] coordinates."""
    h, w = image.shape[:2]
    max_dim = 800.0
    scale = min(1.0, max_dim / max(h, w, 1))
    small = (
        cv2.resize(image, (max(1, int(w * scale)), max(1, int(h * scale))), interpolation=cv2.INTER_AREA)
        if scale < 1.0
        else image.copy()
    )
    sh, sw = small.shape[:2]
    img_area = float(sh * sw)

    gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
    # Suppress fine text lines before finding outer paper boundary
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (7, 7))
    closed = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, kernel, iterations=2)
    blurred = cv2.GaussianBlur(closed, (5, 5), 0)

    best_quad: Optional[np.ndarray] = None
    best_area = 0.0

    for low, high in ((40, 140), (60, 180), (25, 90)):
        edges = cv2.Canny(blurred, low, high)
        edges = cv2.dilate(edges, cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3)), iterations=1)
        contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        contours = sorted(contours, key=cv2.contourArea, reverse=True)[:8]

        for cnt in contours:
            area = cv2.contourArea(cnt)
            if area < img_area * 0.15 or area > img_area * 0.98:
                continue
            peri = cv2.arcLength(cnt, True)
            approx = cv2.approxPolyDP(cnt, 0.025 * peri, True)
            if len(approx) == 4 and cv2.isContourConvex(approx):
                if area > best_area:
                    best_area = area
                    best_quad = approx.reshape(4, 2)
        if best_quad is not None:
            break

    if best_quad is None:
        return {
            "detected": False,
            "corners": [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]],
        }

    ordered = order_quad_points(best_quad)
    norm = [
        [round(float(np.clip(x / sw, 0.0, 1.0)), 4), round(float(np.clip(y / sh, 0.0, 1.0)), 4)]
        for x, y in ordered
    ]
    return {"detected": True, "corners": norm}


def _is_full_frame_corners(corners: Sequence[Sequence[float]], tol: float = 0.01) -> bool:
    default = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]]
    return all(
        abs(corners[i][0] - default[i][0]) <= tol and abs(corners[i][1] - default[i][1]) <= tol
        for i in range(4)
    )


def warp_perspective(image: np.ndarray, corners_norm: Sequence[Sequence[float]]) -> np.ndarray:
    """Warp a document region defined by 4 normalized [x, y] corners into a flat rectangle."""
    if len(corners_norm) != 4:
        raise ValueError("원근 보정에는 4개의 모서리 좌표가 필요합니다.")

    if _is_full_frame_corners(corners_norm):
        return image

    h, w = image.shape[:2]
    pts = np.array(
        [[np.clip(c[0], 0.0, 1.0) * w, np.clip(c[1], 0.0, 1.0) * h] for c in corners_norm],
        dtype=np.float32,
    )
    rect = order_quad_points(pts)
    tl, tr, br, bl = rect

    width_top = np.linalg.norm(tr - tl)
    width_bot = np.linalg.norm(br - bl)
    height_left = np.linalg.norm(bl - tl)
    height_right = np.linalg.norm(br - tr)

    target_w = int(round(max(width_top, width_bot)))
    target_h = int(round(max(height_left, height_right)))

    if target_w < 32 or target_h < 32:
        raise ValueError("선택된 문서 영역이 너무 작습니다.")

    # Cap extreme output dimensions while preserving aspect ratio
    max_side = max(target_w, target_h)
    if max_side > MAX_WORKING_SIDE:
        ratio = MAX_WORKING_SIDE / float(max_side)
        target_w = max(32, int(round(target_w * ratio)))
        target_h = max(32, int(round(target_h * ratio)))

    dst = np.array(
        [[0, 0], [target_w - 1, 0], [target_w - 1, target_h - 1], [0, target_h - 1]],
        dtype=np.float32,
    )
    matrix = cv2.getPerspectiveTransform(rect, dst)
    return cv2.warpPerspective(
        image,
        matrix,
        (target_w, target_h),
        flags=cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_REPLICATE,
    )


def rotate_image(image: np.ndarray, angle_deg: int) -> np.ndarray:
    """Rotate image by 0, 90, 180, or 270 degrees clockwise."""
    norm_angle = angle_deg % 360
    if norm_angle == 0:
        return image
    if norm_angle == 90:
        return cv2.rotate(image, cv2.ROTATE_90_CLOCKWISE)
    if norm_angle == 180:
        return cv2.rotate(image, cv2.ROTATE_180)
    if norm_angle == 270:
        return cv2.rotate(image, cv2.ROTATE_90_COUNTERCLOCKWISE)
    raise ValueError("회전 각도는 0, 90, 180, 270만 지원됩니다.")


def deskew_image(image: np.ndarray, max_skew_deg: float = 12.0) -> Tuple[np.ndarray, float]:
    """Estimate and correct mild document skew using horizontal text-line contour geometry."""
    h, w = image.shape[:2]
    scale = min(1.0, 1000.0 / max(h, w, 1))
    small = (
        cv2.resize(image, (max(1, int(w * scale)), max(1, int(h * scale))), interpolation=cv2.INTER_AREA)
        if scale < 1.0
        else image
    )
    gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
    blurred = cv2.GaussianBlur(gray, (3, 3), 0)
    thresh = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)[1]

    # Connect adjacent glyphs into horizontal text line components
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (24, 3))
    dilated = cv2.dilate(thresh, kernel, iterations=1)
    contours, _ = cv2.findContours(dilated, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)

    angles: List[float] = []
    weights: List[float] = []
    for cnt in contours:
        x, y, bw, bh = cv2.boundingRect(cnt)
        if bw < 30 or bh < 4:
            continue
        if bw / max(bh, 1.0) < 2.2:
            continue
        [vx, vy, _, _] = cv2.fitLine(cnt, cv2.DIST_L2, 0, 0.01, 0.01)
        vx_f, vy_f = float(vx[0]), float(vy[0])
        if vx_f < 0:
            vx_f, vy_f = -vx_f, -vy_f
        angle = float(np.degrees(np.arctan2(vy_f, vx_f)))
        if abs(angle) <= max_skew_deg:
            angles.append(angle)
            weights.append(float(bw))

    if len(angles) < 3:
        return image, 0.0

    # Weighted median to resist outliers (table borders, skewed stamps)
    order = np.argsort(angles)
    sorted_angles = np.array(angles)[order]
    sorted_weights = np.array(weights)[order]
    cum_w = np.cumsum(sorted_weights)
    median_idx = int(np.searchsorted(cum_w, cum_w[-1] * 0.5))
    skew_deg = float(sorted_angles[min(median_idx, len(sorted_angles) - 1)])

    if abs(skew_deg) < 0.45:
        return image, 0.0

    center = (w / 2.0, h / 2.0)
    mat = cv2.getRotationMatrix2D(center, skew_deg, 1.0)
    cos_v = abs(mat[0, 0])
    sin_v = abs(mat[0, 1])
    new_w = int(round(h * sin_v + w * cos_v))
    new_h = int(round(h * cos_v + w * sin_v))
    mat[0, 2] += (new_w / 2.0) - center[0]
    mat[1, 2] += (new_h / 2.0) - center[1]

    # Sample border brightness so deskew padding matches paper color
    border_pixels = np.concatenate([image[0, :], image[-1, :], image[:, 0], image[:, -1]], axis=0)
    border_color = tuple(int(v) for v in np.median(border_pixels, axis=0))

    rotated = cv2.warpAffine(
        image,
        mat,
        (new_w, new_h),
        flags=cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=border_color,
    )
    return rotated, round(skew_deg, 2)


def _normalize_illumination_bgr(image: np.ndarray) -> np.ndarray:
    """Remove uneven camera shadows and boost local text contrast while keeping white paper clean."""
    h, w = image.shape[:2]
    lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
    l_ch, a_ch, b_ch = cv2.split(lab)

    # Fast 4x downsampled morphological background estimation removes shadows without blurring text
    small_w = max(32, w // 4)
    small_h = max(32, h // 4)
    l_small = cv2.resize(l_ch, (small_w, small_h), interpolation=cv2.INTER_AREA)
    k = max(15, (min(small_h, small_w) // 10) | 1)
    bg_small = cv2.morphologyEx(l_small, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    bg_small = cv2.GaussianBlur(bg_small, (0, 0), sigmaX=max(3.0, k * 0.25))
    bg = cv2.resize(bg_small, (w, h), interpolation=cv2.INTER_LINEAR)

    # Divide L by estimated paper illumination so shaded regions brighten to uniform white
    l_float = l_ch.astype(np.float32)
    bg_float = np.maximum(bg.astype(np.float32), 20.0)
    norm_l = np.clip((l_float / bg_float) * 244.0, 0.0, 255.0).astype(np.uint8)

    clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
    clahe_l = clahe.apply(norm_l)
    blended_l = cv2.addWeighted(clahe_l, 0.55, norm_l, 0.45, 0)

    # Slightly pull chroma toward neutral to reduce colored lighting casts
    a_neutral = cv2.addWeighted(a_ch, 0.75, np.full_like(a_ch, 128), 0.25, 0)
    b_neutral = cv2.addWeighted(b_ch, 0.75, np.full_like(b_ch, 128), 0.25, 0)

    merged = cv2.merge([blended_l, a_neutral, b_neutral])
    return cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)


def _ensure_crisp_resolution(image: np.ndarray) -> np.ndarray:
    """Upscale small camera captures so fine Korean Jamo strokes remain legible."""
    h, w = image.shape[:2]
    short_side = min(h, w)
    long_side = max(h, w)

    if long_side > MAX_WORKING_SIDE:
        scale = MAX_WORKING_SIDE / float(long_side)
        return cv2.resize(
            image,
            (max(1, int(round(w * scale))), max(1, int(round(h * scale)))),
            interpolation=cv2.INTER_AREA,
        )

    if short_side < MIN_ENHANCED_SHORT_SIDE:
        scale = min(2.2, MIN_ENHANCED_SHORT_SIDE / float(max(short_side, 1)))
        if long_side * scale > MAX_WORKING_SIDE:
            scale = MAX_WORKING_SIDE / float(max(long_side, 1))
        if scale > 1.05:
            return cv2.resize(
                image,
                (max(1, int(round(w * scale))), max(1, int(round(h * scale)))),
                interpolation=cv2.INTER_CUBIC,
            )
    return image


def _unsharp_mask(image: np.ndarray, amount: float = 0.38, sigma: float = 1.0) -> np.ndarray:
    """Apply subtle unsharp masking to sharpen blurred text edges without harsh ringing."""
    blurred = cv2.GaussianBlur(image, (0, 0), sigmaX=sigma)
    return cv2.addWeighted(image, 1.0 + amount, blurred, -amount, 0)


def enhance_document(image: np.ndarray, mode: EnhanceMode = "auto_scan") -> np.ndarray:
    """Enhance a cropped/deskewed document image for maximum OCR readability."""
    if mode == "original":
        return _ensure_crisp_resolution(image)

    resized = _ensure_crisp_resolution(image)

    if mode == "color_clear":
        lab = cv2.cvtColor(resized, cv2.COLOR_BGR2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)
        clahe_l = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8)).apply(l_ch)
        enhanced = cv2.cvtColor(cv2.merge([clahe_l, a_ch, b_ch]), cv2.COLOR_LAB2BGR)
        return _unsharp_mask(enhanced, amount=0.32, sigma=1.0)

    if mode == "bw_scan":
        norm = _normalize_illumination_bgr(resized)
        gray = cv2.cvtColor(norm, cv2.COLOR_BGR2GRAY)
        denoised = cv2.bilateralFilter(gray, d=5, sigmaColor=25, sigmaSpace=25)
        # Adaptive high-contrast tone curve avoids harsh salt-and-pepper noise of raw binary thresholding
        block = max(21, (min(denoised.shape[:2]) // 24) | 1)
        adaptive = cv2.adaptiveThreshold(
            denoised, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, block, 11
        )
        soft_bw = cv2.addWeighted(denoised, 0.45, adaptive, 0.55, 0)
        soft_bw = np.clip((soft_bw.astype(np.float32) - 20.0) * 1.15, 0.0, 255.0).astype(np.uint8)
        bgr = cv2.cvtColor(soft_bw, cv2.COLOR_GRAY2BGR)
        return _unsharp_mask(bgr, amount=0.25, sigma=0.9)

    # Default: "auto_scan" — shadow normalization + mild denoise + crisp unsharp mask
    norm = _normalize_illumination_bgr(resized)
    denoised = cv2.bilateralFilter(norm, d=5, sigmaColor=18, sigmaSpace=18)
    return _unsharp_mask(denoised, amount=0.38, sigma=1.0)


def preprocess_pipeline(
    raw_bytes: bytes,
    corners: Optional[Sequence[Sequence[float]]] = None,
    rotate_deg: int = 0,
    mode: EnhanceMode = "auto_scan",
    auto_deskew: bool = True,
) -> Dict[str, object]:
    """Run full document preprocessing: decode -> crop/warp -> rotate -> deskew -> enhance."""
    original = decode_image_bytes(raw_bytes)
    sharpness_before = compute_sharpness_score(original)

    working = warp_perspective(original, corners) if corners is not None else original
    if rotate_deg % 360 != 0:
        working = rotate_image(working, rotate_deg)

    deskew_angle = 0.0
    if auto_deskew and mode != "original":
        working, deskew_angle = deskew_image(working)

    processed = enhance_document(working, mode=mode)
    sharpness_after = compute_sharpness_score(processed)

    return {
        "processed_image": processed,
        "sharpness_before": sharpness_before,
        "sharpness_after": sharpness_after,
        "deskew_angle": deskew_angle,
        "width": int(processed.shape[1]),
        "height": int(processed.shape[0]),
    }


def add_ocr_padding(image: np.ndarray, pad: int = OCR_BORDER_PADDING) -> np.ndarray:
    """Pad image edges with clean white space so edge characters are detected reliably."""
    return cv2.copyMakeBorder(
        image,
        top=pad,
        bottom=pad,
        left=pad,
        right=pad,
        borderType=cv2.BORDER_CONSTANT,
        value=(255, 255, 255),
    )
