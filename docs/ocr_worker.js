/* Web Worker for pure-JS document preprocessing & ONNX Runtime Web PP-OCR multilingual inference */
/* global importScripts, ort, ImgOps */
"use strict";

importScripts("./img_ops.js", "./vendor/ort/ort.wasm.min.js");

const OCR_BORDER_PADDING = 24;

const OCR_LANG_PROFILES = {
  ko: {
    label: "한국어+영어",
    recModel: "./models/korean_v5_rec.onnx",
    dictPath: "./models/korean_v5_dict.txt",
  },
  en: {
    label: "영어 전용",
    recModel: "./models/en_v5_rec.onnx",
    dictPath: "./models/en_v5_dict.txt",
  },
  ja: {
    label: "일본어+영어",
    recModel: "./models/ja_v3_rec.onnx",
    dictPath: "./models/ja_v3_dict.txt",
  },
  zh: {
    label: "중국어+영어",
    recModel: "./models/zh_v5_rec.onnx",
    dictPath: "./models/zh_v5_dict.txt",
  },
};

let detSessionPromise = null;
const recEngineCache = new Map();
let sessionInitQueue = Promise.resolve();

function serializeSessionInit(fn) {
  const next = sessionInitQueue.then(fn, fn);
  sessionInitQueue = next.catch(() => {});
  return next;
}

async function ensureDetSession() {
  if (detSessionPromise) return detSessionPromise;
  detSessionPromise = serializeSessionInit(async () => {
    postMessage({ type: "status", message: "공통 텍스트 검출 모델 로딩 중..." });
    ort.env.wasm.wasmPaths = new URL("./vendor/ort/", self.location.href).href;
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.simd = true;

    return ort.InferenceSession.create("./models/v5_mobile_det.onnx", {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
  }).catch((err) => {
    detSessionPromise = null;
    throw err;
  });
  return detSessionPromise;
}

async function ensureOcrEngine(ocrLang = "ko") {
  const lang = OCR_LANG_PROFILES[ocrLang] ? ocrLang : "ko";
  const profile = OCR_LANG_PROFILES[lang];
  const detSession = await ensureDetSession();

  if (recEngineCache.has(lang)) {
    const rec = await recEngineCache.get(lang);
    return { detSession, ...rec };
  }

  const recPromise = serializeSessionInit(async () => {
    postMessage({ type: "status", message: `${profile.label} 인식 모델 로딩 중...` });
    const dictText = await fetch(profile.dictPath).then((r) => {
      if (!r.ok) throw new Error(`${profile.label} 사전 파일을 불러오지 못했습니다.`);
      return r.text();
    });

    const recSession = await ort.InferenceSession.create(profile.recModel, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });

    const rawLines = dictText.replace(/\r\n/g, "\n").split("\n");
    if (rawLines.length > 0 && rawLines[rawLines.length - 1] === "") {
      rawLines.pop();
    }
    const charList = ["blank", ...rawLines, " "];
    return { recSession, charList, lang, label: profile.label };
  }).catch((err) => {
    recEngineCache.delete(lang);
    throw err;
  });

  recEngineCache.set(lang, recPromise);
  const rec = await recPromise;
  return { detSession, ...rec };
}

function runPreprocessPipeline(rgbaBuffer, width, height, { corners, rotateDeg, mode, autoDeskew }) {
  const srcRgba = new Uint8ClampedArray(rgbaBuffer);
  const sharpnessBefore = ImgOps.computeSharpnessScore(srcRgba, width, height);

  let working = ImgOps.warpPerspective(srcRgba, width, height, corners);
  if (((rotateDeg % 360) + 360) % 360 !== 0) {
    working = ImgOps.rotateImage(working.data, working.width, working.height, rotateDeg);
  }

  let deskewAngle = 0.0;
  if (autoDeskew && mode !== "original") {
    const deskewed = ImgOps.deskewImage(working.data, working.width, working.height);
    working = { data: deskewed.data, width: deskewed.width, height: deskewed.height };
    deskewAngle = deskewed.angle;
  }

  const processed = ImgOps.enhanceDocument(working.data, working.width, working.height, mode || "auto_scan");
  const sharpnessAfter = ImgOps.computeSharpnessScore(processed.data, processed.width, processed.height);

  return {
    data: processed.data,
    width: processed.width,
    height: processed.height,
    sharpnessBefore,
    sharpnessAfter,
    deskewAngle,
  };
}

async function detectTextBoxes(engine, paddedRgba, paddedW, paddedH) {
  const { detSession } = engine;
  const limitSide = 640;
  let ratio = 1.0;
  if (Math.min(paddedH, paddedW) < limitSide) {
    ratio = limitSide / Math.min(paddedH, paddedW);
  }
  const maxSide = 960;
  if (Math.max(paddedH, paddedW) * ratio > maxSide) {
    ratio = maxSide / Math.max(paddedH, paddedW);
  }

  const resizeH = Math.max(32, Math.round((paddedH * ratio) / 32) * 32);
  const resizeW = Math.max(32, Math.round((paddedW * ratio) / 32) * 32);

  const detRgba = ImgOps.resizeRgbaBilinear(paddedRgba, paddedW, paddedH, resizeW, resizeH);
  const plane = resizeH * resizeW;
  const detFloat = new Float32Array(3 * plane);
  const scale = 1.0 / 255.0;

  for (let i = 0; i < plane; i++) {
    const idx = i * 4;
    detFloat[i] = (detRgba[idx + 2] * scale - 0.5) / 0.5;
    detFloat[plane + i] = (detRgba[idx + 1] * scale - 0.5) / 0.5;
    detFloat[2 * plane + i] = (detRgba[idx] * scale - 0.5) / 0.5;
  }

  const inputName = detSession.inputNames[0];
  const outputName = detSession.outputNames[0];
  const tensor = new ort.Tensor("float32", detFloat, [1, 3, resizeH, resizeW]);
  let outputs = null;

  try {
    outputs = await detSession.run({ [inputName]: tensor });
    const probMap = outputs[outputName].data;
    return ImgOps.dbBoxesFromProbMap(probMap, resizeW, resizeH, paddedW, paddedH, 0.3, 0.45, 1.75);
  } finally {
    tensor.dispose();
    if (outputs && outputs[outputName]) {
      outputs[outputName].dispose();
    }
  }
}

async function recognizeCrops(engine, crops) {
  const { recSession, charList } = engine;
  const recH = 48;
  const inputName = recSession.inputNames[0];
  const outputName = recSession.outputNames[0];

  const indexed = crops.map((crop, idx) => ({
    idx,
    crop,
    whRatio: crop.width / Math.max(crop.height, 1),
  }));
  indexed.sort((a, b) => a.whRatio - b.whRatio);

  // Bucket crops with similar aspect ratios (<=1.4x spread, max 4 per batch) to avoid padding waste
  const batches = [];
  let current = [];
  for (const item of indexed) {
    if (
      current.length === 0 ||
      (current.length < 4 && item.whRatio / Math.max(current[0].whRatio, 0.5) <= 1.45)
    ) {
      current.push(item);
    } else {
      batches.push(current);
      current = [item];
    }
  }
  if (current.length) batches.push(current);

  const results = new Array(crops.length);
  let doneCount = 0;

  for (const slice of batches) {
    let maxWhRatio = 0;
    for (const item of slice) {
      if (item.whRatio > maxWhRatio) maxWhRatio = item.whRatio;
    }
    const rawW = Math.ceil(recH * maxWhRatio);
    const imgW = Math.max(64, Math.ceil(rawW / 16) * 16);
    const plane = recH * imgW;
    const batchFloat = new Float32Array(slice.length * 3 * plane);

    for (let b = 0; b < slice.length; b++) {
      const item = slice[b];
      const resizedW = Math.min(imgW, Math.max(1, Math.ceil(recH * item.whRatio)));
      const resized = ImgOps.resizeRgbaBilinear(
        item.crop.data,
        item.crop.width,
        item.crop.height,
        resizedW,
        recH
      );
      const bOffset = b * 3 * plane;
      for (let r = 0; r < recH; r++) {
        for (let c = 0; c < resizedW; c++) {
          const srcIdx = (r * resizedW + c) * 4;
          const dstPos = r * imgW + c;
          batchFloat[bOffset + dstPos] = (resized[srcIdx + 2] / 255.0 - 0.5) / 0.5;
          batchFloat[bOffset + plane + dstPos] = (resized[srcIdx + 1] / 255.0 - 0.5) / 0.5;
          batchFloat[bOffset + 2 * plane + dstPos] = (resized[srcIdx] / 255.0 - 0.5) / 0.5;
        }
      }
    }

    const tensor = new ort.Tensor("float32", batchFloat, [slice.length, 3, recH, imgW]);
    let outMap = null;
    try {
      outMap = await recSession.run({ [inputName]: tensor });
      const out = outMap[outputName];
      const [bCount, seqLen, numClasses] = out.dims;
      const logits = out.data;

      for (let b = 0; b < bCount; b++) {
        let prevIdx = -1;
        let text = "";
        let confSum = 0;
        let confCount = 0;
        const bBase = b * seqLen * numClasses;

        for (let t = 0; t < seqLen; t++) {
          const tBase = bBase + t * numClasses;
          let maxIdx = 0;
          let maxVal = logits[tBase];
          for (let k = 1; k < numClasses; k++) {
            const v = logits[tBase + k];
            if (v > maxVal) {
              maxVal = v;
              maxIdx = k;
            }
          }
          const isDuplicate = t > 0 && maxIdx === prevIdx;
          prevIdx = maxIdx;
          if (!isDuplicate && maxIdx !== 0) {
            text += charList[maxIdx] || "";
            confSum += maxVal;
            confCount++;
          }
        }

        const conf = confCount > 0 ? confSum / confCount : 0;
        results[slice[b].idx] = { text: text.trim(), confidence: conf };
      }
    } finally {
      tensor.dispose();
      if (outMap && outMap[outputName]) {
        outMap[outputName].dispose();
      }
    }

    doneCount += slice.length;
    postMessage({
      type: "status",
      message: `${engine.label || ""} 텍스트 인식 중 (${doneCount}/${indexed.length})...`,
    });
  }

  return results;
}

function groupBlocksIntoLines(blocks) {
  if (!blocks.length) return { orderedBlocks: [], text: "", lines: [] };

  const sortedByY = [...blocks].sort((a, b) => (a.cy !== b.cy ? a.cy - b.cy : a.xMin - b.xMin));
  const rows = [];

  for (const blk of sortedByY) {
    let placed = false;
    for (const row of rows) {
      const rowCy = row.reduce((acc, item) => acc + item.cy, 0) / row.length;
      const rowH = row.reduce((acc, item) => acc + item.h, 0) / row.length;
      const tol = Math.max(10, Math.min(rowH, blk.h) * 0.55);
      if (Math.abs(blk.cy - rowCy) <= tol) {
        row.push(blk);
        placed = true;
        break;
      }
    }
    if (!placed) rows.push([blk]);
  }

  rows.sort((a, b) => Math.min(...a.map((i) => i.yMin)) - Math.min(...b.map((i) => i.yMin)));

  const orderedBlocks = [];
  const lines = [];
  for (const row of rows) {
    row.sort((a, b) => a.xMin - b.xMin);
    orderedBlocks.push(...row);

    let lineStr = "";
    let prevXMax = null;
    for (const item of row) {
      if (prevXMax !== null) {
        const gap = item.xMin - prevXMax;
        lineStr += (gap > item.h * 1.8 ? "   " : " ") + item.text;
      } else {
        lineStr += item.text;
      }
      prevXMax = item.xMax;
    }
    lines.push(lineStr);
  }

  return { orderedBlocks, text: lines.join("\n"), lines };
}

async function runFullOcr(engine, rgba, origW, origH) {
  const padded = ImgOps.addWhitePadding(rgba, origW, origH, OCR_BORDER_PADDING);
  const t0 = performance.now();

  postMessage({ type: "status", message: "텍스트 영역 검출 중..." });
  const detBoxes = await detectTextBoxes(engine, padded.data, padded.width, padded.height);
  if (!detBoxes.length) {
    return {
      text: "",
      lines: [],
      blocks: [],
      stats: {
        block_count: 0,
        line_count: 0,
        avg_confidence: 0,
        elapsed_ms: Math.round(performance.now() - t0),
        image_width: origW,
        image_height: origH,
      },
    };
  }

  const validBoxes = [];
  const crops = [];
  for (const box of detBoxes) {
    const cropped = ImgOps.cropRotatedBox(padded.data, padded.width, padded.height, box);
    if (cropped) {
      validBoxes.push(box);
      crops.push(cropped);
    }
  }

  if (!crops.length) {
    return {
      text: "",
      lines: [],
      blocks: [],
      stats: {
        block_count: 0,
        line_count: 0,
        avg_confidence: 0,
        elapsed_ms: Math.round(performance.now() - t0),
        image_width: origW,
        image_height: origH,
      },
    };
  }

  const recResults = await recognizeCrops(engine, crops);
  const blocks = [];
  for (let i = 0; i < validBoxes.length; i++) {
    const rec = recResults[i];
    if (!rec || !rec.text || rec.confidence < 0.45) continue;

    const adjBox = validBoxes[i].map(([px, py]) => [
      Math.min(origW, Math.max(0, Math.round(px - OCR_BORDER_PADDING))),
      Math.min(origH, Math.max(0, Math.round(py - OCR_BORDER_PADDING))),
    ]);
    const xs = adjBox.map((p) => p[0]);
    const ys = adjBox.map((p) => p[1]);
    const xMin = Math.min(...xs);
    const xMax = Math.max(...xs);
    const yMin = Math.min(...ys);
    const yMax = Math.max(...ys);

    blocks.push({
      box: adjBox,
      text: rec.text,
      confidence: Math.round(rec.confidence * 10000) / 10000,
      xMin,
      yMin,
      xMax,
      yMax,
      cy: (yMin + yMax) * 0.5,
      h: Math.max(1, yMax - yMin),
    });
  }

  const { orderedBlocks, text, lines } = groupBlocksIntoLines(blocks);
  const publicBlocks = orderedBlocks.map((b, idx) => ({
    id: idx,
    box: b.box,
    text: b.text,
    confidence: b.confidence,
  }));
  const avgConf = publicBlocks.length
    ? Math.round((publicBlocks.reduce((acc, b) => acc + b.confidence, 0) / publicBlocks.length) * 10000) / 10000
    : 0;

  return {
    text,
    lines,
    blocks: publicBlocks,
    stats: {
      block_count: publicBlocks.length,
      line_count: lines.length,
      avg_confidence: avgConf,
      elapsed_ms: Math.round(performance.now() - t0),
      image_width: origW,
      image_height: origH,
      ocr_lang: engine.lang || "ko",
    },
  };
}

self.onmessage = async (evt) => {
  const { id, action, payload } = evt.data;
  try {
    if (action === "init") {
      await ensureOcrEngine((payload && payload.ocrLang) || "ko");
      postMessage({ id, ok: true, result: { ready: true } });
      return;
    }

    if (action === "detect-corners") {
      const src = new Uint8ClampedArray(payload.buffer);
      const sharpness = ImgOps.computeSharpnessScore(src, payload.width, payload.height);
      const cornerInfo = ImgOps.detectDocumentCorners(src, payload.width, payload.height);
      postMessage({
        id,
        ok: true,
        result: {
          width: payload.width,
          height: payload.height,
          sharpness,
          detected: cornerInfo.detected,
          corners: cornerInfo.corners,
        },
      });
      return;
    }

    if (action === "preview" || action === "ocr") {
      if (action === "ocr" && payload.skipPreprocess) {
        const rawData = new Uint8ClampedArray(payload.buffer);
        const engine = await ensureOcrEngine(payload.ocrLang || "ko");
        const ocrRes = await runFullOcr(engine, rawData, payload.width, payload.height);
        const sharp = ImgOps.computeSharpnessScore(rawData, payload.width, payload.height);
        ocrRes.stats.sharpness_before = sharp;
        ocrRes.stats.sharpness_after = sharp;
        ocrRes.stats.deskew_angle = 0;

        postMessage({
          id,
          ok: true,
          result: {
            ...ocrRes,
            width: payload.width,
            height: payload.height,
          },
        });
        return;
      }

      const prep = runPreprocessPipeline(payload.buffer, payload.width, payload.height, payload);
      if (action === "preview") {
        const outBuf = prep.data.buffer.slice(0);
        postMessage(
          {
            id,
            ok: true,
            result: {
              buffer: outBuf,
              width: prep.width,
              height: prep.height,
              sharpness_before: prep.sharpnessBefore,
              sharpness_after: prep.sharpnessAfter,
              deskew_angle: prep.deskewAngle,
            },
          },
          [outBuf]
        );
        return;
      }

      const engine = await ensureOcrEngine(payload.ocrLang || "ko");
      const ocrRes = await runFullOcr(engine, prep.data, prep.width, prep.height);
      ocrRes.stats.sharpness_before = prep.sharpnessBefore;
      ocrRes.stats.sharpness_after = prep.sharpnessAfter;
      ocrRes.stats.deskew_angle = prep.deskewAngle;

      const outBuf = prep.data.buffer.slice(0);
      postMessage(
        {
          id,
          ok: true,
          result: {
            ...ocrRes,
            buffer: outBuf,
            width: prep.width,
            height: prep.height,
          },
        },
        [outBuf]
      );
      return;
    }

    throw new Error(`알 수 없는 작업 요청: ${action}`);
  } catch (err) {
    postMessage({ id, ok: false, error: err && err.message ? err.message : String(err) });
  }
};
