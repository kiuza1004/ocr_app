"""PDF page rendering and Searchable PDF generation powered by PyMuPDF."""

from __future__ import annotations

import base64
from typing import Dict, List, Sequence

import fitz  # PyMuPDF

PDF_FONT_MAP: Dict[str, str] = {
    "ko": "korea",
    "ja": "japan",
    "zh": "china-s",
    "en": "helv",
}


def render_pdf_pages(
    pdf_bytes: bytes,
    max_pages: int = 20,
    dpi: int = 160,
) -> Dict[str, object]:
    """Render pages of an uploaded PDF into base64 JPEG data URLs for OCR."""
    if not pdf_bytes:
        raise ValueError("빈 PDF 파일입니다.")

    try:
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    except Exception as exc:
        raise ValueError(f"PDF 파일을 열 수 없습니다: {exc}") from exc

    try:
        total_pages = len(doc)
        if total_pages == 0:
            raise ValueError("페이지가 없는 PDF 파일입니다.")

        limit = min(total_pages, max(1, max_pages))
        zoom = dpi / 72.0
        matrix = fitz.Matrix(zoom, zoom)
        pages: List[Dict[str, object]] = []

        for idx in range(limit):
            page = doc.load_page(idx)
            pix = page.get_pixmap(matrix=matrix, alpha=False)
            jpg_bytes = pix.tobytes("jpeg", jpg_quality=90)
            b64 = base64.b64encode(jpg_bytes).decode("ascii")
            pages.append(
                {
                    "page_num": idx + 1,
                    "width": pix.width,
                    "height": pix.height,
                    "image_data_url": f"data:image/jpeg;base64,{b64}",
                }
            )

        return {
            "total_pages": total_pages,
            "rendered_pages": len(pages),
            "truncated": total_pages > limit,
            "pages": pages,
        }
    finally:
        doc.close()


def _decode_data_url(data_url: str) -> bytes:
    if "," in data_url:
        _, b64 = data_url.split(",", 1)
    else:
        b64 = data_url
    return base64.b64decode(b64)


def build_searchable_pdf(pages: Sequence[Dict[str, object]]) -> bytes:
    """Create a Searchable PDF with preprocessed images and invisible OCR text layer."""
    if not pages:
        raise ValueError("PDF로 내보낼 페이지가 없습니다.")

    out_doc = fitz.open()
    try:
        for page_item in pages:
            img_url = str(page_item.get("image_data_url") or "")
            if not img_url:
                raise ValueError("페이지 이미지 데이터가 누락되었습니다.")
            img_bytes = _decode_data_url(img_url)

            px_w = max(1, int(page_item.get("width") or 1000))
            px_h = max(1, int(page_item.get("height") or 1000))
            ocr_lang = str(page_item.get("ocr_lang") or "ko")
            fontname = PDF_FONT_MAP.get(ocr_lang, "korea")

            # Scale pixel coordinates onto ~595pt (A4 width) PDF page points
            pt_w = 595.0
            scale = pt_w / float(px_w)
            pt_h = float(px_h) * scale

            pdf_page = out_doc.new_page(width=pt_w, height=pt_h)
            pdf_page.insert_image(fitz.Rect(0, 0, pt_w, pt_h), stream=img_bytes)

            blocks = page_item.get("blocks") or []
            for blk in blocks:
                text = str(blk.get("text") or "").strip()
                box = blk.get("box") or []
                if not text or len(box) != 4:
                    continue
                xs = [float(p[0]) * scale for p in box]
                ys = [float(p[1]) * scale for p in box]
                x0, x1 = min(xs), max(xs)
                y0, y1 = min(ys), max(ys)
                box_h = max(4.0, y1 - y0)
                fontsize = max(4.0, min(72.0, box_h * 0.85))
                baseline_y = min(pt_h - 1.0, y1 - box_h * 0.12)

                try:
                    pdf_page.insert_text(
                        fitz.Point(x0, baseline_y),
                        text,
                        fontsize=fontsize,
                        fontname=fontname,
                        render_mode=3,  # Invisible selectable/searchable text layer
                    )
                except Exception:
                    # Fall back to Helvetica when glyph is outside selected CJK encoding
                    pdf_page.insert_text(
                        fitz.Point(x0, baseline_y),
                        text,
                        fontsize=fontsize,
                        fontname="helv",
                        render_mode=3,
                    )

        return out_doc.tobytes(deflate=True)
    finally:
        out_doc.close()
