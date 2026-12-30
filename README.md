# 스마트 문서 OCR 웹앱 (Smart Document OCR Web App)

> 현재 버전: **v2.0.0** (2026-12-30) · [사용설명서](USER_GUIDE.md) · [변경 이력](CHANGELOG.md)

카메라로 촬영하거나 업로드한 이미지·PDF 문서를 전처리로 또렷하게 보정한 뒤, **100% 무료 로컬 ONNX 다국어 엔진(한국어·영어·일본어·중국어)** 으로 텍스트 추출, 표/영수증/명함 구조화, 검색 가능한 PDF 저장, 무료 번역 및 음성 읽기까지 제공하는 올인원 OCR 웹 애플리케이션입니다.

- **웹에서 바로 실행 (GitHub Pages)**: https://kiuza1004.github.io/ocr_app/
- **Windows 단일 실행파일 다운로드**: [Releases (OCR_App.exe)](https://github.com/kiuza1004/ocr_app/releases)

---

## 주요 기능
- **카메라 촬영 및 하드웨어 제어**
  - 실시간 초점 선명도 게이지, **`자동 촬영`**(초점 안정 시 자동 셔터), `촬영 (Space)`, 연속 최적 프레임 자동 선택
  - 카메라 선택, 좌우 반전, 하드웨어 **플래시(Torch)** 및 **줌 슬라이더**, **`+ 대기열`** 연속 촬영
- **이미지 · PDF 다중 페이지 입력 & 일괄 스캔**
  - `JPG/PNG/WEBP/BMP` 및 **다중 페이지 `.pdf` 업로드**, 화면 전역 `Ctrl + V` 붙여넣기
  - **다중 페이지 대기열**에서 여러 페이지를 모아 **`일괄 OCR 실행`** 및 투명 텍스트 레이어가 포함된 **`검색 PDF 저장`**
- **문서 전처리 & 부분 영역 드래그 OCR**
  - 자동 4모서리 원근 보정, `90°` 회전, 미세 기울기 자동 보정(Deskew), 4종 보정 모드(`문서 스캔`/`고대비 흑백`/`선명한 컬러`/`원본`)
  - 보정 전/후 비교 및 결과 이미지 위 마우스 드래그 **부분 영역 재인식**
- **100% 무료 로컬 다국어 OCR · 구조화 추출 · 번역 · TTS · 기록함 · PWA**
  - `PP-OCRv5 Mobile Det` + 다국어 Rec(`한국어+영어`, `영어 전용`, `일본어+영어`, `중국어+영어`)
  - **구조화 추출**: 표(엑셀용 TSV 복사·CSV 저장), 영수증 핵심 정보, 명함 연락처 추출
  - **텍스트 후처리 & 무료 TTS**: `줄바꿈 병합`, `공백 정리`, `찾기/바꾸기`, 무료 `speechSynthesis` 음성 읽기
  - **로컬 기록함**: 인식 결과/썸네일 자동 저장·검색·불러오기 (웹 `IndexedDB`, 데스크톱 `SQLite`)
  - **PWA 오프라인 지원**: 브라우저 앱 설치 및 오프라인 실행(`sw.js`)
  - **무료 다국어 번역**: 9개 언어 지원 및 번역 시 결과 창 전체 확대/재인식 시 자동 원복

---

## 폴더 구조
```text
ocr_app/
├── app/                      # 로컬 FastAPI 백엔드 및 데스크톱용 프론트엔드
│   ├── api/routes.py         # /api/ocr, /api/pdf/render, /api/export-pdf, /api/structured, /api/history 등
│   ├── core/
│   │   ├── ocr_engine.py     # RapidOCR 다국어(ko/en/ja/zh) 엔진 및 줄 정렬
│   │   ├── pdf_tools.py      # PyMuPDF PDF 렌더링 및 검색 가능한 PDF 생성
│   │   ├── structured.py     # 표/영수증/명함 로컬 구조화 추출
│   │   ├── history.py        # SQLite 로컬 인식 기록 저장소
│   │   ├── translator.py     # 9개 언어 무료 번역 + 폴백
│   │   ├── paths.py          # 소스 및 PyInstaller 실행파일 경로 호환
│   │   └── preprocess.py     # OpenCV 원근 보정, 기울기 보정, 그림자 제거/선명화
│   ├── static/               # 로컬 서버용 HTML/CSS/JS 프론트엔드
│   └── main.py               # FastAPI 앱 진입점
├── docs/                     # GitHub Pages 전용 무설치 정적 브라우저 OCR + PWA
│   ├── index.html / styles.css / app.js
│   ├── img_ops.js            # 순수 JS 문서 보정 및 DBNet 후처리
│   ├── ocr_worker.js         # ONNX Runtime Web WASM 다국어 OCR 워커
│   ├── structured.js         # 브라우저 표/영수증/명함 추출
│   ├── pdf_export.js         # pdf-lib + NanumGothic 검색 가능 PDF 생성
│   ├── manifest.webmanifest / sw.js # 오프라인 PWA 지원
│   ├── vendor/               # ort@1.19.2, pdfjs-dist@3.11.174, pdf-lib@1.17.1, 폰트
│   └── models/               # 한·영·일·중 ONNX 모델 및 사전
├── models/                   # 데스크톱 백엔드용 한·영·일·중 ONNX 모델
├── scripts/build_exe.py      # Windows 실행파일(.exe) 빌드 스크립트
├── tests/                    # 전처리, OCR 정확도 및 API/신규 기능 통합 테스트
├── VERSION                   # 현재 버전 정보 (2.0.0)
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
