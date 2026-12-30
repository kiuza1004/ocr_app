/* Local rule-based structured extraction for tables (CSV/TSV), receipts, and business cards */
(function (global) {
  "use strict";

  function csvEscape(val) {
    const str = String(val ?? "");
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function toCsv(rows) {
    return rows.map((row) => row.map(csvEscape).join(",")).join("\n") + (rows.length ? "\n" : "");
  }

  function normBlockGeometry(blk) {
    const box = blk && blk.box ? blk.box : [];
    const xs = box.length ? box.map((p) => Number(p[0]) || 0) : [0];
    const ys = box.length ? box.map((p) => Number(p[1]) || 0) : [0];
    const xMin = Math.min(...xs);
    const xMax = Math.max(...xs);
    const yMin = Math.min(...ys);
    const yMax = Math.max(...ys);
    return {
      text: String((blk && blk.text) || "").trim(),
      xMin,
      xMax,
      yMin,
      yMax,
      cx: (xMin + xMax) * 0.5,
      cy: (yMin + yMax) * 0.5,
      h: Math.max(1, yMax - yMin),
    };
  }

  function extractTable(blocks) {
    const items = (blocks || []).map(normBlockGeometry).filter((b) => b.text.length > 0);
    if (!items.length) {
      return { rows: [], col_count: 0, row_count: 0, csv_text: "", tsv_text: "" };
    }

    items.sort((a, b) => (a.cy !== b.cy ? a.cy - b.cy : a.xMin - b.xMin));
    const rowsRaw = [];
    for (const item of items) {
      let placed = false;
      for (const row of rowsRaw) {
        const rowCy = row.reduce((acc, r) => acc + r.cy, 0) / row.length;
        const rowH = row.reduce((acc, r) => acc + r.h, 0) / row.length;
        const tol = Math.max(10, Math.min(rowH, item.h) * 0.55);
        if (Math.abs(item.cy - rowCy) <= tol) {
          row.push(item);
          placed = true;
          break;
        }
      }
      if (!placed) rowsRaw.push([item]);
    }

    rowsRaw.sort((a, b) => Math.min(...a.map((i) => i.yMin)) - Math.min(...b.map((i) => i.yMin)));

    const heights = items.map((i) => i.h).sort((a, b) => a - b);
    const medianH = heights[Math.floor(heights.length / 2)];
    const colTol = Math.max(28, medianH * 1.45);

    const xStarts = items.map((i) => i.xMin).sort((a, b) => a - b);
    const colAnchors = [];
    for (const x of xStarts) {
      if (!colAnchors.length || Math.abs(x - colAnchors[colAnchors.length - 1]) > colTol) {
        colAnchors.push(x);
      } else {
        colAnchors[colAnchors.length - 1] = (colAnchors[colAnchors.length - 1] + x) * 0.5;
      }
    }

    const numCols = Math.max(1, colAnchors.length);
    const tableRows = [];
    for (const row of rowsRaw) {
      row.sort((a, b) => a.xMin - b.xMin);
      const cells = new Array(numCols).fill("");
      for (const blk of row) {
        let bestCol = 0;
        let bestDist = Infinity;
        for (let idx = 0; idx < numCols; idx++) {
          const d = Math.abs(colAnchors[idx] - blk.xMin);
          if (d < bestDist) {
            bestDist = d;
            bestCol = idx;
          }
        }
        cells[bestCol] = cells[bestCol] ? `${cells[bestCol]} ${blk.text}` : blk.text;
      }
      tableRows.push(cells);
    }

    return {
      rows: tableRows,
      col_count: numCols,
      row_count: tableRows.length,
      csv_text: toCsv(tableRows),
      tsv_text: tableRows.map((r) => r.join("\t")).join("\n"),
    };
  }

  function extractReceipt(text) {
    const lines = String(text || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const joined = lines.join("\n");

    const bizMatch = joined.match(/\b\d{3}[-\s]\d{2}[-\s]\d{5}\b/);
    const phoneMatch = joined.match(/\b0\d{1,2}[-\s)]\s*\d{3,4}[-\s]\d{4}\b/);
    const dateMatch = joined.match(
      /(20\d{2}[-./년\s]{1,2}\d{1,2}[-./월\s]{1,2}\d{1,2}일?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?)/
    );

    let storeName = "";
    const storeLabel = joined.match(/(?:상호명?|가맹점명?|매장명?)\s*[:：]\s*(.+)/);
    if (storeLabel) {
      storeName = storeLabel[1].trim();
    } else if (lines.length) {
      for (const ln of lines.slice(0, 4)) {
        if (!/^(영수증|거래명세서|매출전표|RECEIPT)/i.test(ln)) {
          storeName = ln;
          break;
        }
      }
    }

    let totalAmount = "";
    const totalCandidates = [];
    for (const ln of lines) {
      if (/(합계|총액|결제|청구|승인|받을금액|합\s*계|TOTAL|AMOUNT)/i.test(ln)) {
        const nums = ln.match(/(\d{1,3}(?:,\d{3})+|\d{3,})\s*(?:원|KRW|₩)?/gi) || [];
        for (const raw of nums) {
          const val = parseInt(raw.replace(/[^\d]/g, ""), 10);
          if (!Number.isNaN(val) && val >= 100 && val <= 100000000) {
            totalCandidates.push(val);
          }
        }
      }
    }
    if (totalCandidates.length) {
      totalAmount = `${Math.max(...totalCandidates).toLocaleString()}원`;
    } else {
      const wonNums = [];
      const matches = joined.matchAll(/(\d{1,3}(?:,\d{3})+|\d{3,})\s*원/g);
      for (const m of matches) {
        const val = parseInt(m[1].replace(/,/g, ""), 10);
        if (!Number.isNaN(val)) wonNums.push(val);
      }
      if (wonNums.length) {
        totalAmount = `${Math.max(...wonNums).toLocaleString()}원`;
      }
    }

    const itemLines = lines.filter(
      (ln) =>
        /(\d{1,3}(?:,\d{3})+|\d{3,})\s*원/.test(ln) &&
        !/(합계|총액|결제|부가세|면세|과세|거스름)/.test(ln)
    );

    const fields = [
      { label: "상호명", value: storeName || "-" },
      { label: "사업자번호", value: bizMatch ? bizMatch[0] : "-" },
      { label: "일시", value: dateMatch ? dateMatch[1].trim() : "-" },
      { label: "전화번호", value: phoneMatch ? phoneMatch[0] : "-" },
      { label: "합계금액", value: totalAmount || "-" },
      { label: "품목 내역", value: itemLines.length ? itemLines.join(" / ") : "-" },
    ];

    const csvRows = [["항목", "추출값"], ...fields.map((f) => [f.label, f.value])];
    return {
      fields,
      csv_text: toCsv(csvRows),
      tsv_text: fields.map((f) => `${f.label}\t${f.value}`).join("\n"),
    };
  }

  function extractBusinessCard(text) {
    const lines = String(text || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const joined = lines.join("\n");

    const emailM = joined.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    const urlM = joined.match(/(?:https?:\/\/|www\.)[^\s]+/i);
    const mobileM = joined.match(/\b01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}\b/);
    const telM = joined.match(/\b0\d{1,2}[-\s)]\s*\d{3,4}[-\s]\d{4}\b/);

    let address = "";
    for (const ln of lines) {
      if (/(특별시|광역시|도\s+\S+[시군구]|[로길]\s*\d+|층|호|\bStreet\b|\bAve\b|\bRd\b)/i.test(ln)) {
        address = ln;
        break;
      }
    }

    let company = "";
    let nameTitle = "";
    for (const ln of lines) {
      if (emailM && ln.includes(emailM[0])) continue;
      if (urlM && ln.includes(urlM[0])) continue;
      if (/(주식회사|\(주\)|㈜|Inc\.|Ltd\.|Co\.|Corp\.|연구소|센터|병원|대학)/i.test(ln)) {
        if (!company) company = ln;
        continue;
      }
      if (!nameTitle && ln.length <= 30 && !/\d{3,}/.test(ln)) {
        nameTitle = ln;
      }
    }
    if (!company && lines.length) company = lines[0];

    const fields = [
      { label: "이름/직함", value: nameTitle || "-" },
      { label: "회사/기관", value: company || "-" },
      { label: "휴대전화", value: mobileM ? mobileM[0] : "-" },
      { label: "일반전화", value: telM ? telM[0] : "-" },
      { label: "이메일", value: emailM ? emailM[0] : "-" },
      { label: "웹사이트", value: urlM ? urlM[0] : "-" },
      { label: "주소", value: address || "-" },
    ];

    const csvRows = [["항목", "추출값"], ...fields.map((f) => [f.label, f.value])];
    return {
      fields,
      csv_text: toCsv(csvRows),
      tsv_text: fields.map((f) => `${f.label}\t${f.value}`).join("\n"),
    };
  }

  function extractStructured(kind, text, blocks) {
    if (kind === "table") return { kind: "table", ...extractTable(blocks || []) };
    if (kind === "receipt") return { kind: "receipt", ...extractReceipt(text) };
    if (kind === "card") return { kind: "card", ...extractBusinessCard(text) };
    throw new Error(`지원하지 않는 구조화 추출 유형입니다: ${kind}`);
  }

  global.StructuredExtractor = {
    extractTable,
    extractReceipt,
    extractBusinessCard,
    extractStructured,
  };
})(typeof self !== "undefined" ? self : window);
