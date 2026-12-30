(() => {
  "use strict";

  const state = {
    inputMode: "camera",
    stream: null,
    cameraToken: 0,
    docToken: 0,
    focusTimer: null,
    sourceImageData: null, // { buffer, width, height }
    sourceImageEl: null,
    sourcePreviewUrl: null,
    processedPreviewUrl: null,
    showingBeforeCompare: false,
    corners: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    dragCornerIdx: -1,
    rotateDeg: 0,
    lastOcrResult: null,
    busy: false,
    capturing: false,
    worker: null,
    nextReqId: 1,
    pendingRequests: new Map(),
  };

  const els = {
    workspace: document.getElementById("workspace"),
    textPane: document.getElementById("textPane"),
    btnRestoreLayout: document.getElementById("btnRestoreLayout"),
    healthBadge: document.getElementById("healthBadge"),
    tabCamera: document.getElementById("tabCamera"),
    tabUpload: document.getElementById("tabUpload"),
    btnRetake: document.getElementById("btnRetake"),

    cameraView: document.getElementById("cameraView"),
    uploadView: document.getElementById("uploadView"),
    editorView: document.getElementById("editorView"),

    cameraSelect: document.getElementById("cameraSelect"),
    chkMirror: document.getElementById("chkMirror"),
    camResBadge: document.getElementById("camResBadge"),
    videoPreview: document.getElementById("videoPreview"),
    cameraPlaceholder: document.getElementById("cameraPlaceholder"),
    cameraErrorText: document.getElementById("cameraErrorText"),
    btnRetryCamera: document.getElementById("btnRetryCamera"),
    focusBarFill: document.getElementById("focusBarFill"),
    focusStatusText: document.getElementById("focusStatusText"),
    btnCapture: document.getElementById("btnCapture"),

    dropZone: document.getElementById("dropZone"),
    fileInput: document.getElementById("fileInput"),
    btnBrowseFile: document.getElementById("btnBrowseFile"),

    cornerCanvas: document.getElementById("cornerCanvas"),
    btnAutoCorners: document.getElementById("btnAutoCorners"),
    btnFullCorners: document.getElementById("btnFullCorners"),
    enhanceMode: document.getElementById("enhanceMode"),
    btnRotateLeft: document.getElementById("btnRotateLeft"),
    btnRotateRight: document.getElementById("btnRotateRight"),
    chkDeskew: document.getElementById("chkDeskew"),
    btnPreview: document.getElementById("btnPreview"),
    btnRunOcr: document.getElementById("btnRunOcr"),

    chkShowBoxes: document.getElementById("chkShowBoxes"),
    btnToggleCompare: document.getElementById("btnToggleCompare"),
    statsBar: document.getElementById("statsBar"),
    previewEmpty: document.getElementById("previewEmpty"),
    previewStage: document.getElementById("previewStage"),
    resultImage: document.getElementById("resultImage"),
    overlaySvg: document.getElementById("overlaySvg"),
    ocrTextOutput: document.getElementById("ocrTextOutput"),
    btnCopyText: document.getElementById("btnCopyText"),
    btnDownloadTxt: document.getElementById("btnDownloadTxt"),
    blockInspector: document.getElementById("blockInspector"),
    srcLangSelect: document.getElementById("srcLangSelect"),
    btnSwapLangs: document.getElementById("btnSwapLangs"),
    targetLangSelect: document.getElementById("targetLangSelect"),
    chkAutoTranslate: document.getElementById("chkAutoTranslate"),
    btnTranslate: document.getElementById("btnTranslate"),
    translationResultBox: document.getElementById("translationResultBox"),
    transMetaBadge: document.getElementById("transMetaBadge"),
    translatedTextOutput: document.getElementById("translatedTextOutput"),
    btnCopyTrans: document.getElementById("btnCopyTrans"),
    btnDownloadTrans: document.getElementById("btnDownloadTrans"),
    toast: document.getElementById("toast"),
  };

  const LANG_LABELS = {
    auto: "자동 감지",
    ko: "한국어",
    en: "영어",
    ja: "일본어",
    "zh-CN": "중국어(간체)",
    "zh-TW": "중국어(번체)",
    vi: "베트남어",
    es: "스페인어",
    fr: "프랑스어",
    de: "독일어",
  };

  function syncTextActionButtons() {
    const hasOcrText = els.ocrTextOutput.value.trim().length > 0;
    els.btnCopyText.disabled = !hasOcrText;
    els.btnDownloadTxt.disabled = !hasOcrText;
    els.btnTranslate.disabled = !hasOcrText || state.translating;

    const hasTrans = els.translatedTextOutput.value.trim().length > 0;
    els.btnCopyTrans.disabled = !hasTrans;
    els.btnDownloadTrans.disabled = !hasTrans;
  }

  let toastTimeout = null;
  function showToast(msg, durationMs = 2600) {
    els.toast.textContent = msg;
    els.toast.classList.remove("hidden");
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => els.toast.classList.add("hidden"), durationMs);
  }

  function setBusy(isBusy, label = "") {
    state.busy = isBusy;
    els.btnPreview.disabled = isBusy || !state.sourceImageData;
    els.btnRunOcr.disabled = isBusy || !state.sourceImageData;
    els.btnRunOcr.textContent = isBusy ? label || "처리 중..." : "OCR 텍스트 인식 실행";
  }

  // -------------------- OCR Web Worker Bridge with Recovery --------------------
  function resetWorker(reason = "워커가 재시작되었습니다.") {
    if (state.worker) {
      state.worker.terminate();
      state.worker = null;
    }
    for (const [, pending] of state.pendingRequests) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    }
    state.pendingRequests.clear();
  }

  function initWorker() {
    if (state.worker) return;
    const worker = new Worker("./ocr_worker.js");
    worker.onmessage = (evt) => {
      const msg = evt.data;
      if (msg.type === "status") {
        if (state.busy) {
          els.btnRunOcr.textContent = msg.message;
        }
        return;
      }
      const pending = state.pendingRequests.get(msg.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      state.pendingRequests.delete(msg.id);
      if (msg.ok) pending.resolve(msg.result);
      else pending.reject(new Error(msg.error || "워커 처리 오류"));
    };
    worker.onerror = (err) => {
      const message = err.message || "스크립트 로드 또는 메모리 오류";
      resetWorker(message);
      els.healthBadge.textContent = "OCR 엔진 복구 중...";
      els.healthBadge.className = "status-pill error";
      showToast(`워커 오류: ${message}`);
    };
    state.worker = worker;
  }

  function callWorker(action, payload, transfer = [], timeoutMs = 60000) {
    initWorker();
    const id = state.nextReqId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (state.pendingRequests.has(id)) {
          resetWorker("처리 시간 초과로 OCR 워커를 초기화했습니다. 다시 시도해 주세요.");
        }
      }, timeoutMs);
      state.pendingRequests.set(id, { resolve, reject, timer });
      state.worker.postMessage({ id, action, payload }, transfer);
    });
  }

  async function warmupEngine() {
    try {
      await callWorker("init", {}, [], 90000);
      els.healthBadge.textContent = "브라우저 로컬 PP-OCRv5 한국어 준비 완료";
      els.healthBadge.className = "status-pill ready";
    } catch (err) {
      els.healthBadge.textContent = "OCR 모델 로드 실패";
      els.healthBadge.className = "status-pill error";
      showToast(`엔진 초기화 실패: ${err.message}`);
    }
  }

  function rgbaBufferToJpegUrl(buffer, width, height, quality = 0.92) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    const imgData = new ImageData(new Uint8ClampedArray(buffer), width, height);
    ctx.putImageData(imgData, 0, 0);
    return canvas.toDataURL("image/jpeg", quality);
  }

  async function decodeBlobToSourceImage(blob) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    let w, h, drawable, cleanup;

    if (typeof createImageBitmap === "function") {
      const bmp = await createImageBitmap(blob);
      w = bmp.width;
      h = bmp.height;
      drawable = bmp;
      cleanup = () => bmp.close();
    } else {
      const url = URL.createObjectURL(blob);
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("이미지를 디코딩할 수 없습니다."));
        el.src = url;
      });
      w = img.naturalWidth || img.width;
      h = img.naturalHeight || img.height;
      drawable = img;
      cleanup = () => URL.revokeObjectURL(url);
    }

    try {
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(w, h, 1));
      const tw = Math.max(1, Math.round(w * scale));
      const th = Math.max(1, Math.round(h * scale));
      canvas.width = tw;
      canvas.height = th;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, tw, th);
      ctx.drawImage(drawable, 0, 0, tw, th);
      const imgData = ctx.getImageData(0, 0, tw, th);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
      return {
        buffer: imgData.data.buffer,
        width: tw,
        height: th,
        dataUrl,
      };
    } finally {
      cleanup();
    }
  }

  // -------------------- Camera Handling --------------------
  function stopCamera() {
    state.cameraToken++;
    if (state.focusTimer) {
      clearInterval(state.focusTimer);
      state.focusTimer = null;
    }
    if (state.stream) {
      state.stream.getTracks().forEach((t) => t.stop());
      state.stream = null;
    }
    els.videoPreview.onloadedmetadata = null;
    els.videoPreview.srcObject = null;
    els.btnCapture.disabled = true;
    els.btnCapture.textContent = "촬영 (Space)";
  }

  async function populateCameraList(activeDeviceId = "") {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cams = devices.filter((d) => d.kind === "videoinput");
    els.cameraSelect.innerHTML = "";
    if (cams.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "연결된 카메라 없음";
      els.cameraSelect.appendChild(opt);
      return;
    }
    cams.forEach((cam, idx) => {
      const opt = document.createElement("option");
      opt.value = cam.deviceId;
      opt.textContent = cam.label || `카메라 ${idx + 1}`;
      if (activeDeviceId && cam.deviceId === activeDeviceId) {
        opt.selected = true;
      }
      els.cameraSelect.appendChild(opt);
    });
  }

  function computeCanvasSharpness(ctx, w, h) {
    const roiW = Math.min(320, w);
    const roiH = Math.min(240, h);
    const sx = Math.floor((w - roiW) / 2);
    const sy = Math.floor((h - roiH) / 2);
    const data = ctx.getImageData(sx, sy, roiW, roiH).data;

    let sumLap = 0;
    let count = 0;
    const lum = (idx) => data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;

    for (let y = 1; y < roiH - 1; y += 2) {
      for (let x = 1; x < roiW - 1; x += 2) {
        const i = (y * roiW + x) * 4;
        const c = lum(i);
        const l = lum(i - 4);
        const r = lum(i + 4);
        const u = lum(i - roiW * 4);
        const d = lum(i + roiW * 4);
        const lap = Math.abs(4 * c - l - r - u - d);
        sumLap += lap * lap;
        count++;
      }
    }
    return count > 0 ? sumLap / count : 0;
  }

  function startFocusMonitor() {
    if (state.focusTimer) clearInterval(state.focusTimer);
    const probeCanvas = document.createElement("canvas");
    const probeCtx = probeCanvas.getContext("2d", { willReadFrequently: true });

    state.focusTimer = setInterval(() => {
      const video = els.videoPreview;
      if (!video.videoWidth || !video.videoHeight || video.paused) return;
      const scale = Math.min(1, 480 / video.videoWidth);
      const pw = Math.max(64, Math.round(video.videoWidth * scale));
      const ph = Math.max(64, Math.round(video.videoHeight * scale));
      probeCanvas.width = pw;
      probeCanvas.height = ph;
      probeCtx.drawImage(video, 0, 0, pw, ph);

      const score = computeCanvasSharpness(probeCtx, pw, ph);
      const pct = Math.min(100, Math.round((score / 180) * 100));
      els.focusBarFill.style.width = `${pct}%`;

      if (pct >= 45) {
        els.focusBarFill.style.backgroundColor = "var(--success)";
        els.focusStatusText.textContent = "초점 선명";
        els.focusStatusText.style.color = "#34d399";
      } else if (pct >= 20) {
        els.focusBarFill.style.backgroundColor = "var(--warn)";
        els.focusStatusText.textContent = "보통";
        els.focusStatusText.style.color = "#fbbf24";
      } else {
        els.focusBarFill.style.backgroundColor = "var(--danger)";
        els.focusStatusText.textContent = "흐림 주의";
        els.focusStatusText.style.color = "#f87171";
      }
    }, 280);
  }

  async function requestCameraStreamWithFallback(deviceId) {
    const hd = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
    if (deviceId) {
      try {
        return await navigator.mediaDevices.getUserMedia({
          video: { ...hd, deviceId: { exact: deviceId } },
          audio: false,
        });
      } catch (_) {
        // Fallback when camera hardware rejects exact deviceId immediately after stop()
      }
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { ...hd, facingMode: { ideal: "environment" } },
        audio: false,
      });
    } catch (_) {
      return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    }
  }

  async function startCamera(deviceId = "") {
    stopCamera();
    const myToken = ++state.cameraToken;
    els.cameraPlaceholder.classList.add("hidden");

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      els.cameraPlaceholder.classList.remove("hidden");
      els.cameraErrorText.textContent = "현재 브라우저는 카메라 API를 지원하지 않습니다. 업로드 탭을 이용하세요.";
      return;
    }

    // Brief yield allows Windows USB camera drivers to release the previous stream cleanly
    await new Promise((r) => setTimeout(r, 120));
    if (myToken !== state.cameraToken) return;

    try {
      const stream = await requestCameraStreamWithFallback(deviceId);
      if (myToken !== state.cameraToken) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      state.stream = stream;
      els.videoPreview.srcObject = stream;

      const track = stream.getVideoTracks()[0];
      const settings = track.getSettings ? track.getSettings() : {};
      await populateCameraList(settings.deviceId || deviceId);

      if (track.getCapabilities && track.applyConstraints) {
        const caps = track.getCapabilities();
        if (caps.focusMode && caps.focusMode.includes("continuous")) {
          track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
        }
      }

      const activateReadyCamera = () => {
        if (myToken !== state.cameraToken || !els.videoPreview.videoWidth) return;
        els.camResBadge.textContent = `${els.videoPreview.videoWidth} × ${els.videoPreview.videoHeight}`;
        els.btnCapture.disabled = false;
        els.btnCapture.textContent = "촬영 (Space)";
        startFocusMonitor();
      };

      els.videoPreview.onloadedmetadata = activateReadyCamera;
      await els.videoPreview.play().catch(() => {});
      if (els.videoPreview.readyState >= 1) {
        activateReadyCamera();
      }
    } catch (err) {
      if (myToken !== state.cameraToken) return;
      els.cameraPlaceholder.classList.remove("hidden");
      els.cameraErrorText.textContent = `카메라를 열 수 없습니다 (${err.name || err.message}). 권한을 확인하거나 이미지 업로드를 이용하세요.`;
    }
  }

  async function captureSharpestBurstFrame() {
    if (state.capturing || state.busy) return;
    const video = els.videoPreview;
    if (!video.videoWidth || !video.videoHeight) return;

    state.capturing = true;
    els.btnCapture.disabled = true;
    els.btnCapture.textContent = "최적 프레임 포착 중...";

    try {
      const maxDim = 1600;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      const vw = Math.max(1, Math.round(video.videoWidth * scale));
      const vh = Math.max(1, Math.round(video.videoHeight * scale));
      const mirrored = els.chkMirror.checked;

      const workCanvas = document.createElement("canvas");
      workCanvas.width = vw;
      workCanvas.height = vh;
      const workCtx = workCanvas.getContext("2d", { willReadFrequently: true });

      const bestCanvas = document.createElement("canvas");
      bestCanvas.width = vw;
      bestCanvas.height = vh;
      const bestCtx = bestCanvas.getContext("2d", { willReadFrequently: true });

      let bestScore = -1;
      for (let i = 0; i < 3; i++) {
        if (!state.stream || !video.videoWidth) break;
        workCtx.save();
        if (mirrored) {
          workCtx.translate(vw, 0);
          workCtx.scale(-1, 1);
        }
        workCtx.drawImage(video, 0, 0, vw, vh);
        workCtx.restore();

        const score = computeCanvasSharpness(workCtx, vw, vh);
        if (score >= bestScore) {
          bestScore = score;
          bestCtx.drawImage(workCanvas, 0, 0);
        }
        if (i < 2) await new Promise((r) => setTimeout(r, 70));
      }

      if (bestScore < 0) {
        showToast("카메라 프레임 캡처에 실패했습니다. 다시 시도해 주세요.");
        return;
      }

      const imgData = bestCtx.getImageData(0, 0, vw, vh);
      const dataUrl = bestCanvas.toDataURL("image/jpeg", 0.92);

      await loadDecodedImage({
        buffer: imgData.data.buffer,
        width: vw,
        height: vh,
        dataUrl,
      });
    } catch (err) {
      showToast(`촬영 오류: ${err.message}`);
    } finally {
      state.capturing = false;
      els.btnCapture.textContent = "촬영 (Space)";
      if (state.stream && els.videoPreview.videoWidth && !state.sourceImageData) {
        els.btnCapture.disabled = false;
      }
    }
  }

  // -------------------- Corner Editor & Image Loading --------------------
  async function loadDocumentBlob(blob) {
    setBusy(true, "이미지 디코딩 중...");
    try {
      const decoded = await decodeBlobToSourceImage(blob);
      await loadDecodedImage(decoded);
    } catch (err) {
      showToast(`오류: ${err.message}`);
      setBusy(false);
    }
  }

  async function loadDecodedImage(decoded) {
    const myDocToken = ++state.docToken;
    stopCamera();
    state.sourceImageData = {
      buffer: decoded.buffer,
      width: decoded.width,
      height: decoded.height,
    };
    state.rotateDeg = 0;
    state.lastOcrResult = null;
    state.processedPreviewUrl = null;
    state.showingBeforeCompare = false;
    state.sourcePreviewUrl = decoded.dataUrl;
    els.btnToggleCompare.disabled = true;

    els.cameraView.classList.add("hidden");
    els.uploadView.classList.add("hidden");
    els.editorView.classList.remove("hidden");
    els.btnRetake.classList.remove("hidden");
    setBusy(true, "문서 영역 분석 중...");

    try {
      const transferBuf = state.sourceImageData.buffer.slice(0);
      const data = await callWorker(
        "detect-corners",
        {
          buffer: transferBuf,
          width: state.sourceImageData.width,
          height: state.sourceImageData.height,
        },
        [transferBuf]
      );
      if (myDocToken !== state.docToken) return;

      state.corners = data.corners;
      await renderCornerEditorImage(state.sourcePreviewUrl);
      if (myDocToken !== state.docToken) return;

      updateStatsChips({
        원본크기: `${data.width}×${data.height}`,
        초점선명도: data.sharpness,
        문서탐지: data.detected ? "자동 감지됨" : "전체 영역",
      });

      await refreshPreview(myDocToken);
    } catch (err) {
      if (myDocToken === state.docToken) {
        showToast(`오류: ${err.message}`);
      }
    } finally {
      if (myDocToken === state.docToken) {
        setBusy(false);
      }
    }
  }

  function renderCornerEditorImage(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        state.sourceImageEl = img;
        drawCornerCanvas();
        resolve();
      };
      img.onerror = () => reject(new Error("미리보기 이미지 로드 실패"));
      img.src = dataUrl;
    });
  }

  function drawCornerCanvas() {
    const img = state.sourceImageEl;
    const canvas = els.cornerCanvas;
    if (!img) return;

    const maxW = 760;
    const maxH = 370;
    const scale = Math.min(maxW / img.width, maxH / img.height, 1);
    const cw = Math.max(120, Math.round(img.width * scale));
    const ch = Math.max(120, Math.round(img.height * scale));
    canvas.width = cw;
    canvas.height = ch;

    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(img, 0, 0, cw, ch);

    const pts = state.corners.map(([nx, ny]) => [nx * cw, ny * ch]);

    ctx.save();
    ctx.fillStyle = "rgba(2, 6, 23, 0.45)";
    ctx.beginPath();
    ctx.rect(0, 0, cw, ch);
    ctx.moveTo(pts[0][0], pts[0][1]);
    ctx.lineTo(pts[3][0], pts[3][1]);
    ctx.lineTo(pts[2][0], pts[2][1]);
    ctx.lineTo(pts[1][0], pts[1][1]);
    ctx.closePath();
    ctx.fill("evenodd");
    ctx.restore();

    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    pts.slice(1).forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.closePath();
    ctx.stroke();

    pts.forEach(([x, y], idx) => {
      ctx.beginPath();
      ctx.arc(x, y, idx === state.dragCornerIdx ? 10 : 8, 0, Math.PI * 2);
      ctx.fillStyle = idx === state.dragCornerIdx ? "#10b981" : "#3b82f6";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
    });
  }

  function getCanvasPointerPos(evt) {
    const rect = els.cornerCanvas.getBoundingClientRect();
    const clientX = evt.touches ? evt.touches[0].clientX : evt.clientX;
    const clientY = evt.touches ? evt.touches[0].clientY : evt.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * els.cornerCanvas.width,
      y: ((clientY - rect.top) / rect.height) * els.cornerCanvas.height,
    };
  }

  function onCanvasPointerDown(evt) {
    if (!state.sourceImageEl) return;
    const { x, y } = getCanvasPointerPos(evt);
    const cw = els.cornerCanvas.width;
    const ch = els.cornerCanvas.height;
    let bestIdx = -1;
    let bestDist = 26;
    state.corners.forEach(([nx, ny], idx) => {
      const dist = Math.hypot(nx * cw - x, ny * ch - y);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = idx;
      }
    });
    if (bestIdx !== -1) {
      state.dragCornerIdx = bestIdx;
      evt.preventDefault();
      drawCornerCanvas();
    }
  }

  function onCanvasPointerMove(evt) {
    if (state.dragCornerIdx === -1) return;
    evt.preventDefault();
    const { x, y } = getCanvasPointerPos(evt);
    const nx = Math.min(1, Math.max(0, x / els.cornerCanvas.width));
    const ny = Math.min(1, Math.max(0, y / els.cornerCanvas.height));
    state.corners[state.dragCornerIdx] = [Number(nx.toFixed(4)), Number(ny.toFixed(4))];
    drawCornerCanvas();
  }

  function onCanvasPointerUp() {
    if (state.dragCornerIdx !== -1) {
      state.dragCornerIdx = -1;
      drawCornerCanvas();
    }
  }

  // -------------------- Preview & OCR Execution --------------------
  function buildWorkerPayload() {
    const transferBuf = state.sourceImageData.buffer.slice(0);
    return {
      payload: {
        buffer: transferBuf,
        width: state.sourceImageData.width,
        height: state.sourceImageData.height,
        corners: state.corners,
        rotateDeg: state.rotateDeg,
        mode: els.enhanceMode.value,
        autoDeskew: els.chkDeskew.checked,
      },
      transfer: [transferBuf],
    };
  }

  function enterTranslationFocusMode() {
    els.workspace.classList.add("translation-focus");
    els.btnRestoreLayout.classList.remove("hidden");
    requestAnimationFrame(() => {
      els.textPane.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function exitTranslationFocusMode(scrollTop = false) {
    els.workspace.classList.remove("translation-focus");
    els.btnRestoreLayout.classList.add("hidden");
    if (scrollTop) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  async function refreshPreview(expectedToken = state.docToken) {
    if (!state.sourceImageData) return;
    exitTranslationFocusMode(false);
    setBusy(true, "문서 보정 중...");
    try {
      const { payload, transfer } = buildWorkerPayload();
      const data = await callWorker("preview", payload, transfer);
      if (expectedToken !== state.docToken) return;
      const previewUrl = rgbaBufferToJpegUrl(data.buffer, data.width, data.height);

      state.processedPreviewUrl = previewUrl;
      state.showingBeforeCompare = false;
      els.btnToggleCompare.disabled = !state.sourcePreviewUrl;
      els.btnToggleCompare.textContent = "보정 전 보기";

      showPreviewImage(previewUrl, null);
      updateStatsChips({
        크기: `${data.width}×${data.height}`,
        선명도: `${data.sharpness_before} → ${data.sharpness_after}`,
        기울기보정: `${data.deskew_angle}°`,
      });
    } catch (err) {
      if (expectedToken === state.docToken) {
        showToast(`미리보기 오류: ${err.message}`);
      }
    } finally {
      if (expectedToken === state.docToken) {
        setBusy(false);
      }
    }
  }

  async function runOcr() {
    if (!state.sourceImageData || state.busy) return;
    const expectedToken = state.docToken;
    exitTranslationFocusMode(true);
    setBusy(true, "OCR 모델 준비 및 인식 중...");
    els.blockInspector.classList.add("hidden");

    try {
      const { payload, transfer } = buildWorkerPayload();
      const data = await callWorker("ocr", payload, transfer, 90000);
      if (expectedToken !== state.docToken) return;
      const processedUrl = rgbaBufferToJpegUrl(data.buffer, data.width, data.height);

      state.lastOcrResult = data;
      state.processedPreviewUrl = processedUrl;
      state.showingBeforeCompare = false;
      els.btnToggleCompare.disabled = !state.sourcePreviewUrl;
      els.btnToggleCompare.textContent = "보정 전 보기";

      els.ocrTextOutput.value = data.text || "";
      syncTextActionButtons();

      showPreviewImage(processedUrl, data);
      const s = data.stats;
      updateStatsChips({
        평균신뢰도: `${(s.avg_confidence * 100).toFixed(1)}%`,
        처리시간: `${(s.elapsed_ms / 1000).toFixed(2)}s`,
        인식줄수: `${s.line_count}줄 (${s.block_count}블록)`,
        선명도: `${s.sharpness_before} → ${s.sharpness_after}`,
        기울기보정: `${s.deskew_angle}°`,
      });

      if (!data.text) {
        showToast("텍스트가 검출되지 않았습니다. 보정 모드를 변경하거나 영역을 다시 맞춰보세요.");
      } else if (els.chkAutoTranslate.checked) {
        await runTranslation();
      } else {
        showToast("OCR 인식이 완료되었습니다.");
      }
    } catch (err) {
      if (expectedToken === state.docToken) {
        showToast(`OCR 오류: ${err.message}`);
      }
    } finally {
      if (expectedToken === state.docToken) {
        setBusy(false);
      }
    }
  }

  function showPreviewImage(imageUrl, ocrData) {
    els.previewEmpty.classList.add("hidden");
    els.previewStage.classList.remove("hidden");
    els.resultImage.onload = () => {
      renderOverlayBoxes(ocrData);
    };
    els.resultImage.src = imageUrl;
  }

  function renderOverlayBoxes(ocrData) {
    const svg = els.overlaySvg;
    svg.innerHTML = "";
    if (
      !ocrData ||
      !els.chkShowBoxes.checked ||
      state.showingBeforeCompare ||
      !ocrData.blocks ||
      ocrData.blocks.length === 0
    ) {
      return;
    }

    const w = ocrData.stats.image_width;
    const h = ocrData.stats.image_height;
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);

    ocrData.blocks.forEach((blk) => {
      const poly = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
      poly.setAttribute("points", blk.box.map(([x, y]) => `${x},${y}`).join(" "));
      poly.classList.add("ocr-box-poly");
      poly.addEventListener("mouseenter", () => inspectBlock(blk, poly));
      poly.addEventListener("click", () => {
        inspectBlock(blk, poly);
        highlightTextInOutput(blk.text);
      });
      svg.appendChild(poly);
    });
  }

  function inspectBlock(blk, activePoly) {
    els.overlaySvg.querySelectorAll(".ocr-box-poly.active").forEach((el) => el.classList.remove("active"));
    activePoly.classList.add("active");
    els.blockInspector.textContent = `선택 블록: "${blk.text}" (신뢰도 ${(blk.confidence * 100).toFixed(1)}%)`;
    els.blockInspector.classList.remove("hidden");
  }

  function highlightTextInOutput(snippet) {
    const full = els.ocrTextOutput.value;
    const idx = full.indexOf(snippet);
    if (idx !== -1) {
      els.ocrTextOutput.focus();
      els.ocrTextOutput.setSelectionRange(idx, idx + snippet.length);
    }
  }

  function updateStatsChips(entries) {
    els.statsBar.innerHTML = "";
    Object.entries(entries).forEach(([k, v]) => {
      const span = document.createElement("span");
      span.className = "stat-chip";
      span.appendChild(document.createTextNode(`${k}: `));
      const strong = document.createElement("strong");
      strong.textContent = String(v);
      span.appendChild(strong);
      els.statsBar.appendChild(span);
    });
  }

  // -------------------- Navigation & Events --------------------
  function resetToInputMode(mode) {
    state.docToken++;
    state.inputMode = mode;
    state.capturing = false;
    state.sourceImageData = null;
    state.sourceImageEl = null;
    state.lastOcrResult = null;
    state.processedPreviewUrl = null;
    state.sourcePreviewUrl = null;
    exitTranslationFocusMode(true);
    setBusy(false);

    els.editorView.classList.add("hidden");
    els.btnRetake.classList.add("hidden");
    els.previewStage.classList.add("hidden");
    els.previewEmpty.classList.remove("hidden");
    els.ocrTextOutput.value = "";
    els.translatedTextOutput.value = "";
    els.translationResultBox.classList.add("hidden");
    els.transMetaBadge.textContent = "";
    syncTextActionButtons();
    els.btnToggleCompare.disabled = true;
    els.blockInspector.classList.add("hidden");
    updateStatsChips({ 상태: "대기 중" });

    if (mode === "camera") {
      els.tabCamera.classList.add("active");
      els.tabUpload.classList.remove("active");
      els.uploadView.classList.add("hidden");
      els.cameraView.classList.remove("hidden");
      startCamera(els.cameraSelect.value);
    } else {
      els.tabUpload.classList.add("active");
      els.tabCamera.classList.remove("active");
      stopCamera();
      els.cameraView.classList.add("hidden");
      els.uploadView.classList.remove("hidden");
    }
  }

  els.tabCamera.addEventListener("click", () => resetToInputMode("camera"));
  els.tabUpload.addEventListener("click", () => resetToInputMode("upload"));
  els.btnRetake.addEventListener("click", () => resetToInputMode(state.inputMode));

  els.cameraSelect.addEventListener("change", () => {
    if (state.inputMode === "camera" && !state.sourceImageData) {
      startCamera(els.cameraSelect.value);
    }
  });
  els.chkMirror.addEventListener("change", () => {
    els.videoPreview.classList.toggle("mirrored", els.chkMirror.checked);
  });
  els.btnRetryCamera.addEventListener("click", () => startCamera(els.cameraSelect.value));
  els.btnCapture.addEventListener("click", captureSharpestBurstFrame);

  // Spacebar shutter shortcut when camera live preview is active
  window.addEventListener("keydown", (e) => {
    if (
      e.code === "Space" &&
      state.inputMode === "camera" &&
      !state.sourceImageData &&
      !els.btnCapture.disabled &&
      infoModal.classList.contains("hidden") &&
      document.activeElement &&
      !["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(document.activeElement.tagName)
    ) {
      e.preventDefault();
      captureSharpestBurstFrame();
    }
  });

  els.btnBrowseFile.addEventListener("click", (e) => {
    e.stopPropagation();
    els.fileInput.click();
  });
  els.dropZone.addEventListener("click", () => els.fileInput.click());
  els.fileInput.addEventListener("change", (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) loadDocumentBlob(f);
    els.fileInput.value = "";
  });
  els.dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    els.dropZone.classList.add("dragover");
  });
  els.dropZone.addEventListener("dragleave", () => els.dropZone.classList.remove("dragover"));
  els.dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    els.dropZone.classList.remove("dragover");
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) loadDocumentBlob(f);
  });
  window.addEventListener("paste", (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const blob = item.getAsFile();
        if (blob) {
          state.inputMode = "upload";
          els.tabUpload.classList.add("active");
          els.tabCamera.classList.remove("active");
          loadDocumentBlob(blob);
          break;
        }
      }
    }
  });

  els.cornerCanvas.addEventListener("mousedown", onCanvasPointerDown);
  window.addEventListener("mousemove", onCanvasPointerMove);
  window.addEventListener("mouseup", onCanvasPointerUp);
  els.cornerCanvas.addEventListener("touchstart", onCanvasPointerDown, { passive: false });
  window.addEventListener("touchmove", onCanvasPointerMove, { passive: false });
  window.addEventListener("touchend", onCanvasPointerUp);

  els.btnAutoCorners.addEventListener("click", async () => {
    if (!state.sourceImageData) return;
    const transferBuf = state.sourceImageData.buffer.slice(0);
    const data = await callWorker(
      "detect-corners",
      {
        buffer: transferBuf,
        width: state.sourceImageData.width,
        height: state.sourceImageData.height,
      },
      [transferBuf]
    );
    state.corners = data.corners;
    drawCornerCanvas();
    showToast(data.detected ? "문서 모서리를 다시 탐색했습니다." : "뚜렷한 사각 문서 윤곽을 찾지 못해 전체 영역을 선택했습니다.");
  });

  els.btnFullCorners.addEventListener("click", () => {
    state.corners = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    drawCornerCanvas();
  });

  els.btnRotateLeft.addEventListener("click", () => {
    state.rotateDeg = (state.rotateDeg + 270) % 360;
    refreshPreview();
  });
  els.btnRotateRight.addEventListener("click", () => {
    state.rotateDeg = (state.rotateDeg + 90) % 360;
    refreshPreview();
  });
  els.enhanceMode.addEventListener("change", () => refreshPreview());
  els.chkDeskew.addEventListener("change", () => refreshPreview());
  els.btnPreview.addEventListener("click", () => refreshPreview());
  els.btnRunOcr.addEventListener("click", runOcr);

  els.chkShowBoxes.addEventListener("change", () => renderOverlayBoxes(state.lastOcrResult));
  els.btnToggleCompare.addEventListener("click", () => {
    if (!state.processedPreviewUrl || !state.sourcePreviewUrl) return;
    state.showingBeforeCompare = !state.showingBeforeCompare;
    if (state.showingBeforeCompare) {
      els.btnToggleCompare.textContent = "보정 후 보기";
      showPreviewImage(state.sourcePreviewUrl, null);
    } else {
      els.btnToggleCompare.textContent = "보정 전 보기";
      showPreviewImage(state.processedPreviewUrl, state.lastOcrResult);
    }
  });

  els.btnCopyText.addEventListener("click", async () => {
    if (!els.ocrTextOutput.value) return;
    await navigator.clipboard.writeText(els.ocrTextOutput.value);
    showToast("텍스트를 클립보드에 복사했습니다.");
  });

  els.btnDownloadTxt.addEventListener("click", () => {
    if (!els.ocrTextOutput.value) return;
    const blob = new Blob([els.ocrTextOutput.value], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ocr_result_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // -------------------- Free Translation (Browser Client) --------------------
  function detectScriptLanguage(text) {
    if (/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/.test(text)) return "ko";
    if (/[\u3040-\u309f\u30a0-\u30ff]/.test(text)) return "ja";
    if (/[\u4e00-\u9fff]/.test(text)) return "zh-CN";
    return "en";
  }

  function splitTextChunks(text, maxChars = 1200) {
    if (text.length <= maxChars) return [text];
    const lines = text.split(/(?<=\n)/);
    const chunks = [];
    let current = "";
    for (const line of lines) {
      if (line.length > maxChars) {
        if (current) {
          chunks.push(current);
          current = "";
        }
        for (let i = 0; i < line.length; i += maxChars) {
          chunks.push(line.slice(i, i + maxChars));
        }
        continue;
      }
      if (current.length + line.length > maxChars && current) {
        chunks.push(current);
        current = line;
      } else {
        current += line;
      }
    }
    if (current) chunks.push(current);
    return chunks;
  }

  async function translateViaGoogleFree(text, sourceLang, targetLang) {
    const chunks = splitTextChunks(text, 1200);
    const out = [];
    let detected = sourceLang;
    for (const chunk of chunks) {
      if (!chunk.trim()) {
        out.push(chunk);
        continue;
      }
      const qs = new URLSearchParams({
        client: "gtx",
        sl: sourceLang,
        tl: targetLang,
        dt: "t",
        q: chunk,
      });
      const res = await fetch(`https://translate.googleapis.com/translate_a/single?${qs.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data) || !Array.isArray(data[0])) {
        throw new Error("응답 형식 오류");
      }
      out.push(data[0].map((seg) => (seg && seg[0] ? seg[0] : "")).join(""));
      if (sourceLang === "auto" && typeof data[2] === "string" && data[2]) {
        detected = data[2];
      }
    }
    return { translatedText: out.join(""), detectedSource: detected, provider: "google_free" };
  }

  async function translateViaMyMemoryFree(text, sourceLang, targetLang) {
    const src = sourceLang === "auto" ? detectScriptLanguage(text) : sourceLang;
    if (src === targetLang) {
      return { translatedText: text, detectedSource: src, provider: "none" };
    }
    const chunks = splitTextChunks(text, 400);
    const out = [];
    for (const chunk of chunks) {
      if (!chunk.trim()) {
        out.push(chunk);
        continue;
      }
      const qs = new URLSearchParams({ q: chunk, langpair: `${src}|${targetLang}` });
      const res = await fetch(`https://api.mymemory.translated.net/get?${qs.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || data.responseStatus !== 200 || !data.responseData) {
        throw new Error("MyMemory 응답 오류");
      }
      out.push(data.responseData.translatedText || "");
    }
    return { translatedText: out.join(""), detectedSource: src, provider: "mymemory_free" };
  }

  async function runTranslation() {
    const text = els.ocrTextOutput.value;
    if (!text.trim() || state.translating) return;

    const srcLang = els.srcLangSelect.value;
    const targetLang = els.targetLangSelect.value;

    if (srcLang !== "auto" && srcLang === targetLang) {
      els.translationResultBox.classList.remove("hidden");
      els.translatedTextOutput.value = text;
      els.transMetaBadge.textContent = `${LANG_LABELS[srcLang] || srcLang} → ${LANG_LABELS[targetLang] || targetLang}`;
      syncTextActionButtons();
      enterTranslationFocusMode();
      showToast("원본 언어와 번역 언어가 같습니다.");
      return;
    }

    state.translating = true;
    els.btnTranslate.textContent = "번역 중...";
    syncTextActionButtons();

    try {
      let result;
      try {
        result = await translateViaGoogleFree(text, srcLang, targetLang);
      } catch (_) {
        result = await translateViaMyMemoryFree(text, srcLang, targetLang);
      }

      els.translationResultBox.classList.remove("hidden");
      els.translatedTextOutput.value = result.translatedText || "";
      const srcLabel = LANG_LABELS[result.detectedSource] || result.detectedSource;
      const dstLabel = LANG_LABELS[targetLang] || targetLang;
      els.transMetaBadge.textContent = `${srcLabel} → ${dstLabel}`;
      enterTranslationFocusMode();
      showToast("번역이 완료되었습니다.");
    } catch (err) {
      showToast(`번역 실패: 인터넷 연결을 확인하세요 (${err.message})`);
    } finally {
      state.translating = false;
      els.btnTranslate.textContent = "번역 실행";
      syncTextActionButtons();
    }
  }

  els.ocrTextOutput.addEventListener("input", syncTextActionButtons);
  els.translatedTextOutput.addEventListener("input", syncTextActionButtons);
  els.btnRestoreLayout.addEventListener("click", () => exitTranslationFocusMode(true));
  els.btnTranslate.addEventListener("click", runTranslation);
  els.btnSwapLangs.addEventListener("click", () => {
    const src = els.srcLangSelect.value;
    const dst = els.targetLangSelect.value;
    if (src === "auto") {
      els.srcLangSelect.value = dst;
      els.targetLangSelect.value = dst === "ko" ? "en" : "ko";
    } else {
      els.srcLangSelect.value = dst;
      els.targetLangSelect.value = src;
    }
  });

  els.btnCopyTrans.addEventListener("click", async () => {
    if (!els.translatedTextOutput.value) return;
    await navigator.clipboard.writeText(els.translatedTextOutput.value);
    showToast("번역 결과를 클립보드에 복사했습니다.");
  });

  els.btnDownloadTrans.addEventListener("click", () => {
    if (!els.translatedTextOutput.value) return;
    const blob = new Blob([els.translatedTextOutput.value], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ocr_translated_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Version & Guide Modal
  const infoModal = document.getElementById("infoModal");
  const btnVersionInfo = document.getElementById("btnVersionInfo");
  const btnUserGuide = document.getElementById("btnUserGuide");
  const btnCloseModal = document.getElementById("btnCloseModal");
  const modalTabGuide = document.getElementById("modalTabGuide");
  const modalTabVersion = document.getElementById("modalTabVersion");
  const modalGuideBody = document.getElementById("modalGuideBody");
  const modalVersionBody = document.getElementById("modalVersionBody");

  function openInfoModal(tab = "guide") {
    const isGuide = tab === "guide";
    modalTabGuide.classList.toggle("active", isGuide);
    modalTabVersion.classList.toggle("active", !isGuide);
    modalGuideBody.classList.toggle("hidden", !isGuide);
    modalVersionBody.classList.toggle("hidden", isGuide);
    infoModal.classList.remove("hidden");
  }

  function closeInfoModal() {
    infoModal.classList.add("hidden");
  }

  btnUserGuide.addEventListener("click", () => openInfoModal("guide"));
  btnVersionInfo.addEventListener("click", () => openInfoModal("version"));
  btnCloseModal.addEventListener("click", closeInfoModal);
  modalTabGuide.addEventListener("click", () => openInfoModal("guide"));
  modalTabVersion.addEventListener("click", () => openInfoModal("version"));
  infoModal.addEventListener("click", (e) => {
    if (e.target === infoModal) closeInfoModal();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !infoModal.classList.contains("hidden")) {
      closeInfoModal();
    }
  });

  warmupEngine();
  startCamera();
})();
