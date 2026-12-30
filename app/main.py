"""FastAPI application entry point serving OCR APIs and static web frontend."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app import __version__
from app.api.routes import router as ocr_router
from app.core.ocr_engine import get_ocr_engine
from app.core.paths import get_static_dir


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Pre-warm ONNX OCR engine on server startup so first capture responds quickly."""
    get_ocr_engine()
    yield


def create_app() -> FastAPI:
    """Create and configure the FastAPI OCR web application."""
    application = FastAPI(
        title="스마트 문서 OCR 웹앱",
        description="카메라 촬영 및 문서 이미지 보정 기반 고정밀 한국어/영문 OCR 웹 애플리케이션",
        version=__version__,
        lifespan=lifespan,
    )
    application.include_router(ocr_router)

    static_dir = get_static_dir()
    application.mount("/static", StaticFiles(directory=str(static_dir)), name="static")

    @application.get("/", include_in_schema=False)
    def serve_index() -> FileResponse:
        return FileResponse(str(static_dir / "index.html"))

    return application


app = create_app()
