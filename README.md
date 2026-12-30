# 스마트 문서 OCR 웹앱 (Smart Document OCR Web App)

> 현재 버전: **v1.2.0** (2026-12-30) · [사용설명서](USER_GUIDE.md) · [변경 이력](CHANGELOG.md)

카메라로 촬영하거나 업로드한 한국어/영문 문서를 전처리로 또렷하게 보정한 뒤, 무료 로컬 ONNX 기반 **PP-OCRv5 한국어 엔진**으로 정확하게 텍스트를 추출하는 OCR 웹 애플리케이션입니다.

- **웹에서 바로 실행 (GitHub Pages)**: https://kiuza1004.github.io/ocr_app/
- **Windows 단일 실행파일 다운로드**: [Releases (OCR_App.exe)](https://github.com/kiuza1004/ocr_app/releases)

---

## 주요 기능
- **카메라 촬영 및 선명도 최적화**
  - 실시간 초점 선명도 게이지, `촬영 (Space)` 단축키, 연속 프레임 중 최적 선명 프레임 자동 선택
  - 카메라 선택 및 좌우 반전 지원
- **문서 전처리 파이프라인 (인식률 향상)**
  - 자동 사각형 문서 경계 탐지 + 4모서리 드래그 원근 보정
  - `90°` 회전 및 미세 기울기 자동 보정(Deskew)
  - 그림자/불균일 조명 제거, 대비 향상, 선명화 (`문서 스캔` / `고대비 흑백` / `선명한 컬러` / `원본`)
  - 보정 전/후 비교 보기
- **100% 무료 로컬 고정밀 한국어/영문 OCR**
  - `PP-OCRv5 Mobile Det` + `Korean PP-OCRv5 Rec` ONNX 모델 내장
  - 웹 버전(`docs/`): `onnxruntime-web@1.19.2` WASM + 순수 JS `ImgOps` Web Worker로 서버 없이 브라우저에서 직접 추론
  - 데스크톱 버전(`app/`, `OCR_App.exe`): FastAPI + OpenCV + RapidOCR(ONNXRuntime) 로컬 서버 구동
  - 바운딩 박스 SVG 오버레이, 신뢰도 확인, 전체 복사 및 TXT 저장 지원
  - **다국어 무료 번역**: 인식 결과를 한국어·영어·일본어·중국어 등 9개 언어로 즉시 번역 (`자동 감지`, `자동 번역`, `번역 복사`, `TXT 저장`)

---

## 폴더 구조
```text
ocr_app/
├── app/                      # 로컬 FastAPI 백엔드 및 데스크톱용 프론트엔드
│   ├── api/routes.py         # /api/health, /api/detect-corners, /api/preview, /api/ocr
│   ├── core/
│   │   ├── ocr_engine.py     # RapidOCR PP-OCRv5 한국어 엔진 및 줄 정렬
│   │   ├── paths.py          # 소스 및 PyInstaller 실행파일 경로 호환
│   │   └── preprocess.py     # OpenCV 원근 보정, 기울기 보정, 그림자 제거/선명화
│   ├── static/               # 로컬 서버용 HTML/CSS/JS 프론트엔드
│   └── main.py               # FastAPI 앱 진입점
├── docs/                     # GitHub Pages 전용 무설치 정적 브라우저 OCR 웹앱
│   ├── index.html / styles.css / app.js
│   ├── img_ops.js            # 순수 JS 문서 보정 및 DBNet 후처리
│   ├── ocr_worker.js         # ONNX Runtime Web WASM OCR 워커
│   ├── vendor/ort/           # onnxruntime-web@1.19.2 런타임
│   └── models/               # PP-OCRv5 ONNX 모델 및 한국어 사전
├── models/                   # 데스크톱 백엔드용 PP-OCRv5 ONNX 모델
├── scripts/build_exe.py      # Windows 실행파일(.exe) 빌드 스크립트
├── tests/                    # 전처리, OCR 정확도 및 API 통합 테스트
├── VERSION                   # 현재 버전 정보 (1.1.0)
├── USER_GUIDE.md             # 상세 사용자 매뉴얼
├── CHANGELOG.md              # 버전별 변경 이력
├── ocr_app.spec              # PyInstaller 빌드 설정
├── requirements.txt          # 하위 호환성 고정 의존성
└── run.py                    # 로컬 웹서버 실행 및 브라우저 자동 오픈 런처
```

---

## 실행 및 빌드 방법

### 1. 웹 브라우저에서 바로 사용
- https://kiuza1004.github.io/ocr_app/ 접속 (설치 불필요, HTTPS 환경에서 PC·모바일 카메라 지원)

### 2. Windows 실행파일(`OCR_App.exe`) 실행
- [GitHub Releases](https://github.com/kiuza1004/ocr_app/releases)에서 `OCR_App.exe` 다운로드 후 실행 → 브라우저(`http://127.0.0.1:8000`) 자동 오픈

### 3. 소스 실행 및 테스트
```powershell
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
python run.py
```

```powershell
# 전체 단위 및 API 통합 테스트
.\.venv\Scripts\python.exe -m pytest -v

# Windows 실행파일 빌드 (dist\OCR_App.exe)
.\.venv\Scripts\python.exe scripts\build_exe.py
```
