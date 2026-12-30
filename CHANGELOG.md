# 변경 이력 (Changelog)

## v1.2.0 (2026-12-30)
### 추가됨
- **OCR 인식 결과 무료 다국어 번역 기능** 추가 (`자동 감지` 및 한국어·영어·일본어·중국어(간체/번체)·베트남어·스페인어·프랑스어·독일어 9개 언어 지원)
- 번역 대상 언어 선택, 원본/대상 언어 맞바꾸기(`⇄`), OCR 완료 시 **`자동 번역`** 옵션, 번역 결과 편집·복사·TXT 저장 제공
- 백엔드 번역 서비스 모듈([app/core/translator.py](app/core/translator.py)) 및 `POST /api/translate` API 추가 (Google 무료 엔드포인트 우선 + MyMemory 자동 폴백)

## v1.1.0 (2026-12-30)
### 추가됨
- GitHub Pages(`https://kiuza1004.github.io/ocr_app/`) 단독 실행용 정적 브라우저 OCR 웹앱(`docs/`) 추가
- 브라우저 내 경량 순수 JS 전처리 모듈(`img_ops.js`) 및 `onnxruntime-web@1.19.2` WASM 기반 Web Worker(`ocr_worker.js`) 구현
- 카메라 뷰포트 내 셔터 버튼(`촬영 (Space)`) 고정 및 `Space` 단축키 지원
- 앱 내 버전 정보 및 사용설명서 모달, [USER_GUIDE.md](USER_GUIDE.md), [CHANGELOG.md](CHANGELOG.md), [VERSION](VERSION) 추가

### 개선됨
- 브라우저 OCR 처리 속도 약 4배 향상 (검출 입력 상한 `960px` 최적화, 유사 종횡비 버킷 인식 배치 적용)
- 연속 촬영/재인식 시 멈춤 현상 해결 (`ort.Tensor.dispose()` 명시적 메모리 해제, 카메라 재연결 폴백, 상태 토큰 및 워커 자동 복구)
- 문서 영역 편집 캔버스 높이를 화면에 맞춰 `"OCR 텍스트 인식 실행"` 버튼이 스크롤 없이 바로 보이도록 개선

---

## v1.0.0 (2026-12-29)
### 최초 출시
- Python FastAPI + OpenCV 문서 스캔 전처리 + RapidOCR(`PP-OCRv5 Mobile Det` + `Korean v5 Rec`) 로컬 OCR 웹앱 구현
- 고해상도 웹캠(`1920×1080` 지향) 실시간 초점 선명도 게이지 및 연속 최적 프레임 자동 선택 촬영 구현
- 4개 모서리 드래그 원근 보정, `90°` 회전, 기울기 자동 보정(Deskew), 4가지 보정 모드(`문서 스캔`, `고대비 흑백`, `선명한 컬러`, `원본`) 제공
- PyInstaller Windows 단일 실행파일(`OCR_App.exe`) 빌드 및 GitHub Release 배포
