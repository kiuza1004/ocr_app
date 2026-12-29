# 스마트 문서 OCR 웹앱 (Smart Document OCR Web App)

카메라로 촬영하거나 업로드한 한국어/영문 문서를 OpenCV 전처리로 또렷하게 보정한 뒤, 로컬 ONNX 기반 PP-OCRv5 한국어 엔진으로 정확하게 텍스트를 추출하는 오프라인 지원 OCR 웹 애플리케이션입니다.

## 주요 기능 (기본 OCR 핵심 기능)
- **고해상도 카메라 촬영 & 선명도 최적화**
  - 실시간 초점 선명도 측정 게이지 (흐림/흔들림 사전 감지)
  - 4프레임 연속 촬영 중 가장 선명한 프레임을 자동 선택하는 스마트 촬영
  - 카메라 선택 및 좌우 반전 지원
- **문서 전처리 파이프라인 (인식률 향상)**
  - 자동 사각형 문서 경계 탐지 + 4개 모서리 수동 드래그 원근 보정
  - 90° 회전 및 텍스트 라인 기반 미세 기울기 자동 보정(Deskew)
  - 불균일 조명/그림자 제거, 대비 향상(CLAHE), 해상도 업스케일 및 선명화
  - 보정 모드 선택: `문서 스캔(추천)` / `고대비 흑백` / `선명한 컬러` / `원본`
  - 보정 전/후 이미지 비교 보기
- **로컬 고정밀 한국어/영문 OCR**
  - 100% 무료 로컬 실행 (외부 유료 API 불필요)
  - PP-OCRv5 Mobile 검출 + 한국어 v5 인식 ONNX 모델 내장
  - 시각적 줄 단위 정렬, 인식 영역 바운딩 박스 오버레이, 블록별 신뢰도 확인
  - 전체 복사 및 TXT 저장 지원 (이미지 드래그&드롭, `Ctrl+V` 붙여넣기 지원)

## 폴더 구조
```text
ocr_app/
├── app/
│   ├── api/routes.py         # /api/health, /api/detect-corners, /api/preview, /api/ocr
│   ├── core/
│   │   ├── ocr_engine.py     # RapidOCR PP-OCRv5 한국어 엔진 및 줄 정렬
│   │   ├── paths.py          # 소스 및 PyInstaller 실행파일 경로 호환
│   │   └── preprocess.py     # OpenCV 원근 보정, 기울기 보정, 그림자 제거/선명화
│   ├── static/               # HTML/CSS/JS 오프라인 호환 프론트엔드
│   └── main.py               # FastAPI 앱 진입점
├── models/                   # PP-OCRv5 Mobile 검출 및 한국어 인식 ONNX 모델
├── scripts/build_exe.py      # Windows 실행파일(.exe) 빌드 스크립트
├── tests/                    # 전처리, OCR 정확도 및 API 통합 테스트
├── ocr_app.spec              # PyInstaller 빌드 설정
├── requirements.txt          # 하위 호환성 고정 의존성
└── run.py                    # 로컬 웹서버 실행 및 브라우저 자동 오픈 런처
```

## 실행 방법 (소스 실행)
```powershell
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
python run.py
```

## 테스트 실행
```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

## Windows 실행파일(.exe) 빌드
```powershell
.\.venv\Scripts\python.exe scripts\build_exe.py
```
빌드가 완료되면 `dist\OCR_App.exe`가 생성됩니다. 실행 시 로컬 웹 서버(`http://127.0.0.1:8000`)가 자동으로 열립니다.
