/* Browser-side Searchable PDF builder using pdf-lib + fontkit + NanumGothic subset embedding */
(function (global) {
  "use strict";

  let cachedFontBytes = null;

  async function loadUnicodeFontBytes() {
    if (cachedFontBytes) return cachedFontBytes;
    const res = await fetch("./vendor/fonts/NanumGothic-Regular.ttf");
    if (!res.ok) {
      throw new Error("PDF 내보내기용 한글 폰트를 불러오지 못했습니다.");
    }
    cachedFontBytes = await res.arrayBuffer();
    return cachedFontBytes;
  }

  function sanitizeTextForFont(font, rawText) {
    const str = String(rawText || "").trim();
    if (!str) return "";
    try {
      font.encodeText(str);
      return str;
    } catch {
      let out = "";
      for (const ch of str) {
        try {
          font.encodeText(ch);
          out += ch;
        } catch {
          out += " ";
        }
      }
      return out.trim();
    }
  }

  function dataUrlToUint8Array(dataUrl) {
    const parts = String(dataUrl || "").split(",");
    const base64 = parts[1] || "";
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return { mime: parts[0] || "", bytes };
  }

  async function buildSearchablePdf(pages) {
    if (!global.PDFLib || !global.fontkit) {
      throw new Error("PDF 생성 라이브러리(pdf-lib)가 로드되지 않았습니다.");
    }
    if (!Array.isArray(pages) || !pages.length) {
      throw new Error("PDF로 저장할 인식 페이지가 없습니다.");
    }

    const { PDFDocument, rgb } = global.PDFLib;
    const pdfDoc = await PDFDocument.create();
    pdfDoc.registerFontkit(global.fontkit);

    const fontBytes = await loadUnicodeFontBytes();
    const embeddedFont = await pdfDoc.embedFont(fontBytes, { subset: true });

    for (const p of pages) {
      const imgW = Math.max(1, Number(p.width) || 1);
      const imgH = Math.max(1, Number(p.height) || 1);

      let embeddedImage = null;
      if (p.imageDataUrl) {
        const { mime, bytes } = dataUrlToUint8Array(p.imageDataUrl);
        if (mime.includes("image/jpeg") || mime.includes("image/jpg")) {
          embeddedImage = await pdfDoc.embedJpg(bytes);
        } else {
          embeddedImage = await pdfDoc.embedPng(bytes);
        }
      } else if (p.imageBytes) {
        embeddedImage = await pdfDoc.embedPng(p.imageBytes);
      }

      if (!embeddedImage) {
        throw new Error("PDF 페이지 이미지를 변환하지 못했습니다.");
      }

      const scale = Math.min(1, 1190 / Math.max(imgW, imgH));
      const pageW = Math.max(72, imgW * scale);
      const pageH = Math.max(72, imgH * scale);
      const page = pdfDoc.addPage([pageW, pageH]);

      page.drawImage(embeddedImage, {
        x: 0,
        y: 0,
        width: pageW,
        height: pageH,
      });

      const blocks = Array.isArray(p.blocks) ? p.blocks : [];
      for (const blk of blocks) {
        const box = blk && blk.box;
        if (!Array.isArray(box) || box.length < 4) continue;
        const safeText = sanitizeTextForFont(embeddedFont, blk.text);
        if (!safeText) continue;

        const xs = box.map((pt) => Number(pt[0]) * scale);
        const ys = box.map((pt) => Number(pt[1]) * scale);
        const x0 = Math.max(0, Math.min(...xs));
        const y0 = Math.max(0, Math.min(...ys));
        const x1 = Math.min(pageW, Math.max(...xs));
        const y1 = Math.min(pageH, Math.max(...ys));
        const boxW = Math.max(4, x1 - x0);
        const boxH = Math.max(4, y1 - y0);

        let fontSize = Math.max(4, boxH * 0.8);
        try {
          const measuredW = embeddedFont.widthOfTextAtSize(safeText, fontSize);
          if (measuredW > boxW * 1.1 && measuredW > 0) {
            fontSize = Math.max(3.5, fontSize * (boxW / measuredW));
          }
          page.drawText(safeText, {
            x: x0,
            y: Math.max(2, pageH - y1 + boxH * 0.14),
            size: fontSize,
            font: embeddedFont,
            color: rgb(0, 0, 0),
            opacity: 0,
          });
        } catch {
          // Skip glyphs rejected by subset table without aborting full PDF export
        }
      }
    }

    return pdfDoc.save();
  }

  global.PdfExporter = { buildSearchablePdf };
})(typeof self !== "undefined" ? self : window);
