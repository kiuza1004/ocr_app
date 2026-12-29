/* Pure TypedArray image processing & geometry library for browser OCR (zero WASM overhead). */
(function (root) {
  "use strict";

  const MAX_WORKING_SIDE = 2400;
  const MIN_ENHANCED_SHORT_SIDE = 1100;

  function toGrayscale(rgba, w, h) {
    const gray = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
    }
    return gray;
  }

  function resizeRgbaBilinear(rgba, w, h, tw, th) {
    if (w === tw && h === th) return new Uint8ClampedArray(rgba);
    const out = new Uint8ClampedArray(tw * th * 4);
    const xRatio = w / tw;
    const yRatio = h / th;

    for (let y = 0; y < th; y++) {
      const sy = Math.min(h - 1, Math.max(0, (y + 0.5) * yRatio - 0.5));
      const y0 = Math.floor(sy);
      const y1 = Math.min(h - 1, y0 + 1);
      const wy = sy - y0;
      const wy0 = 1 - wy;

      for (let x = 0; x < tw; x++) {
        const sx = Math.min(w - 1, Math.max(0, (x + 0.5) * xRatio - 0.5));
        const x0 = Math.floor(sx);
        const x1 = Math.min(w - 1, x0 + 1);
        const wx = sx - x0;
        const wx0 = 1 - wx;

        const w00 = wx0 * wy0;
        const w10 = wx * wy0;
        const w01 = wx0 * wy;
        const w11 = wx * wy;

        const i00 = (y0 * w + x0) * 4;
        const i10 = (y0 * w + x1) * 4;
        const i01 = (y1 * w + x0) * 4;
        const i11 = (y1 * w + x1) * 4;
        const o = (y * tw + x) * 4;

        out[o] = rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11;
        out[o + 1] = rgba[i00 + 1] * w00 + rgba[i10 + 1] * w10 + rgba[i01 + 1] * w01 + rgba[i11 + 1] * w11;
        out[o + 2] = rgba[i00 + 2] * w00 + rgba[i10 + 2] * w10 + rgba[i01 + 2] * w01 + rgba[i11 + 2] * w11;
        out[o + 3] = 255;
      }
    }
    return out;
  }

  function resizeGrayBilinear(gray, w, h, tw, th) {
    if (w === tw && h === th) return new Uint8Array(gray);
    const out = new Uint8Array(tw * th);
    const xRatio = w / tw;
    const yRatio = h / th;
    for (let y = 0; y < th; y++) {
      const sy = Math.min(h - 1, Math.max(0, (y + 0.5) * yRatio - 0.5));
      const y0 = Math.floor(sy);
      const y1 = Math.min(h - 1, y0 + 1);
      const wy = sy - y0;
      for (let x = 0; x < tw; x++) {
        const sx = Math.min(w - 1, Math.max(0, (x + 0.5) * xRatio - 0.5));
        const x0 = Math.floor(sx);
        const x1 = Math.min(w - 1, x0 + 1);
        const wx = sx - x0;
        const v =
          gray[y0 * w + x0] * (1 - wx) * (1 - wy) +
          gray[y0 * w + x1] * wx * (1 - wy) +
          gray[y1 * w + x0] * (1 - wx) * wy +
          gray[y1 * w + x1] * wx * wy;
        out[y * tw + x] = v | 0;
      }
    }
    return out;
  }

  function boxBlurGray(gray, w, h, radius) {
    const tmp = new Float32Array(w * h);
    const out = new Uint8Array(w * h);
    const kSize = radius * 2 + 1;

    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let dx = -radius; dx <= radius; dx++) {
        const sx = Math.min(w - 1, Math.max(0, dx));
        sum += gray[row + sx];
      }
      for (let x = 0; x < w; x++) {
        tmp[row + x] = sum / kSize;
        const xAdd = Math.min(w - 1, x + radius + 1);
        const xSub = Math.max(0, x - radius);
        sum += gray[row + xAdd] - gray[row + xSub];
      }
    }

    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const sy = Math.min(h - 1, Math.max(0, dy));
        sum += tmp[sy * w + x];
      }
      for (let y = 0; y < h; y++) {
        out[y * w + x] = Math.min(255, Math.max(0, Math.round(sum / kSize)));
        const yAdd = Math.min(h - 1, y + radius + 1);
        const ySub = Math.max(0, y - radius);
        sum += tmp[yAdd * w + x] - tmp[ySub * w + x];
      }
    }
    return out;
  }

  function morphCloseGray(gray, w, h, radius) {
    const dilated = new Uint8Array(w * h);
    const eroded = new Uint8Array(w * h);

    // Separable max filter (dilation)
    const tmp = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let m = 0;
        const x0 = Math.max(0, x - radius);
        const x1 = Math.min(w - 1, x + radius);
        for (let sx = x0; sx <= x1; sx++) {
          if (gray[row + sx] > m) m = gray[row + sx];
        }
        tmp[row + x] = m;
      }
    }
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(h - 1, y + radius);
      for (let x = 0; x < w; x++) {
        let m = 0;
        for (let sy = y0; sy <= y1; sy++) {
          if (tmp[sy * w + x] > m) m = tmp[sy * w + x];
        }
        dilated[y * w + x] = m;
      }
    }

    // Separable min filter (erosion)
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let m = 255;
        const x0 = Math.max(0, x - radius);
        const x1 = Math.min(w - 1, x + radius);
        for (let sx = x0; sx <= x1; sx++) {
          if (dilated[row + sx] < m) m = dilated[row + sx];
        }
        tmp[row + x] = m;
      }
    }
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(h - 1, y + radius);
      for (let x = 0; x < w; x++) {
        let m = 255;
        for (let sy = y0; sy <= y1; sy++) {
          if (tmp[sy * w + x] < m) m = tmp[sy * w + x];
        }
        eroded[y * w + x] = m;
      }
    }
    return eroded;
  }

  function computeSharpnessScore(rgba, w, h) {
    const scale = Math.min(1, 1000 / Math.max(w, h, 1));
    const sw = Math.max(8, Math.round(w * scale));
    const sh = Math.max(8, Math.round(h * scale));
    const scaled = scale < 1 ? resizeRgbaBilinear(rgba, w, h, sw, sh) : rgba;
    const gray = toGrayscale(scaled, sw, sh);

    let sum = 0;
    let sumSq = 0;
    let count = 0;
    for (let y = 1; y < sh - 1; y++) {
      const r = y * sw;
      for (let x = 1; x < sw - 1; x++) {
        const i = r + x;
        const lap =
          gray[i - sw] + gray[i - 1] - 4 * gray[i] + gray[i + 1] + gray[i + sw];
        sum += lap;
        sumSq += lap * lap;
        count++;
      }
    }
    if (!count) return 0;
    const mean = sum / count;
    const variance = Math.max(0, sumSq / count - mean * mean);
    return Math.round(variance * 100) / 100;
  }

  function orderQuadPoints(pts) {
    const sums = pts.map((p) => p[0] + p[1]);
    const diffs = pts.map((p) => p[1] - p[0]);
    let minSum = 0, maxSum = 0, minDiff = 0, maxDiff = 0;
    for (let i = 1; i < 4; i++) {
      if (sums[i] < sums[minSum]) minSum = i;
      if (sums[i] > sums[maxSum]) maxSum = i;
      if (diffs[i] < diffs[minDiff]) minDiff = i;
      if (diffs[i] > diffs[maxDiff]) maxDiff = i;
    }
    return [pts[minSum], pts[minDiff], pts[maxSum], pts[maxDiff]];
  }

  function convexHull(points) {
    if (points.length <= 3) return points.slice();
    const pts = points.slice().sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

    const lower = [];
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
        lower.pop();
      }
      lower.push(p);
    }
    const upper = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
        upper.pop();
      }
      upper.push(p);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  function polygonArea(pts) {
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      area += x1 * y2 - x2 * y1;
    }
    return Math.abs(area) * 0.5;
  }

  function simplifyClosedPolygon(hull, targetCount) {
    let pts = hull.slice();
    while (pts.length > targetCount) {
      let minDropArea = Infinity;
      let dropIdx = -1;
      for (let i = 0; i < pts.length; i++) {
        const prev = pts[(i - 1 + pts.length) % pts.length];
        const curr = pts[i];
        const next = pts[(i + 1) % pts.length];
        const triArea = Math.abs(
          (prev[0] * (curr[1] - next[1]) +
            curr[0] * (next[1] - prev[1]) +
            next[0] * (prev[1] - curr[1])) *
            0.5
        );
        if (triArea < minDropArea) {
          minDropArea = triArea;
          dropIdx = i;
        }
      }
      if (dropIdx === -1) break;
      pts.splice(dropIdx, 1);
    }
    return pts;
  }

  function detectDocumentCorners(rgba, w, h) {
    const scale = Math.min(1, 360 / Math.max(w, h, 1));
    const sw = Math.max(32, Math.round(w * scale));
    const sh = Math.max(32, Math.round(h * scale));
    const small = scale < 1 ? resizeRgbaBilinear(rgba, w, h, sw, sh) : rgba;
    const gray = morphCloseGray(toGrayscale(small, sw, sh), sw, sh, 4);
    const blurred = boxBlurGray(gray, sw, sh, 2);

    // Sobel gradient magnitude
    const grad = new Uint16Array(sw * sh);
    let maxGrad = 0;
    for (let y = 1; y < sh - 1; y++) {
      for (let x = 1; x < sw - 1; x++) {
        const i = y * sw + x;
        const gx =
          -blurred[i - sw - 1] + blurred[i - sw + 1] -
          2 * blurred[i - 1] + 2 * blurred[i + 1] -
          blurred[i + sw - 1] + blurred[i + sw + 1];
        const gy =
          -blurred[i - sw - 1] - 2 * blurred[i - sw] - blurred[i - sw + 1] +
          blurred[i + sw - 1] + 2 * blurred[i + sw] + blurred[i + sw + 1];
        const mag = Math.abs(gx) + Math.abs(gy);
        grad[i] = mag;
        if (mag > maxGrad) maxGrad = mag;
      }
    }

    const imgArea = sw * sh;
    const thresh = Math.max(70, maxGrad * 0.22);
    const visited = new Uint8Array(sw * sh);
    const queue = new Int32Array(sw * sh);
    let bestQuad = null;
    let bestArea = 0;

    for (let y = 2; y < sh - 2; y++) {
      for (let x = 2; x < sw - 2; x++) {
        const start = y * sw + x;
        if (visited[start] || grad[start] < thresh) continue;

        let head = 0;
        let tail = 0;
        queue[tail++] = start;
        visited[start] = 1;
        const compPts = [];

        while (head < tail) {
          const idx = queue[head++];
          const px = idx % sw;
          const py = (idx / sw) | 0;
          compPts.push([px, py]);

          for (let dy = -2; dy <= 2; dy++) {
            const ny = py + dy;
            if (ny <= 0 || ny >= sh - 1) continue;
            for (let dx = -2; dx <= 2; dx++) {
              const nx = px + dx;
              if (nx <= 0 || nx >= sw - 1) continue;
              const nIdx = ny * sw + nx;
              if (!visited[nIdx] && grad[nIdx] >= thresh) {
                visited[nIdx] = 1;
                queue[tail++] = nIdx;
              }
            }
          }
        }

        if (compPts.length < 40) continue;
        const hull = convexHull(compPts);
        if (hull.length < 4) continue;
        const quad = simplifyClosedPolygon(hull, 4);
        if (quad.length !== 4) continue;
        const area = polygonArea(quad);
        if (area >= imgArea * 0.15 && area <= imgArea * 0.97 && area > bestArea) {
          bestArea = area;
          bestQuad = quad;
        }
      }
    }

    if (!bestQuad) {
      return {
        detected: false,
        corners: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
      };
    }

    const ordered = orderQuadPoints(bestQuad);
    return {
      detected: true,
      corners: ordered.map(([x, y]) => [
        Math.round(Math.min(1, Math.max(0, x / sw)) * 10000) / 10000,
        Math.round(Math.min(1, Math.max(0, y / sh)) * 10000) / 10000,
      ]),
    };
  }

  function solveLinearSystem(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let col = 0; col < n; col++) {
      let maxRow = col;
      for (let r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) maxRow = r;
      }
      const tmp = M[col];
      M[col] = M[maxRow];
      M[maxRow] = tmp;

      const pivot = M[col][col];
      if (Math.abs(pivot) < 1e-12) throw new Error("특이 행렬로 원근 변환을 계산할 수 없습니다.");
      for (let c = col; c <= n; c++) M[col][c] /= pivot;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const factor = M[r][col];
        for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
      }
    }
    return M.map((row) => row[n]);
  }

  // Maps destination (u, v) -> source (x, y)
  function computeHomography(dstPts, srcPts) {
    const A = [];
    const b = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = dstPts[i];
      const [x, y] = srcPts[i];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
      b.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
      b.push(y);
    }
    const h = solveLinearSystem(A, b);
    return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1.0];
  }

  function warpByQuadPixels(rgba, w, h, srcPts, targetW, targetH) {
    const dstPts = [
      [0, 0],
      [targetW - 1, 0],
      [targetW - 1, targetH - 1],
      [0, targetH - 1],
    ];
    const H = computeHomography(dstPts, srcPts);
    const out = new Uint8ClampedArray(targetW * targetH * 4);

    for (let v = 0; v < targetH; v++) {
      const h01v = H[1] * v + H[2];
      const h34v = H[4] * v + H[5];
      const h67v = H[7] * v + H[8];

      for (let u = 0; u < targetW; u++) {
        const denom = H[6] * u + h67v;
        const sx = Math.min(w - 1, Math.max(0, (H[0] * u + h01v) / denom));
        const sy = Math.min(h - 1, Math.max(0, (H[3] * u + h34v) / denom));

        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const x1 = Math.min(w - 1, x0 + 1);
        const y1 = Math.min(h - 1, y0 + 1);
        const wx = sx - x0;
        const wy = sy - y0;
        const w00 = (1 - wx) * (1 - wy);
        const w10 = wx * (1 - wy);
        const w01 = (1 - wx) * wy;
        const w11 = wx * wy;

        const i00 = (y0 * w + x0) * 4;
        const i10 = (y0 * w + x1) * 4;
        const i01 = (y1 * w + x0) * 4;
        const i11 = (y1 * w + x1) * 4;
        const o = (v * targetW + u) * 4;

        out[o] = rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11;
        out[o + 1] = rgba[i00 + 1] * w00 + rgba[i10 + 1] * w10 + rgba[i01 + 1] * w01 + rgba[i11 + 1] * w11;
        out[o + 2] = rgba[i00 + 2] * w00 + rgba[i10 + 2] * w10 + rgba[i01 + 2] * w01 + rgba[i11 + 2] * w11;
        out[o + 3] = 255;
      }
    }
    return { data: out, width: targetW, height: targetH };
  }

  function isFullFrameCorners(corners) {
    const def = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    return corners.every((c, i) => Math.abs(c[0] - def[i][0]) <= 0.01 && Math.abs(c[1] - def[i][1]) <= 0.01);
  }

  function warpPerspective(rgba, w, h, cornersNorm) {
    if (!cornersNorm || cornersNorm.length !== 4 || isFullFrameCorners(cornersNorm)) {
      return { data: new Uint8ClampedArray(rgba), width: w, height: h };
    }
    const pts = cornersNorm.map(([nx, ny]) => [
      Math.min(1, Math.max(0, nx)) * (w - 1),
      Math.min(1, Math.max(0, ny)) * (h - 1),
    ]);
    const ordered = orderQuadPoints(pts);
    const [tl, tr, br, bl] = ordered;

    let targetW = Math.round(Math.max(Math.hypot(tr[0] - tl[0], tr[1] - tl[1]), Math.hypot(br[0] - bl[0], br[1] - bl[1])));
    let targetH = Math.round(Math.max(Math.hypot(bl[0] - tl[0], bl[1] - tl[1]), Math.hypot(br[0] - tr[0], br[1] - tr[1])));
    if (targetW < 32 || targetH < 32) {
      throw new Error("선택된 문서 영역이 너무 작습니다.");
    }
    const maxSide = Math.max(targetW, targetH);
    if (maxSide > MAX_WORKING_SIDE) {
      const r = MAX_WORKING_SIDE / maxSide;
      targetW = Math.max(32, Math.round(targetW * r));
      targetH = Math.max(32, Math.round(targetH * r));
    }
    return warpByQuadPixels(rgba, w, h, ordered, targetW, targetH);
  }

  function rotateImage(rgba, w, h, angleDeg) {
    const norm = ((angleDeg % 360) + 360) % 360;
    if (norm === 0) return { data: new Uint8ClampedArray(rgba), width: w, height: h };
    if (norm === 180) {
      const out = new Uint8ClampedArray(rgba.length);
      const total = w * h;
      for (let i = 0; i < total; i++) {
        const s = i * 4;
        const d = (total - 1 - i) * 4;
        out[d] = rgba[s];
        out[d + 1] = rgba[s + 1];
        out[d + 2] = rgba[s + 2];
        out[d + 3] = 255;
      }
      return { data: out, width: w, height: h };
    }
    const tw = h;
    const th = w;
    const out = new Uint8ClampedArray(tw * th * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const s = (y * w + x) * 4;
        const nx = norm === 90 ? h - 1 - y : y;
        const ny = norm === 90 ? x : w - 1 - x;
        const d = (ny * tw + nx) * 4;
        out[d] = rgba[s];
        out[d + 1] = rgba[s + 1];
        out[d + 2] = rgba[s + 2];
        out[d + 3] = 255;
      }
    }
    return { data: out, width: tw, height: th };
  }

  function otsuThreshold(gray) {
    const hist = new Int32Array(256);
    for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
    const total = gray.length;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0;
    let wB = 0;
    let maxVar = 0;
    let thresh = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const v = wB * wF * (mB - mF) * (mB - mF);
      if (v > maxVar) {
        maxVar = v;
        thresh = t;
      }
    }
    return thresh;
  }

  function deskewImage(rgba, w, h, maxSkewDeg = 10.0) {
    const scale = Math.min(1, 360 / Math.max(w, h, 1));
    const sw = Math.max(32, Math.round(w * scale));
    const sh = Math.max(32, Math.round(h * scale));
    const small = scale < 1 ? resizeRgbaBilinear(rgba, w, h, sw, sh) : rgba;
    const gray = toGrayscale(small, sw, sh);
    const t = otsuThreshold(gray);

    const fg = new Uint8Array(sw * sh);
    let fgCount = 0;
    for (let i = 0; i < gray.length; i++) {
      if (gray[i] < t) {
        fg[i] = 1;
        fgCount++;
      }
    }
    if (fgCount < 40) return { data: new Uint8ClampedArray(rgba), width: w, height: h, angle: 0 };

    function scoreAngle(deg) {
      const rad = (deg * Math.PI) / 180;
      const cosA = Math.cos(rad);
      const sinA = Math.sin(rad);
      const cx = sw * 0.5;
      const cy = sh * 0.5;
      const bins = new Int32Array(sh + 40);
      for (let y = 0; y < sh; y += 2) {
        for (let x = 0; x < sw; x += 2) {
          if (!fg[y * sw + x]) continue;
          const ry = Math.round((x - cx) * (-sinA) + (y - cy) * cosA + cy + 20);
          if (ry >= 0 && ry < bins.length) bins[ry]++;
        }
      }
      let energy = 0;
      for (let i = 0; i < bins.length; i++) energy += bins[i] * bins[i];
      return energy;
    }

    let bestAngle = 0;
    let bestScore = scoreAngle(0);
    for (let a = -maxSkewDeg; a <= maxSkewDeg; a += 1.0) {
      const s = scoreAngle(a);
      if (s > bestScore) {
        bestScore = s;
        bestAngle = a;
      }
    }
    const fineStart = Math.max(-maxSkewDeg, bestAngle - 1.0);
    const fineEnd = Math.min(maxSkewDeg, bestAngle + 1.0);
    for (let a = fineStart; a <= fineEnd; a += 0.25) {
      const s = scoreAngle(a);
      if (s > bestScore) {
        bestScore = s;
        bestAngle = a;
      }
    }

    if (Math.abs(bestAngle) < 0.5) {
      return { data: new Uint8ClampedArray(rgba), width: w, height: h, angle: 0 };
    }

    const rad = (bestAngle * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);
    const newW = Math.round(h * Math.abs(sinA) + w * Math.abs(cosA));
    const newH = Math.round(h * Math.abs(cosA) + w * Math.abs(sinA));
    const out = new Uint8ClampedArray(newW * newH * 4);
    const cx = w * 0.5;
    const cy = h * 0.5;
    const ncx = newW * 0.5;
    const ncy = newH * 0.5;

    for (let y = 0; y < newH; y++) {
      const dy = y - ncy;
      for (let x = 0; x < newW; x++) {
        const dx = x - ncx;
        const sx = Math.min(w - 1, Math.max(0, dx * cosA - dy * sinA + cx));
        const sy = Math.min(h - 1, Math.max(0, dx * sinA + dy * cosA + cy));
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const x1 = Math.min(w - 1, x0 + 1);
        const y1 = Math.min(h - 1, y0 + 1);
        const wx = sx - x0;
        const wy = sy - y0;
        const w00 = (1 - wx) * (1 - wy);
        const w10 = wx * (1 - wy);
        const w01 = (1 - wx) * wy;
        const w11 = wx * wy;
        const i00 = (y0 * w + x0) * 4;
        const i10 = (y0 * w + x1) * 4;
        const i01 = (y1 * w + x0) * 4;
        const i11 = (y1 * w + x1) * 4;
        const o = (y * newW + x) * 4;
        out[o] = rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11;
        out[o + 1] = rgba[i00 + 1] * w00 + rgba[i10 + 1] * w10 + rgba[i01 + 1] * w01 + rgba[i11 + 1] * w11;
        out[o + 2] = rgba[i00 + 2] * w00 + rgba[i10 + 2] * w10 + rgba[i01 + 2] * w01 + rgba[i11 + 2] * w11;
        out[o + 3] = 255;
      }
    }
    return { data: out, width: newW, height: newH, angle: Math.round(bestAngle * 100) / 100 };
  }

  function ensureCrispResolution(rgba, w, h) {
    const shortSide = Math.min(w, h);
    const longSide = Math.max(w, h);
    if (longSide > MAX_WORKING_SIDE) {
      const s = MAX_WORKING_SIDE / longSide;
      const tw = Math.max(1, Math.round(w * s));
      const th = Math.max(1, Math.round(h * s));
      return { data: resizeRgbaBilinear(rgba, w, h, tw, th), width: tw, height: th };
    }
    if (shortSide < MIN_ENHANCED_SHORT_SIDE) {
      let s = Math.min(2.2, MIN_ENHANCED_SHORT_SIDE / Math.max(shortSide, 1));
      if (longSide * s > MAX_WORKING_SIDE) s = MAX_WORKING_SIDE / Math.max(longSide, 1);
      if (s > 1.05) {
        const tw = Math.max(1, Math.round(w * s));
        const th = Math.max(1, Math.round(h * s));
        return { data: resizeRgbaBilinear(rgba, w, h, tw, th), width: tw, height: th };
      }
    }
    return { data: new Uint8ClampedArray(rgba), width: w, height: h };
  }

  function unsharpMaskRgba(rgba, w, h, amount = 0.38) {
    const out = new Uint8ClampedArray(rgba.length);
    for (let y = 0; y < h; y++) {
      const ym = Math.max(0, y - 1);
      const yp = Math.min(h - 1, y + 1);
      for (let x = 0; x < w; x++) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(w - 1, x + 1);
        const c = (y * w + x) * 4;
        const n = (ym * w + x) * 4;
        const s = (yp * w + x) * 4;
        const l = (y * w + xm) * 4;
        const r = (y * w + xp) * 4;
        for (let k = 0; k < 3; k++) {
          const blur = (rgba[c + k] * 4 + rgba[n + k] + rgba[s + k] + rgba[l + k] + rgba[r + k]) * 0.125;
          const v = rgba[c + k] + amount * (rgba[c + k] - blur);
          out[c + k] = v >= 255 ? 255 : v <= 0 ? 0 : v | 0;
        }
        out[c + 3] = 255;
      }
    }
    return out;
  }

  function enhanceDocument(rgba, w, h, mode) {
    const res = ensureCrispResolution(rgba, w, h);
    const dw = res.width;
    const dh = res.height;
    const src = res.data;
    if (mode === "original") return res;

    if (mode === "color_clear") {
      const out = new Uint8ClampedArray(src.length);
      for (let i = 0; i < src.length; i += 4) {
        for (let k = 0; k < 3; k++) {
          const v = (src[i + k] - 128) * 1.16 + 132;
          out[i + k] = v >= 255 ? 255 : v <= 0 ? 0 : v | 0;
        }
        out[i + 3] = 255;
      }
      return { data: unsharpMaskRgba(out, dw, dh, 0.34), width: dw, height: dh };
    }

    // Illumination normalization for auto_scan & bw_scan
    const lum = toGrayscale(src, dw, dh);
    const smallW = Math.max(24, (dw / 6) | 0);
    const smallH = Math.max(24, (dh / 6) | 0);
    const lumSmall = resizeGrayBilinear(lum, dw, dh, smallW, smallH);
    const k = Math.max(5, Math.min(18, (Math.min(smallW, smallH) / 10) | 0));
    const closed = morphCloseGray(lumSmall, smallW, smallH, k);
    const bgSmall = boxBlurGray(closed, smallW, smallH, Math.max(3, (k / 2) | 0));
    const bg = resizeGrayBilinear(bgSmall, smallW, smallH, dw, dh);

    if (mode === "bw_scan") {
      // Integral-image adaptive thresholding blended with normalized luminance
      const norm = new Uint8Array(dw * dh);
      const integral = new Float64Array((dw + 1) * (dh + 1));
      for (let y = 0; y < dh; y++) {
        let rowSum = 0;
        for (let x = 0; x < dw; x++) {
          const idx = y * dw + x;
          const denom = bg[idx] > 20 ? bg[idx] : 20;
          const n = Math.min(255, Math.max(0, (lum[idx] / denom) * 244.0));
          norm[idx] = n;
          rowSum += n;
          integral[(y + 1) * (dw + 1) + (x + 1)] = integral[y * (dw + 1) + (x + 1)] + rowSum;
        }
      }
      const rad = Math.max(10, (Math.min(dw, dh) / 48) | 0);
      const out = new Uint8ClampedArray(src.length);
      for (let y = 0; y < dh; y++) {
        const y0 = Math.max(0, y - rad);
        const y1 = Math.min(dh - 1, y + rad);
        for (let x = 0; x < dw; x++) {
          const x0 = Math.max(0, x - rad);
          const x1 = Math.min(dw - 1, x + rad);
          const cnt = (x1 - x0 + 1) * (y1 - y0 + 1);
          const sum =
            integral[(y1 + 1) * (dw + 1) + (x1 + 1)] -
            integral[y0 * (dw + 1) + (x1 + 1)] -
            integral[(y1 + 1) * (dw + 1) + x0] +
            integral[y0 * (dw + 1) + x0];
          const mean = sum / cnt;
          const n = norm[y * dw + x];
          const bin = n < mean - 10 ? 0 : 255;
          const blended = Math.min(255, Math.max(0, (n * 0.45 + bin * 0.55 - 18) * 1.15));
          const p = (y * dw + x) * 4;
          out[p] = blended;
          out[p + 1] = blended;
          out[p + 2] = blended;
          out[p + 3] = 255;
        }
      }
      return { data: unsharpMaskRgba(out, dw, dh, 0.25), width: dw, height: dh };
    }

    // auto_scan: scale RGB by illumination ratio so paper turns clean white while ink stays crisp
    const out = new Uint8ClampedArray(src.length);
    for (let i = 0, p = 0; i < lum.length; i++, p += 4) {
      const denom = bg[i] > 20 ? bg[i] : 20;
      const targetL = Math.min(255, (lum[i] / denom) * 246.0);
      const contrastL = targetL < 200 ? targetL * 0.92 : Math.min(255, 200 + (targetL - 200) * 1.15);
      const ratio = lum[i] > 4 ? contrastL / lum[i] : 1.0;
      out[p] = Math.min(255, Math.max(0, src[p] * ratio)) | 0;
      out[p + 1] = Math.min(255, Math.max(0, src[p + 1] * ratio)) | 0;
      out[p + 2] = Math.min(255, Math.max(0, src[p + 2] * ratio)) | 0;
      out[p + 3] = 255;
    }
    return { data: unsharpMaskRgba(out, dw, dh, 0.36), width: dw, height: dh };
  }

  function addWhitePadding(rgba, w, h, pad) {
    const pw = w + pad * 2;
    const ph = h + pad * 2;
    const out = new Uint8ClampedArray(pw * ph * 4);
    out.fill(255);
    for (let y = 0; y < h; y++) {
      const srcOff = y * w * 4;
      const dstOff = ((y + pad) * pw + pad) * 4;
      out.set(rgba.subarray(srcOff, srcOff + w * 4), dstOff);
    }
    return { data: out, width: pw, height: ph };
  }

  // Exact minimum-area rotated bounding rect via rotating calipers on convex hull
  function minAreaRectFromPoints(points) {
    const hull = convexHull(points);
    if (hull.length === 0) return null;
    if (hull.length === 1) return { cx: hull[0][0], cy: hull[0][1], w: 1, h: 1, angle: 0 };
    if (hull.length === 2) {
      const dx = hull[1][0] - hull[0][0];
      const dy = hull[1][1] - hull[0][1];
      return {
        cx: (hull[0][0] + hull[1][0]) * 0.5,
        cy: (hull[0][1] + hull[1][1]) * 0.5,
        w: Math.hypot(dx, dy),
        h: 1,
        angle: Math.atan2(dy, dx),
      };
    }

    let bestArea = Infinity;
    let best = null;

    for (let i = 0; i < hull.length; i++) {
      const p1 = hull[i];
      const p2 = hull[(i + 1) % hull.length];
      const edgeDx = p2[0] - p1[0];
      const edgeDy = p2[1] - p1[1];
      const len = Math.hypot(edgeDx, edgeDy);
      if (len < 1e-6) continue;
      const ux = edgeDx / len;
      const uy = edgeDy / len;
      const vx = -uy;
      const vy = ux;

      let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
      for (const [px, py] of hull) {
        const u = px * ux + py * uy;
        const v = px * vx + py * vy;
        if (u < minU) minU = u;
        if (u > maxU) maxU = u;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }

      const rw = maxU - minU;
      const rh = maxV - minV;
      const area = rw * rh;
      if (area < bestArea) {
        bestArea = area;
        const cu = (minU + maxU) * 0.5;
        const cv = (minV + maxV) * 0.5;
        best = {
          cx: cu * ux + cv * vx,
          cy: cu * uy + cv * vy,
          w: rw,
          h: rh,
          angle: Math.atan2(uy, ux),
        };
      }
    }
    return best;
  }

  function rectVerticesRad(rect) {
    const hw = rect.w * 0.5;
    const hh = rect.h * 0.5;
    const c = Math.cos(rect.angle);
    const s = Math.sin(rect.angle);
    const ux = c * hw, uy = s * hw;
    const vx = -s * hh, vy = c * hh;
    return [
      [rect.cx - ux - vx, rect.cy - uy - vy],
      [rect.cx + ux - vx, rect.cy + uy - vy],
      [rect.cx + ux + vx, rect.cy + uy + vy],
      [rect.cx - ux + vx, rect.cy - uy + vy],
    ];
  }

  function dbBoxesFromProbMap(probMap, mapW, mapH, origW, origH, thresh = 0.3, boxThresh = 0.45, unclipRatio = 1.75) {
    const mask = new Uint8Array(mapW * mapH);
    for (let i = 0; i < probMap.length; i++) {
      if (probMap[i] > thresh) mask[i] = 1;
    }

    // 2x2 dilation matching DBPostProcess(use_dilation=True)
    const dilated = new Uint8Array(mapW * mapH);
    for (let y = 0; y < mapH; y++) {
      for (let x = 0; x < mapW; x++) {
        const i = y * mapW + x;
        if (
          mask[i] ||
          (x + 1 < mapW && mask[i + 1]) ||
          (y + 1 < mapH && mask[i + mapW]) ||
          (x + 1 < mapW && y + 1 < mapH && mask[i + mapW + 1])
        ) {
          dilated[i] = 1;
        }
      }
    }

    const visited = new Uint8Array(mapW * mapH);
    const queue = new Int32Array(mapW * mapH);
    const boxes = [];

    for (let y = 0; y < mapH; y++) {
      for (let x = 0; x < mapW; x++) {
        const start = y * mapW + x;
        if (!dilated[start] || visited[start]) continue;

        let head = 0;
        let tail = 0;
        queue[tail++] = start;
        visited[start] = 1;
        const pts = [];
        let probSum = 0;

        while (head < tail) {
          const idx = queue[head++];
          const px = idx % mapW;
          const py = (idx / mapW) | 0;
          pts.push([px, py]);
          probSum += probMap[idx];

          for (let dy = -1; dy <= 1; dy++) {
            const ny = py + dy;
            if (ny < 0 || ny >= mapH) continue;
            for (let dx = -1; dx <= 1; dx++) {
              const nx = px + dx;
              if (nx < 0 || nx >= mapW) continue;
              const nIdx = ny * mapW + nx;
              if (dilated[nIdx] && !visited[nIdx]) {
                visited[nIdx] = 1;
                queue[tail++] = nIdx;
              }
            }
          }
        }

        if (pts.length < 4) continue;
        const rect = minAreaRectFromPoints(pts);
        if (!rect || Math.min(rect.w, rect.h) < 3) continue;

        const score = probSum / pts.length;
        if (score < boxThresh) continue;

        const area = rect.w * rect.h;
        const perim = 2 * (rect.w + rect.h);
        if (perim <= 0) continue;
        const dist = (area * unclipRatio) / perim;

        const expanded = {
          cx: rect.cx,
          cy: rect.cy,
          w: rect.w + 2 * dist,
          h: rect.h + 2 * dist,
          angle: rect.angle,
        };
        if (Math.min(expanded.w, expanded.h) < 5) continue;

        const rawPts = rectVerticesRad(expanded).map(([px, py]) => [
          Math.min(origW, Math.max(0, Math.round((px / mapW) * origW))),
          Math.min(origH, Math.max(0, Math.round((py / mapH) * origH))),
        ]);

        const xSorted = rawPts.slice().sort((a, b) => a[0] - b[0]);
        const leftMost = xSorted.slice(0, 2).sort((a, b) => a[1] - b[1]);
        const rightMost = xSorted.slice(2, 4).sort((a, b) => a[1] - b[1]);
        const ordered = [leftMost[0], rightMost[0], rightMost[1], leftMost[1]];

        const bw = Math.hypot(ordered[0][0] - ordered[1][0], ordered[0][1] - ordered[1][1]);
        const bh = Math.hypot(ordered[0][0] - ordered[3][0], ordered[0][1] - ordered[3][1]);
        if (bw > 3 && bh > 3) boxes.push(ordered);
        if (boxes.length >= 1000) break;
      }
      if (boxes.length >= 1000) break;
    }

    boxes.sort((a, b) => (a[0][1] !== b[0][1] ? a[0][1] - b[0][1] : a[0][0] - b[0][0]));
    for (let i = 0; i < boxes.length - 1; i++) {
      for (let j = i; j >= 0; j--) {
        if (Math.abs(boxes[j + 1][0][1] - boxes[j][0][1]) < 10 && boxes[j + 1][0][0] < boxes[j][0][0]) {
          const tmp = boxes[j];
          boxes[j] = boxes[j + 1];
          boxes[j + 1] = tmp;
        } else {
          break;
        }
      }
    }
    return boxes;
  }

  function cropRotatedBox(rgba, w, h, box) {
    const [tl, tr, br, bl] = box;
    const cropW = Math.max(
      1,
      Math.round(Math.max(Math.hypot(tl[0] - tr[0], tl[1] - tr[1]), Math.hypot(br[0] - bl[0], br[1] - bl[1])))
    );
    const cropH = Math.max(
      1,
      Math.round(Math.max(Math.hypot(tl[0] - bl[0], tl[1] - bl[1]), Math.hypot(tr[0] - br[0], tr[1] - br[1])))
    );
    const warped = warpByQuadPixels(rgba, w, h, [tl, tr, br, bl], cropW, cropH);
    if (warped.height / Math.max(warped.width, 1) >= 1.5) {
      return rotateImage(warped.data, warped.width, warped.height, 270);
    }
    return warped;
  }

  root.ImgOps = {
    resizeRgbaBilinear,
    computeSharpnessScore,
    detectDocumentCorners,
    warpPerspective,
    rotateImage,
    deskewImage,
    enhanceDocument,
    addWhitePadding,
    dbBoxesFromProbMap,
    cropRotatedBox,
  };
})(typeof self !== "undefined" ? self : globalThis);
