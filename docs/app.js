(() => {
  "use strict";

  const state = {
    inputMode: "camera",
    stream: null,
    videoTrack: null,
    torchOn: false,
    cameraToken: 0,
    docToken: 0,
    focusTimer: null,
    sharpStreak: 0,
    autoCooldownUntil: 0,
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
    translating: false,
    worker: null,
    nextReqId: 1,
    pendingRequests: new Map(),
    queue: [], // { id, name, dataUrl, width, height, corners, rotateDeg, mode, autoDeskew, ocrResult, processedUrl, status }
    activeQueueId: null,
    regionSelectMode: false,
    regionDrag: null,
    deferredInstallPrompt: null,
    structKind: "table",
    lastStructResult: null,
    activeTtsBtn: null,
  };

  const els = {
    workspace: document.getElementById("workspace"),
    textPane: document.getElementById("textPane"),
    btnRestoreLayout: document.getElementById("btnRestoreLayout"),
    healthBadge: document.getElementById("healthBadge"),
    btnInstallPwa: document.getElementById("btnInstallPwa"),
    btnHistory: document.getElementById("btnHistory"),
    historyCountBadge: document.getElementById("historyCountBadge"),
    tabCamera: document.getElementById("tabCamera"),
    tabUpload: document.getElementById("tabUpload"),
    btnRetake: document.getElementById("btnRetake"),

    cameraView: document.getElementById("cameraView"),
    uploadView: document.getElementById("uploadView"),
    editorView: document.getElementById("editorView"),

    cameraSelect: document.getElementById("cameraSelect"),
    chkMirror: document.getElementById("chkMirror"),
    chkAutoCapture: document.getElementById("chkAutoCapture"),
    btnTorch: document.getElementById("btnTorch"),
    zoomGroup: document.getElementById("zoomGroup"),
    zoomSlider: document.getElementById("zoomSlider"),
    zoomValText: document.getElementById("zoomValText"),
    camResBadge: document.getElementById("camResBadge"),
    videoPreview: document.getElementById("videoPreview"),
    cameraPlaceholder: document.getElementById("cameraPlaceholder"),
    cameraErrorText: document.getElementById("cameraErrorText"),
    btnRetryCamera: document.getElementById("btnRetryCamera"),
    focusBarFill: document.getElementById("focusBarFill"),
    focusStatusText: document.getElementById("focusStatusText"),
    btnAddQueue: document.getElementById("btnAddQueue"),
    btnCapture: document.getElementById("btnCapture"),

    dropZone: document.getElementById("dropZone"),
    fileInput: document.getElementById("fileInput"),
    btnBrowseFile: document.getElementById("btnBrowseFile"),

    cornerCanvas: document.getElementById("cornerCanvas"),
    btnQueueAddCurrent: document.getElementById("btnQueueAddCurrent"),
    btnAutoCorners: document.getElementById("btnAutoCorners"),
    btnFullCorners: document.getElementById("btnFullCorners"),
    ocrLangSelect: document.getElementById("ocrLangSelect"),
    enhanceMode: document.getElementById("enhanceMode"),
    btnRotateLeft: document.getElementById("btnRotateLeft"),
    btnRotateRight: document.getElementById("btnRotateRight"),
    chkDeskew: document.getElementById("chkDeskew"),
    btnPreview: document.getElementById("btnPreview"),
    btnRunOcr: document.getElementById("btnRunOcr"),

    batchQueueBar: document.getElementById("batchQueueBar"),
    queueCountText: document.getElementById("queueCountText"),
    btnRunBatchOcr: document.getElementById("btnRunBatchOcr"),
    btnExportQueuePdf: document.getElementById("btnExportQueuePdf"),
    btnClearQueue: document.getElementById("btnClearQueue"),
    batchQueueList: document.getElementById("batchQueueList"),

    chkShowBoxes: document.getElementById("chkShowBoxes"),
    btnRegionOcr: document.getElementById("btnRegionOcr"),
    btnToggleCompare: document.getElementById("btnToggleCompare"),
    statsBar: document.getElementById("statsBar"),
    previewEmpty: document.getElementById("previewEmpty"),
    previewStage: document.getElementById("previewStage"),
    resultImage: document.getElementById("resultImage"),
    overlaySvg: document.getElementById("overlaySvg"),
    regionSelectBox: document.getElementById("regionSelectBox"),

    ocrTextOutput: document.getElementById("ocrTextOutput"),
    btnStructured: document.getElementById("btnStructured"),
    btnDownloadSearchablePdf: document.getElementById("btnDownloadSearchablePdf"),
    btnCopyText: document.getElementById("btnCopyText"),
    btnDownloadTxt: document.getElementById("btnDownloadTxt"),
    btnMergeLines: document.getElementById("btnMergeLines"),
    btnCleanSpaces: document.getElementById("btnCleanSpaces"),
    btnToggleFind: document.getElementById("btnToggleFind"),
    btnSpeakOcr: document.getElementById("btnSpeakOcr"),
    findReplaceBar: document.getElementById("findReplaceBar"),
    findInput: document.getElementById("findInput"),
    replaceInput: document.getElementById("replaceInput"),
    btnReplaceAll: document.getElementById("btnReplaceAll"),
    btnCloseFind: document.getElementById("btnCloseFind"),
    blockInspector: document.getElementById("blockInspector"),

    srcLangSelect: document.getElementById("srcLangSelect"),
    targetLangSelect: document.getElementById("targetLangSelect"),
    btnSwapLangs: document.getElementById("btnSwapLangs"),
    chkAutoTranslate: document.getElementById("chkAutoTranslate"),
    btnTranslate: document.getElementById("btnTranslate"),
    translationResultBox: document.getElementById("translationResultBox"),
    transMetaBadge: document.getElementById("transMetaBadge"),
    translatedTextOutput: document.getElementById("translatedTextOutput"),
    btnSpeakTrans: document.getElementById("btnSpeakTrans"),
    btnCopyTrans: document.getElementById("btnCopyTrans"),
    btnDownloadTrans: document.getElementById("btnDownloadTrans"),

    structuredModal: document.getElementById("structuredModal"),
    btnStructTable: document.getElementById("btnStructTable"),
    btnStructReceipt: document.getElementById("btnStructReceipt"),
    btnStructCard: document.getElementById("btnStructCard"),
    btnCloseStructured: document.getElementById("btnCloseStructured"),
    btnCopyTsv: document.getElementById("btnCopyTsv"),
    btnDownloadCsv: document.getElementById("btnDownloadCsv"),
    structuredPreviewArea: document.getElementById("structuredPreviewArea"),

    historyModal: document.getElementById("historyModal"),
    btnCloseHistory: document.getElementById("btnCloseHistory"),
    historySearchInput: document.getElementById("historySearchInput"),
    btnClearHistory: document.getElementById("btnClearHistory"),
    historyList: document.getElementById("historyList"),

    toast: document.getElementById("toast"),
  };

  function updateStatsChips(chips) {
    els.statsBar.innerHTML = "";
    Object.entries(chips).forEach(([k, v]) => {
      const span = document.createElement("span");
      span.className = "stat-chip";
      span.innerHTML = `${k}: <strong>${v}</strong>`;
      els.statsBar.appendChild(span);
    });
  }

  function syncTextActionButtons() {
    const hasOcrText = els.ocrTextOutput.value.trim().length > 0;
    const hasImgForPdf =
      Boolean(state.processedPreviewUrl || state.sourcePreviewUrl) &&
      Boolean(state.lastOcrResult);
    const canRegion =
      Boolean(state.processedPreviewUrl) && !state.showingBeforeCompare && !state.busy;

    els.btnCopyText.disabled = !hasOcrText;
    els.btnDownloadTxt.disabled = !hasOcrText;
    els.btnStructured.disabled = !hasOcrText;
    els.btnDownloadSearchablePdf.disabled = !hasImgForPdf;
    els.btnMergeLines.disabled = !hasOcrText;
    els.btnCleanSpaces.disabled = !hasOcrText;
    els.btnToggleFind.disabled = !hasOcrText;
    els.btnSpeakOcr.disabled = !hasOcrText;
    els.btnRegionOcr.disabled = !canRegion;
    els.btnTranslate.disabled = !hasOcrText || state.translating;

    const hasTrans = els.translatedTextOutput.value.trim().length > 0;
    els.btnCopyTrans.disabled = !hasTrans;
    els.btnDownloadTrans.disabled = !hasTrans;
    els.btnSpeakTrans.disabled = !hasTrans;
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
    els.btnRunBatchOcr.disabled = isBusy || state.queue.length === 0;
    syncTextActionButtons();
  }

  function enterTranslationFocusMode() {
    if (!els.workspace || !els.textPane) return;
    els.workspace.classList.add("translation-focus");
    els.btnRestoreLayout.classList.remove("hidden");
    requestAnimationFrame(() => {
      els.textPane.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  function exitTranslationFocusMode(scrollBack = false) {
    if (!els.workspace) return;
    els.workspace.classList.remove("translation-focus");
    els.btnRestoreLayout.classList.add("hidden");
    if (scrollBack) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  // -------------------- IndexedDB Local History --------------------
  const DB_NAME = "smart_ocr_history_db";
  const STORE_NAME = "records";

  function openHistoryDb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error("이 브라우저는 IndexedDB를 지원하지 않습니다."));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: "id", autoIncrement: true });
          store.createIndex("createdAt", "createdAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("기록 DB 열기 실패"));
    });
  }

  async function saveHistoryEntry(entry) {
    try {
      const db = await openHistoryDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).add({
          createdAt: new Date().toISOString(),
          ocrLang: entry.ocrLang || "ko",
          text: entry.text || "",
          translatedText: entry.translatedText || "",
          targetLang: entry.targetLang || "",
          avgConfidence: Number(entry.avgConfidence || 0),
          thumbnailUrl: entry.thumbnailUrl || "",
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      await refreshHistoryBadge();
    } catch {
      // History failure should never disrupt OCR flow
    }
  }

  async function queryHistoryEntries(query = "") {
    const db = await openHistoryDb();
    const all = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    all.sort((a, b) => (b.id || 0) - (a.id || 0));
    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 60);
    return all
      .filter(
        (item) =>
          (item.text || "").toLowerCase().includes(q) ||
          (item.translatedText || "").toLowerCase().includes(q) ||
          (item.ocrLang || "").toLowerCase().includes(q)
      )
      .slice(0, 60);
  }

  async function deleteHistoryById(id) {
    const db = await openHistoryDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    await refreshHistoryBadge();
  }

  async function clearAllHistoryDb() {
    const db = await openHistoryDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    await refreshHistoryBadge();
  }

  async function refreshHistoryBadge() {
    try {
      const db = await openHistoryDb();
      const cnt = await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).count();
        req.onsuccess = () => resolve(req.result || 0);
        req.onerror = () => resolve(0);
      });
      els.historyCountBadge.textContent = String(cnt);
    } catch {
      els.historyCountBadge.textContent = "0";
    }
  }

  async function makeThumbnailDataUrl(imageUrl) {
    if (!imageUrl) return "";
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 150;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.72));
      };
      img.onerror = () => resolve("");
      img.src = imageUrl;
    });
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
    const worker = new Worker("./ocr_worker.js?v=2.0.0");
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

  function callWorker(action, payload, transfer = [], timeoutMs = 90000) {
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
      await callWorker("init", { ocrLang: "ko" }, [], 90000);
      els.healthBadge.textContent = "브라우저 다국어 OCR 준비 완료 (v2.0.0)";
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
      return { buffer: imgData.data.buffer, width: tw, height: th, dataUrl };
    } finally {
      cleanup();
    }
  }

  async function dataUrlToSourceImage(dataUrl) {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return decodeBlobToSourceImage(blob);
  }

  // -------------------- Camera Handling + Torch/Zoom + Auto-Capture --------------------
  function stopCamera() {
    state.cameraToken++;
    state.sharpStreak = 0;
    state.videoTrack = null;
    state.torchOn = false;
    els.btnTorch.classList.add("hidden");
    els.btnTorch.classList.remove("active-toggle");
    els.btnTorch.textContent = "플래시 OFF";
    els.zoomGroup.classList.add("hidden");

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
    els.btnAddQueue.disabled = true;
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
      if (activeDeviceId && cam.deviceId === activeDeviceId) opt.selected = true;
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
    state.sharpStreak = 0;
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
        els.focusStatusText.textContent = els.chkAutoCapture.checked ? "안정화 중..." : "초점 선명";
        els.focusStatusText.style.color = "#34d399";
        if (
          els.chkAutoCapture.checked &&
          !state.capturing &&
          !state.busy &&
          !state.sourceImageData &&
          Date.now() > state.autoCooldownUntil
        ) {
          state.sharpStreak++;
          if (state.sharpStreak >= 4) {
            state.sharpStreak = 0;
            state.autoCooldownUntil = Date.now() + 3500;
            captureSharpestBurstFrame();
          }
        } else {
          state.sharpStreak = 0;
        }
      } else if (pct >= 20) {
        state.sharpStreak = 0;
        els.focusBarFill.style.backgroundColor = "var(--warn)";
        els.focusStatusText.textContent = "보통";
        els.focusStatusText.style.color = "#fbbf24";
      } else {
        state.sharpStreak = 0;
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
      } catch (_) {}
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

  function configureCameraHardwareControls(track) {
    state.videoTrack = track;
    if (!track || !track.getCapabilities) return;
    const caps = track.getCapabilities();
    const settings = track.getSettings ? track.getSettings() : {};

    if (caps.focusMode && caps.focusMode.includes("continuous") && track.applyConstraints) {
      track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
    }
    if (caps.torch) {
      els.btnTorch.classList.remove("hidden");
    }
    if (caps.zoom && typeof caps.zoom.min === "number" && caps.zoom.max > caps.zoom.min) {
      els.zoomSlider.min = String(caps.zoom.min);
      els.zoomSlider.max = String(caps.zoom.max);
      els.zoomSlider.step = String(caps.zoom.step || 0.1);
      const initZoom = Number(settings.zoom || caps.zoom.min);
      els.zoomSlider.value = String(initZoom);
      els.zoomValText.textContent = `${initZoom.toFixed(1)}×`;
      els.zoomGroup.classList.remove("hidden");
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
      configureCameraHardwareControls(track);

      const activateReadyCamera = () => {
        if (myToken !== state.cameraToken || !els.videoPreview.videoWidth) return;
        els.camResBadge.textContent = `${els.videoPreview.videoWidth} × ${els.videoPreview.videoHeight}`;
        els.btnCapture.disabled = false;
        els.btnAddQueue.disabled = false;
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

  async function grabCameraBurstFrame() {
    const video = els.videoPreview;
    if (!video.videoWidth || !video.videoHeight) return null;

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
    if (bestScore < 0) return null;

    const imgData = bestCtx.getImageData(0, 0, vw, vh);
    const dataUrl = bestCanvas.toDataURL("image/jpeg", 0.92);
    return { buffer: imgData.data.buffer, width: vw, height: vh, dataUrl };
  }

  async function captureSharpestBurstFrame() {
    if (state.capturing || state.busy) return;
    if (!els.videoPreview.videoWidth) return;

    state.capturing = true;
    els.btnCapture.disabled = true;
    els.btnCapture.textContent = "최적 프레임 포착 중...";

    try {
      const frame = await grabCameraBurstFrame();
      if (!frame) {
        showToast("카메라 프레임 캡처에 실패했습니다. 다시 시도해 주세요.");
        return;
      }
      await loadDecodedImage(frame);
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

  // -------------------- PDF Upload & Batch Scan Queue --------------------
  function renderBatchQueue() {
    const count = state.queue.length;
    els.queueCountText.textContent = String(count);
    els.batchQueueBar.classList.toggle("hidden", count === 0);
    els.btnRunBatchOcr.disabled = state.busy || count === 0;
    const doneCount = state.queue.filter((q) => q.status === "done" && q.ocrResult).length;
    els.btnExportQueuePdf.disabled = doneCount === 0;

    els.batchQueueList.innerHTML = "";
    state.queue.forEach((item, idx) => {
      const card = document.createElement("div");
      card.className = "queue-thumb-card" + (item.id === state.activeQueueId ? " active" : "");

      const img = document.createElement("img");
      img.src = item.processedUrl || item.dataUrl;
      img.alt = item.name;

      const meta = document.createElement("span");
      meta.className = "queue-thumb-meta" + (item.status === "done" ? " done" : "");
      meta.textContent =
        item.status === "done" ? `완료 #${idx + 1}` : item.status === "error" ? `오류 #${idx + 1}` : `#${idx + 1} ${item.name}`;

      const del = document.createElement("button");
      del.type = "button";
      del.className = "queue-thumb-del";
      del.textContent = "×";
      del.title = "대기열에서 제거";
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        state.queue = state.queue.filter((q) => q.id !== item.id);
        if (state.activeQueueId === item.id) state.activeQueueId = null;
        renderBatchQueue();
      });

      card.addEventListener("click", async () => {
        state.activeQueueId = item.id;
        renderBatchQueue();
        const decoded = await dataUrlToSourceImage(item.dataUrl);
        await loadDecodedImage(decoded, { queueId: item.id, existingCorners: item.corners });
        if (item.ocrResult && item.processedUrl) {
          state.lastOcrResult = item.ocrResult;
          state.processedPreviewUrl = item.processedUrl;
          els.ocrTextOutput.value = item.ocrResult.text || "";
          showPreviewImage(item.processedUrl, item.ocrResult);
          syncTextActionButtons();
        }
      });

      card.appendChild(img);
      card.appendChild(meta);
      card.appendChild(del);
      els.batchQueueList.appendChild(card);
    });
  }

  function enqueueImageItem(decoded, name) {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    state.queue.push({
      id,
      name: name || `문서 ${state.queue.length + 1}`,
      dataUrl: decoded.dataUrl,
      width: decoded.width,
      height: decoded.height,
      corners: null,
      rotateDeg: 0,
      mode: els.enhanceMode.value,
      autoDeskew: els.chkDeskew.checked,
      ocrResult: null,
      processedUrl: null,
      status: "pending",
    });
    renderBatchQueue();
    return id;
  }

  async function renderPdfFileToDecodedPages(file) {
    if (!window.pdfjsLib) {
      throw new Error("PDF 뷰어 라이브러리(pdfjs-dist)를 불러오지 못했습니다.");
    }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = "./vendor/pdfjs/pdf.worker.min.js";
    const ab = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: ab }).promise;
    const total = pdf.numPages;
    const limit = Math.min(total, 25);
    const pages = [];

    for (let pageNo = 1; pageNo <= limit; pageNo++) {
      setBusy(true, `PDF 변환 중 (${pageNo}/${limit})...`);
      const page = await pdf.getPage(pageNo);
      const baseVp = page.getViewport({ scale: 1 });
      const targetScale = Math.min(2.2, 1600 / Math.max(baseVp.width, baseVp.height, 1));
      const vp = page.getViewport({ scale: Math.max(1.2, targetScale) });

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      pages.push({
        name: `${file.name} p.${pageNo}`,
        decoded: {
          buffer: imgData.data.buffer,
          width: canvas.width,
          height: canvas.height,
          dataUrl: canvas.toDataURL("image/jpeg", 0.92),
        },
      });
    }
    if (total > limit) {
      showToast(`PDF가 ${total}페이지여서 처음 ${limit}페이지만 불러왔습니다.`);
    }
    return pages;
  }

  async function handleIncomingFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setBusy(true, "파일 불러오는 중...");
    try {
      const loadedItems = [];
      for (const f of files) {
        const isPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name || "");
        if (isPdf) {
          const pdfPages = await renderPdfFileToDecodedPages(f);
          loadedItems.push(...pdfPages);
        } else {
          const decoded = await decodeBlobToSourceImage(f);
          loadedItems.push({ name: f.name || "이미지", decoded });
        }
      }
      if (!loadedItems.length) return;

      if (loadedItems.length === 1 && state.queue.length === 0) {
        await loadDecodedImage(loadedItems[0].decoded);
      } else {
        let firstId = null;
        for (const item of loadedItems) {
          const qid = enqueueImageItem(item.decoded, item.name);
          if (!firstId) firstId = qid;
        }
        state.activeQueueId = firstId;
        renderBatchQueue();
        await loadDecodedImage(loadedItems[0].decoded, { queueId: firstId });
        showToast(`${loadedItems.length}개 문서를 대기열에 추가했습니다. '일괄 OCR 실행'을 누르세요.`);
      }
    } catch (err) {
      showToast(`파일 오류: ${err.message}`);
      setBusy(false);
    }
  }

  async function runBatchQueueOcr() {
    if (state.busy || !state.queue.length) return;
    exitTranslationFocusMode(false);
    setBusy(true, "일괄 OCR 준비 중...");

    const combinedTexts = [];
    const ocrLang = els.ocrLangSelect.value || "ko";
    const total = state.queue.length;
    let successCount = 0;

    try {
      for (let i = 0; i < total; i++) {
        const item = state.queue[i];
        setBusy(true, `일괄 인식 (${i + 1}/${total})...`);
        try {
          const src = await dataUrlToSourceImage(item.dataUrl);
          let corners = item.corners;
          if (!corners) {
            const detBuf = src.buffer.slice(0);
            const detRes = await callWorker(
              "detect-corners",
              { buffer: detBuf, width: src.width, height: src.height },
              [detBuf]
            );
            corners = detRes.corners;
            item.corners = corners;
          }

          const ocrBuf = src.buffer.slice(0);
          const data = await callWorker(
            "ocr",
            {
              buffer: ocrBuf,
              width: src.width,
              height: src.height,
              corners,
              rotateDeg: item.rotateDeg || 0,
              mode: item.mode || els.enhanceMode.value,
              autoDeskew: item.autoDeskew !== undefined ? item.autoDeskew : els.chkDeskew.checked,
              ocrLang,
            },
            [ocrBuf],
            120000
          );

          const processedUrl = rgbaBufferToJpegUrl(data.buffer, data.width, data.height, 0.92);
          data.processed_image = processedUrl;
          item.ocrResult = data;
          item.processedUrl = processedUrl;
          item.status = "done";
          successCount++;

          combinedTexts.push(`--- [${i + 1}/${total}: ${item.name}] ---\n${data.text || "(텍스트 없음)"}`);

          if (i === total - 1 || item.id === state.activeQueueId) {
            state.lastOcrResult = data;
            state.processedPreviewUrl = processedUrl;
            state.showingBeforeCompare = false;
            showPreviewImage(processedUrl, data);
          }
        } catch (err) {
          item.status = "error";
          combinedTexts.push(`--- [${i + 1}/${total}: ${item.name}] ---\n[오류: ${err.message}]`);
        }
        renderBatchQueue();
      }

      const fullCombined = combinedTexts.join("\n\n");
      els.ocrTextOutput.value = fullCombined;
      syncTextActionButtons();
      updateStatsChips({
        일괄완료: `${successCount}/${total}장`,
        인식언어: ocrLang.toUpperCase(),
        상태: "검색 PDF 저장 가능",
      });

      const lastDone = [...state.queue].reverse().find((q) => q.status === "done");
      if (fullCombined.trim()) {
        const thumb = await makeThumbnailDataUrl(lastDone ? lastDone.processedUrl : "");
        await saveHistoryEntry({
          ocrLang,
          text: fullCombined,
          avgConfidence: lastDone && lastDone.ocrResult ? lastDone.ocrResult.stats.avg_confidence : 0,
          thumbnailUrl: thumb,
        });
      }
      showToast(`일괄 OCR 완료 (${successCount}/${total}장). 검색 PDF로 저장할 수 있습니다.`);
    } finally {
      setBusy(false);
    }
  }

  // -------------------- Corner Editor & Image Loading --------------------
  async function loadDecodedImage(decoded, opts = {}) {
    const myDocToken = ++state.docToken;
    stopCamera();
    state.activeQueueId = opts.queueId || null;
    state.sourceImageData = {
      buffer: decoded.buffer,
      width: decoded.width,
      height: decoded.height,
    };
    state.rotateDeg = 0;
    state.lastOcrResult = null;
    state.processedPreviewUrl = null;
    state.showingBeforeCompare = false;
    state.regionSelectMode = false;
    els.btnRegionOcr.classList.remove("active-toggle");
    els.previewStage.classList.remove("region-selecting");
    els.btnToggleCompare.disabled = true;

    els.cameraView.classList.add("hidden");
    els.uploadView.classList.add("hidden");
    els.editorView.classList.remove("hidden");
    els.btnRetake.classList.remove("hidden");
    state.sourcePreviewUrl = decoded.dataUrl;
    setBusy(true, "문서 영역 분석 중...");

    try {
      if (opts.existingCorners) {
        state.corners = opts.existingCorners;
      } else {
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
        updateStatsChips({
          원본크기: `${data.width}×${data.height}`,
          초점선명도: data.sharpness,
          문서탐지: data.detected ? "자동 감지됨" : "전체 영역",
        });
      }

      await renderCornerEditorImage(state.sourcePreviewUrl);
      if (myDocToken !== state.docToken) return;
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
    const maxH = 335;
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
    if (bestIdx >= 0) {
      state.dragCornerIdx = bestIdx;
      drawCornerCanvas();
      evt.preventDefault();
    }
  }

  function onCanvasPointerMove(evt) {
    if (state.dragCornerIdx < 0) return;
    const { x, y } = getCanvasPointerPos(evt);
    const nx = Math.min(1, Math.max(0, x / els.cornerCanvas.width));
    const ny = Math.min(1, Math.max(0, y / els.cornerCanvas.height));
    state.corners[state.dragCornerIdx] = [Number(nx.toFixed(4)), Number(ny.toFixed(4))];
    drawCornerCanvas();
    evt.preventDefault();
  }

  function onCanvasPointerUp() {
    if (state.dragCornerIdx >= 0) {
      state.dragCornerIdx = -1;
      drawCornerCanvas();
    }
  }

  // -------------------- Preview & OCR Execution --------------------
  async function refreshPreview(expectedToken = state.docToken) {
    if (!state.sourceImageData) return;
    exitTranslationFocusMode(false);
    try {
      const transferBuf = state.sourceImageData.buffer.slice(0);
      const data = await callWorker(
        "preview",
        {
          buffer: transferBuf,
          width: state.sourceImageData.width,
          height: state.sourceImageData.height,
          corners: state.corners,
          rotateDeg: state.rotateDeg,
          mode: els.enhanceMode.value,
          autoDeskew: els.chkDeskew.checked,
        },
        [transferBuf]
      );
      if (expectedToken !== state.docToken) return;

      const url = rgbaBufferToJpegUrl(data.buffer, data.width, data.height, 0.9);
      state.processedPreviewUrl = url;
      state.showingBeforeCompare = false;
      els.btnToggleCompare.disabled = !state.sourcePreviewUrl;
      els.btnToggleCompare.textContent = "보정 전 보기";
      showPreviewImage(url, state.lastOcrResult);
      syncTextActionButtons();
    } catch (err) {
      if (expectedToken === state.docToken) {
        showToast(`미리보기 오류: ${err.message}`);
      }
    }
  }

  async function runOcr() {
    if (!state.sourceImageData || state.busy) return;
    const expectedToken = state.docToken;
    const ocrLang = els.ocrLangSelect.value || "ko";
    exitTranslationFocusMode(false);
    setBusy(true, "문서 보정 및 텍스트 인식 중...");
    els.blockInspector.classList.add("hidden");

    try {
      const transferBuf = state.sourceImageData.buffer.slice(0);
      const data = await callWorker(
        "ocr",
        {
          buffer: transferBuf,
          width: state.sourceImageData.width,
          height: state.sourceImageData.height,
          corners: state.corners,
          rotateDeg: state.rotateDeg,
          mode: els.enhanceMode.value,
          autoDeskew: els.chkDeskew.checked,
          ocrLang,
        },
        [transferBuf],
        120000
      );
      if (expectedToken !== state.docToken) return;

      const processedUrl = rgbaBufferToJpegUrl(data.buffer, data.width, data.height, 0.92);
      data.processed_image = processedUrl;
      state.lastOcrResult = data;
      state.processedPreviewUrl = processedUrl;
      state.showingBeforeCompare = false;
      els.btnToggleCompare.disabled = !state.sourcePreviewUrl;
      els.btnToggleCompare.textContent = "보정 전 보기";

      if (state.activeQueueId) {
        const qItem = state.queue.find((q) => q.id === state.activeQueueId);
        if (qItem) {
          qItem.corners = state.corners;
          qItem.rotateDeg = state.rotateDeg;
          qItem.mode = els.enhanceMode.value;
          qItem.autoDeskew = els.chkDeskew.checked;
          qItem.ocrResult = data;
          qItem.processedUrl = processedUrl;
          qItem.status = "done";
          renderBatchQueue();
        }
      }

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
        showToast("텍스트가 검출되지 않았습니다. 보정 모드나 인식 언어를 확인해 보세요.");
      } else {
        const thumb = await makeThumbnailDataUrl(processedUrl);
        await saveHistoryEntry({
          ocrLang,
          text: data.text,
          avgConfidence: s.avg_confidence,
          thumbnailUrl: thumb,
        });
        if (els.chkAutoTranslate.checked) {
          await runTranslation();
        } else {
          showToast("OCR 인식이 완료되었습니다.");
        }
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

  // -------------------- Partial Region Drag OCR --------------------
  function setRegionSelectMode(enabled) {
    state.regionSelectMode = Boolean(enabled);
    els.btnRegionOcr.classList.toggle("active-toggle", state.regionSelectMode);
    els.previewStage.classList.toggle("region-selecting", state.regionSelectMode);
    els.regionSelectBox.classList.add("hidden");
    state.regionDrag = null;
    if (state.regionSelectMode) {
      showToast("결과 이미지 위를 드래그하면 해당 영역만 재인식합니다.");
    }
  }

  function getStageClientXY(evt) {
    const t = evt.touches && evt.touches[0] ? evt.touches[0] : evt.changedTouches && evt.changedTouches[0];
    return {
      cx: t ? t.clientX : evt.clientX,
      cy: t ? t.clientY : evt.clientY,
    };
  }

  function onPreviewPointerDown(evt) {
    if (!state.regionSelectMode || state.busy || !els.resultImage.naturalWidth) return;
    const rect = els.resultImage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const { cx, cy } = getStageClientXY(evt);
    const sx = Math.min(rect.width, Math.max(0, cx - rect.left));
    const sy = Math.min(rect.height, Math.max(0, cy - rect.top));
    state.regionDrag = { sx, sy, ex: sx, ey: sy, rect };
    els.regionSelectBox.style.left = `${sx}px`;
    els.regionSelectBox.style.top = `${sy}px`;
    els.regionSelectBox.style.width = "0px";
    els.regionSelectBox.style.height = "0px";
    els.regionSelectBox.classList.remove("hidden");
    evt.preventDefault();
  }

  function onPreviewPointerMove(evt) {
    if (!state.regionDrag) return;
    const { rect, sx, sy } = state.regionDrag;
    const { cx, cy } = getStageClientXY(evt);
    const ex = Math.min(rect.width, Math.max(0, cx - rect.left));
    const ey = Math.min(rect.height, Math.max(0, cy - rect.top));
    state.regionDrag.ex = ex;
    state.regionDrag.ey = ey;

    els.regionSelectBox.style.left = `${Math.min(sx, ex)}px`;
    els.regionSelectBox.style.top = `${Math.min(sy, ey)}px`;
    els.regionSelectBox.style.width = `${Math.abs(ex - sx)}px`;
    els.regionSelectBox.style.height = `${Math.abs(ey - sy)}px`;
    evt.preventDefault();
  }

  async function onPreviewPointerUp() {
    if (!state.regionDrag) return;
    const { sx, sy, ex, ey, rect } = state.regionDrag;
    state.regionDrag = null;
    els.regionSelectBox.classList.add("hidden");

    const boxW = Math.abs(ex - sx);
    const boxH = Math.abs(ey - sy);
    if (boxW < 12 || boxH < 12) return;

    setRegionSelectMode(false);
    const natW = els.resultImage.naturalWidth;
    const natH = els.resultImage.naturalHeight;
    const cropX = Math.max(0, Math.floor((Math.min(sx, ex) / rect.width) * natW));
    const cropY = Math.max(0, Math.floor((Math.min(sy, ey) / rect.height) * natH));
    const cropW = Math.max(16, Math.min(natW - cropX, Math.ceil((boxW / rect.width) * natW)));
    const cropH = Math.max(16, Math.min(natH - cropY, Math.ceil((boxH / rect.height) * natH)));

    const upscale = Math.min(cropW, cropH) < 160 ? 2 : 1;
    const outW = cropW * upscale;
    const outH = cropH * upscale;

    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(els.resultImage, cropX, cropY, cropW, cropH, 0, 0, outW, outH);
    const imgData = ctx.getImageData(0, 0, outW, outH);

    exitTranslationFocusMode(false);
    setBusy(true, "선택 영역 재인식 중...");
    try {
      const buf = imgData.data.buffer;
      const res = await callWorker(
        "ocr",
        {
          buffer: buf,
          width: outW,
          height: outH,
          ocrLang: els.ocrLangSelect.value || "ko",
          skipPreprocess: true,
        },
        [buf],
        90000
      );
      if (res.text) {
        const cur = els.ocrTextOutput.value.trim();
        els.ocrTextOutput.value = cur ? `${cur}\n\n[부분 영역 인식]\n${res.text}` : res.text;
        syncTextActionButtons();
        showToast(`부분 영역 인식 완료 (신뢰도 ${(res.stats.avg_confidence * 100).toFixed(1)}%)`);
      } else {
        showToast("선택 영역에서 텍스트를 찾지 못했습니다.");
      }
    } catch (err) {
      showToast(`부분 인식 오류: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  function showPreviewImage(imageUrl, ocrData) {
    els.previewEmpty.classList.add("hidden");
    els.previewStage.classList.remove("hidden");
    els.resultImage.onload = () => {
      renderOverlayBoxes(ocrData);
      syncTextActionButtons();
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
    if (idx >= 0) {
      els.ocrTextOutput.focus();
      els.ocrTextOutput.setSelectionRange(idx, idx + snippet.length);
    }
  }

  function resetToInputMode(mode) {
    exitTranslationFocusMode(false);
    setRegionSelectMode(false);
    state.docToken++;
    state.inputMode = mode;
    state.sourceImageData = null;
    state.sourceImageEl = null;
    state.lastOcrResult = null;
    state.sourcePreviewUrl = null;
    state.processedPreviewUrl = null;
    state.activeQueueId = null;

    els.editorView.classList.add("hidden");
    els.btnRetake.classList.add("hidden");
    els.previewStage.classList.add("hidden");
    els.previewEmpty.classList.remove("hidden");
    els.ocrTextOutput.value = "";
    els.translatedTextOutput.value = "";
    els.translationResultBox.classList.add("hidden");
    els.transMetaBadge.textContent = "";
    els.findReplaceBar.classList.add("hidden");
    syncTextActionButtons();
    els.btnToggleCompare.disabled = true;
    els.blockInspector.classList.add("hidden");
    updateStatsChips({ 상태: "대기 중" });
    renderBatchQueue();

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

  // -------------------- Text Post-Processing & Free TTS --------------------
  function mergeBrokenLines(raw) {
    const lines = raw.replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let buf = "";
    for (const line of lines) {
      const t = line.trim();
      if (!t) {
        if (buf) {
          out.push(buf);
          buf = "";
        }
        out.push("");
        continue;
      }
      if (/^([-*•▪◦]|\d+[.)]|---+)/.test(t)) {
        if (buf) out.push(buf);
        buf = t;
        continue;
      }
      if (!buf) {
        buf = t;
      } else if (/[.!?。！？:]$/.test(buf)) {
        out.push(buf);
        buf = t;
      } else {
        buf += " " + t;
      }
    }
    if (buf) out.push(buf);
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function cleanExtraSpaces(raw) {
    return raw
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((l) => l.replace(/[ \t]{2,}/g, " ").trim())
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function guessSpeechLang(text, explicitCode = "") {
    if (explicitCode === "ko") return "ko-KR";
    if (explicitCode === "en") return "en-US";
    if (explicitCode === "ja") return "ja-JP";
    if (explicitCode === "zh" || explicitCode === "zh-CN") return "zh-CN";
    if (explicitCode === "zh-TW") return "zh-TW";
    if (/[\uac00-\ud7af]/.test(text)) return "ko-KR";
    if (/[\u3040-\u30ff]/.test(text)) return "ja-JP";
    if (/[\u4e00-\u9fff]/.test(text)) return "zh-CN";
    return "en-US";
  }

  function resetTtsButtons() {
    if (els.btnSpeakOcr) els.btnSpeakOcr.textContent = "🔊 원문 읽기";
    if (els.btnSpeakTrans) els.btnSpeakTrans.textContent = "🔊 읽기";
    state.activeTtsBtn = null;
  }

  function toggleSpeakText(text, langCode, btnEl) {
    if (!window.speechSynthesis) {
      showToast("이 브라우저는 무료 음성 읽기(TTS)를 지원하지 않습니다.");
      return;
    }
    const clean = (text || "").trim();
    if (!clean) return;

    if (window.speechSynthesis.speaking && state.activeTtsBtn === btnEl) {
      window.speechSynthesis.cancel();
      resetTtsButtons();
      return;
    }

    window.speechSynthesis.cancel();
    resetTtsButtons();

    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = guessSpeechLang(clean, langCode);
    utter.rate = 1.0;
    utter.onend = resetTtsButtons;
    utter.onerror = resetTtsButtons;

    state.activeTtsBtn = btnEl;
    btnEl.textContent = "⏹ 중지";
    window.speechSynthesis.speak(utter);
  }

  // -------------------- Event Bindings --------------------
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
  els.btnTorch.addEventListener("click", async () => {
    if (!state.videoTrack || !state.videoTrack.applyConstraints) return;
    const next = !state.torchOn;
    try {
      await state.videoTrack.applyConstraints({ advanced: [{ torch: next }] });
      state.torchOn = next;
      els.btnTorch.textContent = next ? "플래시 ON" : "플래시 OFF";
      els.btnTorch.classList.toggle("active-toggle", next);
    } catch {
      showToast("이 카메라는 플래시 제어를 허용하지 않습니다.");
    }
  });
  els.zoomSlider.addEventListener("input", async () => {
    const val = Number(els.zoomSlider.value);
    els.zoomValText.textContent = `${val.toFixed(1)}×`;
    if (state.videoTrack && state.videoTrack.applyConstraints) {
      state.videoTrack.applyConstraints({ advanced: [{ zoom: val }] }).catch(() => {});
    }
  });
  els.btnRetryCamera.addEventListener("click", () => startCamera(els.cameraSelect.value));
  els.btnCapture.addEventListener("click", captureSharpestBurstFrame);

  els.btnAddQueue.addEventListener("click", async () => {
    if (state.capturing || state.busy) return;
    els.btnAddQueue.disabled = true;
    try {
      const frame = await grabCameraBurstFrame();
      if (!frame) return;
      enqueueImageItem(frame, `촬영 ${state.queue.length + 1}`);
      showToast(`대기열에 담았습니다 (총 ${state.queue.length}장). 계속 촬영하거나 '일괄 OCR 실행'을 누르세요.`);
    } finally {
      if (state.stream && els.videoPreview.videoWidth) {
        els.btnAddQueue.disabled = false;
      }
    }
  });

  els.btnQueueAddCurrent.addEventListener("click", () => {
    if (!state.sourceImageData || !state.sourcePreviewUrl) return;
    const id = enqueueImageItem(
      {
        dataUrl: state.sourcePreviewUrl,
        width: state.sourceImageData.width,
        height: state.sourceImageData.height,
      },
      `문서 ${state.queue.length + 1}`
    );
    const added = state.queue.find((q) => q.id === id);
    if (added) {
      added.corners = state.corners;
      added.rotateDeg = state.rotateDeg;
      added.mode = els.enhanceMode.value;
      added.autoDeskew = els.chkDeskew.checked;
      if (state.lastOcrResult && state.processedPreviewUrl) {
        added.ocrResult = state.lastOcrResult;
        added.processedUrl = state.processedPreviewUrl;
        added.status = "done";
      }
      state.activeQueueId = id;
      renderBatchQueue();
    }
    showToast(`현재 문서를 대기열에 추가했습니다 (총 ${state.queue.length}장).`);
  });

  els.btnRunBatchOcr.addEventListener("click", runBatchQueueOcr);
  els.btnClearQueue.addEventListener("click", () => {
    state.queue = [];
    state.activeQueueId = null;
    renderBatchQueue();
  });

  // Searchable PDF export (single + batch)
  async function exportSearchablePdfFromPages(pages, filenamePrefix) {
    if (!pages.length) return;
    showToast("검색 가능한 PDF를 생성하는 중...");
    try {
      const pdfBytes = await window.PdfExporter.buildSearchablePdf(pages);
      const blob = new Blob([pdfBytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${filenamePrefix}_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("검색 가능한 PDF 저장이 완료되었습니다.");
    } catch (err) {
      showToast(`PDF 저장 실패: ${err.message}`);
    }
  }

  els.btnDownloadSearchablePdf.addEventListener("click", () => {
    if (!state.lastOcrResult) return;
    exportSearchablePdfFromPages(
      [
        {
          imageDataUrl: state.processedPreviewUrl || state.sourcePreviewUrl,
          width: state.lastOcrResult.stats.image_width,
          height: state.lastOcrResult.stats.image_height,
          blocks: state.lastOcrResult.blocks || [],
        },
      ],
      "ocr_searchable"
    );
  });

  els.btnExportQueuePdf.addEventListener("click", () => {
    const donePages = state.queue
      .filter((q) => q.status === "done" && q.ocrResult)
      .map((q) => ({
        imageDataUrl: q.processedUrl || q.dataUrl,
        width: q.ocrResult.stats.image_width,
        height: q.ocrResult.stats.image_height,
        blocks: q.ocrResult.blocks || [],
      }));
    if (!donePages.length) {
      showToast("먼저 '일괄 OCR 실행'을 완료해 주세요.");
      return;
    }
    exportSearchablePdfFromPages(donePages, "ocr_batch_searchable");
  });

  // Spacebar shutter shortcut
  window.addEventListener("keydown", (e) => {
    const modalsClosed =
      infoModal.classList.contains("hidden") &&
      els.structuredModal.classList.contains("hidden") &&
      els.historyModal.classList.contains("hidden");
    if (
      e.code === "Space" &&
      state.inputMode === "camera" &&
      !state.sourceImageData &&
      !els.btnCapture.disabled &&
      modalsClosed &&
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
    if (e.target.files && e.target.files.length) {
      handleIncomingFiles(e.target.files);
    }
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
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      handleIncomingFiles(e.dataTransfer.files);
    }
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
          handleIncomingFiles([blob]);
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
    state.corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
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
  els.ocrLangSelect.addEventListener("change", () => {
    const label = els.ocrLangSelect.options[els.ocrLangSelect.selectedIndex].textContent;
    showToast(`인식 언어를 '${label}'로 설정했습니다.`);
  });
  els.btnPreview.addEventListener("click", () => refreshPreview());
  els.btnRunOcr.addEventListener("click", runOcr);

  els.btnRegionOcr.addEventListener("click", () => setRegionSelectMode(!state.regionSelectMode));
  els.previewStage.addEventListener("mousedown", onPreviewPointerDown);
  window.addEventListener("mousemove", onPreviewPointerMove);
  window.addEventListener("mouseup", onPreviewPointerUp);
  els.previewStage.addEventListener("touchstart", onPreviewPointerDown, { passive: false });
  window.addEventListener("touchmove", onPreviewPointerMove, { passive: false });
  window.addEventListener("touchend", onPreviewPointerUp);

  els.chkShowBoxes.addEventListener("change", () => renderOverlayBoxes(state.lastOcrResult));

  els.btnToggleCompare.addEventListener("click", () => {
    if (!state.sourcePreviewUrl || !state.processedPreviewUrl) return;
    setRegionSelectMode(false);
    state.showingBeforeCompare = !state.showingBeforeCompare;
    if (state.showingBeforeCompare) {
      els.resultImage.src = state.sourcePreviewUrl;
      els.btnToggleCompare.textContent = "보정 후 보기";
    } else {
      els.resultImage.src = state.processedPreviewUrl;
      els.btnToggleCompare.textContent = "보정 전 보기";
    }
    syncTextActionButtons();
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

  // Text post-processing + Find/Replace + TTS
  els.btnMergeLines.addEventListener("click", () => {
    if (!els.ocrTextOutput.value.trim()) return;
    els.ocrTextOutput.value = mergeBrokenLines(els.ocrTextOutput.value);
    syncTextActionButtons();
    showToast("끊긴 줄바꿈을 문단으로 병합했습니다.");
  });
  els.btnCleanSpaces.addEventListener("click", () => {
    if (!els.ocrTextOutput.value.trim()) return;
    els.ocrTextOutput.value = cleanExtraSpaces(els.ocrTextOutput.value);
    syncTextActionButtons();
    showToast("불필요한 공백과 빈 줄을 정리했습니다.");
  });
  els.btnToggleFind.addEventListener("click", () => {
    els.findReplaceBar.classList.toggle("hidden");
    if (!els.findReplaceBar.classList.contains("hidden")) {
      els.findInput.focus();
    }
  });
  els.btnCloseFind.addEventListener("click", () => els.findReplaceBar.classList.add("hidden"));
  els.btnReplaceAll.addEventListener("click", () => {
    const findStr = els.findInput.value;
    if (!findStr) {
      showToast("찾을 내용을 입력하세요.");
      return;
    }
    const replaceStr = els.replaceInput.value || "";
    const parts = els.ocrTextOutput.value.split(findStr);
    const count = parts.length - 1;
    if (count === 0) {
      showToast("일치하는 단어가 없습니다.");
      return;
    }
    els.ocrTextOutput.value = parts.join(replaceStr);
    syncTextActionButtons();
    showToast(`${count}건을 바꾸었습니다.`);
  });
  els.btnSpeakOcr.addEventListener("click", () => {
    toggleSpeakText(els.ocrTextOutput.value, els.ocrLangSelect.value, els.btnSpeakOcr);
  });
  els.btnSpeakTrans.addEventListener("click", () => {
    toggleSpeakText(els.translatedTextOutput.value, els.targetLangSelect.value, els.btnSpeakTrans);
  });

  // -------------------- Structured Extraction Modal --------------------
  function renderStructuredModal(kind) {
    state.structKind = kind;
    els.btnStructTable.classList.toggle("active", kind === "table");
    els.btnStructReceipt.classList.toggle("active", kind === "receipt");
    els.btnStructCard.classList.toggle("active", kind === "card");

    const text = els.ocrTextOutput.value || "";
    const blocks = state.lastOcrResult && state.lastOcrResult.blocks ? state.lastOcrResult.blocks : [];
    const res = window.StructuredExtractor.extractStructured(kind, text, blocks);
    state.lastStructResult = res;

    els.structuredPreviewArea.innerHTML = "";
    if (kind === "table") {
      if (!res.rows || !res.rows.length) {
        els.structuredPreviewArea.innerHTML = `<p style="color:var(--text-muted);font-size:13px;">좌표 기반 표 블록이 없습니다. 단일 이미지 OCR 실행 후 표 추출을 사용해 보세요.</p>`;
        return;
      }
      const table = document.createElement("table");
      table.className = "struct-table";
      res.rows.forEach((row, rIdx) => {
        const tr = document.createElement("tr");
        row.forEach((cell) => {
          const el = document.createElement(rIdx === 0 ? "th" : "td");
          el.textContent = cell;
          tr.appendChild(el);
        });
        table.appendChild(tr);
      });
      els.structuredPreviewArea.appendChild(table);
    } else {
      const grid = document.createElement("div");
      grid.className = "struct-kv-grid";
      (res.fields || []).forEach((f) => {
        const card = document.createElement("div");
        card.className = "struct-kv-card";
        const sp = document.createElement("span");
        sp.textContent = f.label;
        const st = document.createElement("strong");
        st.textContent = f.value;
        card.appendChild(sp);
        card.appendChild(st);
        grid.appendChild(card);
      });
      els.structuredPreviewArea.appendChild(grid);
    }
  }

  els.btnStructured.addEventListener("click", () => {
    renderStructuredModal(state.structKind || "table");
    els.structuredModal.classList.remove("hidden");
  });
  els.btnStructTable.addEventListener("click", () => renderStructuredModal("table"));
  els.btnStructReceipt.addEventListener("click", () => renderStructuredModal("receipt"));
  els.btnStructCard.addEventListener("click", () => renderStructuredModal("card"));
  els.btnCloseStructured.addEventListener("click", () => els.structuredModal.classList.add("hidden"));
  els.structuredModal.addEventListener("click", (e) => {
    if (e.target === els.structuredModal) els.structuredModal.classList.add("hidden");
  });
  els.btnCopyTsv.addEventListener("click", async () => {
    if (!state.lastStructResult || !state.lastStructResult.tsv_text) return;
    await navigator.clipboard.writeText(state.lastStructResult.tsv_text);
    showToast("엑셀 붙여넣기용(TSV)으로 복사했습니다.");
  });
  els.btnDownloadCsv.addEventListener("click", () => {
    if (!state.lastStructResult || !state.lastStructResult.csv_text) return;
    const blob = new Blob(["\uFEFF" + state.lastStructResult.csv_text], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ocr_${state.structKind}_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // -------------------- History Modal --------------------
  async function renderHistoryModalList() {
    const items = await queryHistoryEntries(els.historySearchInput.value || "");
    els.historyList.innerHTML = "";
    if (!items.length) {
      els.historyList.innerHTML = `<p style="color:var(--text-muted);font-size:13px;">저장된 OCR 기록이 없습니다.</p>`;
      return;
    }

    items.forEach((item) => {
      const card = document.createElement("div");
      card.className = "history-card";

      if (item.thumbnailUrl) {
        const img = document.createElement("img");
        img.className = "history-thumb";
        img.src = item.thumbnailUrl;
        img.alt = "문서 썸네일";
        card.appendChild(img);
      } else {
        const empty = document.createElement("div");
        empty.className = "history-thumb-empty";
        empty.textContent = "문서";
        card.appendChild(empty);
      }

      const body = document.createElement("div");
      const meta = document.createElement("div");
      meta.className = "history-meta";
      const dt = (item.createdAt || "").replace("T", " ").slice(0, 19);
      meta.innerHTML = `<span>${dt}</span><span>언어: <strong>${(item.ocrLang || "ko").toUpperCase()}</strong></span><span>신뢰도: ${(Number(item.avgConfidence || 0) * 100).toFixed(1)}%</span>`;
      const snip = document.createElement("div");
      snip.className = "history-snippet";
      snip.textContent = (item.text || "").slice(0, 200);
      body.appendChild(meta);
      body.appendChild(snip);
      card.appendChild(body);

      const actions = document.createElement("div");
      actions.className = "history-actions";
      const btnLoad = document.createElement("button");
      btnLoad.type = "button";
      btnLoad.className = "btn btn-secondary btn-xs";
      btnLoad.textContent = "불러오기";
      btnLoad.addEventListener("click", () => {
        els.ocrTextOutput.value = item.text || "";
        if (item.translatedText) {
          els.translatedTextOutput.value = item.translatedText;
          els.translationResultBox.classList.remove("hidden");
        }
        if (item.thumbnailUrl && !state.processedPreviewUrl) {
          showPreviewImage(item.thumbnailUrl, null);
        }
        syncTextActionButtons();
        els.historyModal.classList.add("hidden");
        showToast("기록에서 텍스트를 불러왔습니다.");
      });

      const btnDel = document.createElement("button");
      btnDel.type = "button";
      btnDel.className = "btn btn-ghost btn-xs";
      btnDel.textContent = "삭제";
      btnDel.addEventListener("click", async () => {
        await deleteHistoryById(item.id);
        await renderHistoryModalList();
      });

      actions.appendChild(btnLoad);
      actions.appendChild(btnDel);
      card.appendChild(actions);
      els.historyList.appendChild(card);
    });
  }

  els.btnHistory.addEventListener("click", async () => {
    await renderHistoryModalList();
    els.historyModal.classList.remove("hidden");
  });
  els.btnCloseHistory.addEventListener("click", () => els.historyModal.classList.add("hidden"));
  els.historyModal.addEventListener("click", (e) => {
    if (e.target === els.historyModal) els.historyModal.classList.add("hidden");
  });
  els.historySearchInput.addEventListener("input", () => renderHistoryModalList());
  els.btnClearHistory.addEventListener("click", async () => {
    await clearAllHistoryDb();
    await renderHistoryModalList();
    showToast("모든 로컬 기록을 삭제했습니다.");
  });

  // -------------------- Zero-Cost Translation --------------------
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

  function detectScriptFallback(text) {
    if (/[\uac00-\ud7af]/.test(text)) return "ko";
    if (/[\u3040-\u30ff]/.test(text)) return "ja";
    if (/[\u4e00-\u9fff]/.test(text)) return "zh-CN";
    return "en";
  }

  function chunkTextForTranslation(text, maxChars = 1500) {
    const clean = text.trim();
    if (!clean) return [];
    const chunks = [];
    let current = "";
    for (const para of clean.split("\n")) {
      const candidate = current ? `${current}\n${para}` : para;
      if (candidate.length <= maxChars) {
        current = candidate;
      } else {
        if (current) chunks.push(current);
        if (para.length <= maxChars) {
          current = para;
        } else {
          for (let i = 0; i < para.length; i += maxChars) {
            chunks.push(para.slice(i, i + maxChars));
          }
          current = "";
        }
      }
    }
    if (current) chunks.push(current);
    return chunks;
  }

  async function translateViaGoogleFree(text, srcLang, targetLang) {
    const parts = [];
    let detected = srcLang === "auto" ? detectScriptFallback(text) : srcLang;
    for (const chunk of chunkTextForTranslation(text, 1500)) {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
        srcLang
      )}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(chunk)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      if (Array.isArray(payload) && Array.isArray(payload[0])) {
        parts.push(payload[0].map((seg) => (seg && seg[0]) || "").join(""));
      }
      if (srcLang === "auto" && payload && typeof payload[2] === "string") {
        detected = payload[2];
      }
    }
    return { translatedText: parts.join("\n").trim(), detectedSource: detected };
  }

  async function translateViaMyMemoryFree(text, srcLang, targetLang) {
    const resolvedSrc = srcLang === "auto" ? detectScriptFallback(text) : srcLang;
    if (resolvedSrc === targetLang) {
      return { translatedText: text.trim(), detectedSource: resolvedSrc };
    }
    const parts = [];
    for (const chunk of chunkTextForTranslation(text, 450)) {
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
        chunk
      )}&langpair=${encodeURIComponent(`${resolvedSrc}|${targetLang}`)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      if (payload.responseStatus !== 200) {
        throw new Error(payload.responseDetails || "MyMemory error");
      }
      parts.push((payload.responseData && payload.responseData.translatedText) || "");
    }
    return { translatedText: parts.join("\n").trim(), detectedSource: resolvedSrc };
  }

  async function runTranslation() {
    const text = els.ocrTextOutput.value.trim();
    if (!text) {
      showToast("먼저 OCR 텍스트를 인식하거나 입력해 주세요.");
      return;
    }

    const srcLang = els.srcLangSelect.value;
    const targetLang = els.targetLangSelect.value;
    state.translating = true;
    els.btnTranslate.disabled = true;
    els.btnTranslate.textContent = "번역 중...";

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
    if (e.key === "Escape") {
      closeInfoModal();
      els.structuredModal.classList.add("hidden");
      els.historyModal.classList.add("hidden");
      setRegionSelectMode(false);
    }
  });

  // -------------------- PWA Offline Registration --------------------
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    els.btnInstallPwa.classList.remove("hidden");
  });
  els.btnInstallPwa.addEventListener("click", async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    const choice = await state.deferredInstallPrompt.userChoice;
    if (choice && choice.outcome === "accepted") {
      els.btnInstallPwa.classList.add("hidden");
    }
    state.deferredInstallPrompt = null;
  });

  if (
    "serviceWorker" in navigator &&
    (location.protocol === "https:" ||
      location.hostname === "localhost" ||
      location.hostname === "127.0.0.1")
  ) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  // Boot
  refreshHistoryBadge();
  warmupEngine();
  startCamera();
})();
