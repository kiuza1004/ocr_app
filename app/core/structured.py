"""Local rule-based structured data extraction for tables, receipts, and business cards."""

from __future__ import annotations

import csv
import io
import re
from typing import Dict, List, Optional


def _norm_block_geometry(blk: Dict[str, object]) -> Dict[str, object]:
    box = blk.get("box") or []
    xs = [float(p[0]) for p in box] if box else [0.0]
    ys = [float(p[1]) for p in box] if box else [0.0]
    x_min, x_max = min(xs), max(xs)
    y_min, y_max = min(ys), max(ys)
    return {
        "text": str(blk.get("text") or "").strip(),
        "x_min": x_min,
        "x_max": x_max,
        "y_min": y_min,
        "y_max": y_max,
        "cx": (x_min + x_max) * 0.5,
        "cy": (y_min + y_max) * 0.5,
        "h": max(1.0, y_max - y_min),
    }


def extract_table(blocks: List[Dict[str, object]]) -> Dict[str, object]:
    """Cluster OCR blocks by row and column coordinates into CSV/TSV table rows."""
    items = [_norm_block_geometry(b) for b in blocks if str(b.get("text") or "").strip()]
    if not items:
        return {"rows": [], "col_count": 0, "csv_text": "", "tsv_text": ""}

    # 1. Group blocks into horizontal rows
    items.sort(key=lambda b: (float(b["cy"]), float(b["x_min"])))
    rows_raw: List[List[Dict[str, object]]] = []
    for item in items:
        placed = False
        for row in rows_raw:
            row_cy = sum(float(r["cy"]) for r in row) / len(row)
            row_h = sum(float(r["h"]) for r in row) / len(row)
            tol = max(10.0, min(row_h, float(item["h"])) * 0.55)
            if abs(float(item["cy"]) - row_cy) <= tol:
                row.append(item)
                placed = True
                break
        if not placed:
            rows_raw.append([item])

    rows_raw.sort(key=lambda r: min(float(i["y_min"]) for i in r))

    # 2. Cluster x_min positions into shared column anchors
    heights = sorted(float(i["h"]) for i in items)
    median_h = heights[len(heights) // 2]
    col_tol = max(28.0, median_h * 1.45)

    x_starts = sorted(float(i["x_min"]) for i in items)
    col_anchors: List[float] = []
    for x in x_starts:
        if not col_anchors or abs(x - col_anchors[-1]) > col_tol:
            col_anchors.append(x)
        else:
            # Running average gently centers the column anchor
            col_anchors[-1] = (col_anchors[-1] + x) * 0.5

    num_cols = max(1, len(col_anchors))
    table_rows: List[List[str]] = []
    for row in rows_raw:
        row.sort(key=lambda i: float(i["x_min"]))
        cells = [""] * num_cols
        for blk in row:
            bx = float(blk["x_min"])
            best_col = min(range(num_cols), key=lambda idx: abs(col_anchors[idx] - bx))
            txt = str(blk["text"])
            cells[best_col] = f"{cells[best_col]} {txt}".strip() if cells[best_col] else txt
        table_rows.append(cells)

    csv_buf = io.StringIO()
    writer = csv.writer(csv_buf, lineterminator="\n")
    writer.writerows(table_rows)

    tsv_text = "\n".join("\t".join(r) for r in table_rows)
    return {
        "rows": table_rows,
        "col_count": num_cols,
        "row_count": len(table_rows),
        "csv_text": csv_buf.getvalue(),
        "tsv_text": tsv_text,
    }


def extract_receipt(text: str) -> Dict[str, object]:
    """Extract common receipt fields (store, business no, date, phone, total, items)."""
    lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]
    joined = "\n".join(lines)

    biz_match = re.search(r"\b\d{3}[-\s]\d{2}[-\s]\d{5}\b", joined)
    phone_match = re.search(r"\b0\d{1,2}[-\s)]\s*\d{3,4}[-\s]\d{4}\b", joined)
    date_match = re.search(
        r"(20\d{2}[-./년\s]{1,2}\d{1,2}[-./월\s]{1,2}\d{1,2}일?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?)",
        joined,
    )

    store_name = ""
    store_label = re.search(r"(?:상호명?|가맹점명?|매장명?)\s*[:：]\s*(.+)", joined)
    if store_label:
        store_name = store_label.group(1).strip()
    elif lines:
        for ln in lines[:4]:
            if not re.search(r"^(영수증|거래명세서|매출전표|RECEIPT)", ln, re.I):
                store_name = ln
                break

    total_amount = ""
    total_candidates: List[int] = []
    for ln in lines:
        if re.search(r"(합계|총액|결제|청구|승인|받을금액|합\s*계|TOTAL|AMOUNT)", ln, re.I):
            nums = re.findall(r"(\d{1,3}(?:,\d{3})+|\d{3,})\s*(?:원|KRW|₩)?", ln, re.I)
            for n in nums:
                val = int(n.replace(",", ""))
                if 100 <= val <= 100_000_000:
                    total_candidates.append(val)
    if total_candidates:
        total_amount = f"{max(total_candidates):,}원"
    else:
        won_nums = [
            int(n.replace(",", ""))
            for n in re.findall(r"(\d{1,3}(?:,\d{3})+|\d{3,})\s*원", joined)
        ]
        if won_nums:
            total_amount = f"{max(won_nums):,}원"

    item_lines = [
        ln
        for ln in lines
        if re.search(r"(\d{1,3}(?:,\d{3})+|\d{3,})\s*원", ln)
        and not re.search(r"(합계|총액|결제|부가세|면세|과세|거스름)", ln)
    ]

    fields = [
        {"label": "상호명", "value": store_name or "-"},
        {"label": "사업자번호", "value": biz_match.group(0) if biz_match else "-"},
        {"label": "일시", "value": date_match.group(1).strip() if date_match else "-"},
        {"label": "전화번호", "value": phone_match.group(0) if phone_match else "-"},
        {"label": "합계금액", "value": total_amount or "-"},
        {"label": "품목 내역", "value": " / ".join(item_lines) if item_lines else "-"},
    ]

    csv_buf = io.StringIO()
    writer = csv.writer(csv_buf, lineterminator="\n")
    writer.writerow(["항목", "추출값"])
    for f in fields:
        writer.writerow([f["label"], f["value"]])

    return {
        "fields": fields,
        "csv_text": csv_buf.getvalue(),
        "tsv_text": "\n".join(f"{f['label']}\t{f['value']}" for f in fields),
    }


def extract_business_card(text: str) -> Dict[str, object]:
    """Extract common business card fields (name, company, phones, email, url, address)."""
    lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]
    joined = "\n".join(lines)

    email_m = re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", joined)
    url_m = re.search(r"(?:https?://|www\.)[^\s]+", joined, re.I)
    mobile_m = re.search(r"\b01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}\b", joined)
    tel_m = re.search(r"\b0\d{1,2}[-\s)]\s*\d{3,4}[-\s]\d{4}\b", joined)

    address = ""
    for ln in lines:
        if re.search(r"(특별시|광역시|도\s+\S+[시군구]|[로길]\s*\d+|층|호|\bStreet\b|\bAve\b|\bRd\b)", ln, re.I):
            address = ln
            break

    company = ""
    name_title = ""
    for ln in lines:
        if email_m and email_m.group(0) in ln:
            continue
        if url_m and url_m.group(0) in ln:
            continue
        if re.search(r"(주식회사|\(주\)|㈜|Inc\.|Ltd\.|Co\.|Corp\.|연구소|센터|병원|대학)", ln, re.I):
            if not company:
                company = ln
            continue
        if not name_title and len(ln) <= 30 and not re.search(r"\d{3,}", ln):
            name_title = ln

    if not company and lines:
        company = lines[0]

    fields = [
        {"label": "이름/직함", "value": name_title or "-"},
        {"label": "회사/기관", "value": company or "-"},
        {"label": "휴대전화", "value": mobile_m.group(0) if mobile_m else "-"},
        {"label": "일반전화", "value": tel_m.group(0) if tel_m else "-"},
        {"label": "이메일", "value": email_m.group(0) if email_m else "-"},
        {"label": "웹사이트", "value": url_m.group(0) if url_m else "-"},
        {"label": "주소", "value": address or "-"},
    ]

    csv_buf = io.StringIO()
    writer = csv.writer(csv_buf, lineterminator="\n")
    writer.writerow(["항목", "추출값"])
    for f in fields:
        writer.writerow([f["label"], f["value"]])

    return {
        "fields": fields,
        "csv_text": csv_buf.getvalue(),
        "tsv_text": "\n".join(f"{f['label']}\t{f['value']}" for f in fields),
    }


def extract_structured(
    kind: str,
    text: str,
    blocks: Optional[List[Dict[str, object]]] = None,
) -> Dict[str, object]:
    """Dispatch structured extraction by `kind` ('table', 'receipt', 'card')."""
    if kind == "table":
        return {"kind": "table", **extract_table(blocks or [])}
    if kind == "receipt":
        return {"kind": "receipt", **extract_receipt(text)}
    if kind == "card":
        return {"kind": "card", **extract_business_card(text)}
    raise ValueError(f"지원하지 않는 구조화 추출 유형입니다: {kind}")
