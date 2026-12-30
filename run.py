"""Desktop/CLI launcher for the Smart Document OCR Web App."""

from __future__ import annotations

import argparse
import multiprocessing
import socket
import sys
import threading
import time
import urllib.request
import webbrowser

import uvicorn

from app import __version__
from app.main import app


def find_available_port(host: str, preferred_port: int = 8000, max_tries: int = 25) -> int:
    """Find an available TCP port starting from `preferred_port`."""
    for offset in range(max_tries):
        candidate = preferred_port + offset
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind((host, candidate))
                return candidate
            except OSError:
                continue
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind((host, 0))
        return int(sock.getsockname()[1])


def open_browser_when_ready(url: str, timeout_sec: float = 20.0) -> None:
    """Poll local health endpoint until ready, then open the user's default browser."""
    deadline = time.monotonic() + timeout_sec
    health_url = f"{url}/api/health"
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(health_url, timeout=1.0) as resp:
                if resp.status == 200:
                    webbrowser.open(url)
                    return
        except Exception:
            time.sleep(0.25)


def main() -> None:
    parser = argparse.ArgumentParser(description="스마트 문서 OCR 웹앱 실행기")
    parser.add_argument("--host", default="127.0.0.1", help="바인딩 호스트 (기본: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="시작 포트 (기본: 8000)")
    parser.add_argument("--no-browser", action="store_true", help="실행 시 브라우저 자동 열기 비활성화")
    args = parser.parse_args()

    port = find_available_port(args.host, preferred_port=args.port)
    url = f"http://{args.host}:{port}"

    print("=" * 56)
    print(f"  스마트 문서 OCR 웹앱 v{__version__}을 시작합니다.")
    print(f"  접속 주소: {url}")
    print("  종료하려면 이 창에서 Ctrl+C 를 누르거나 창을 닫으세요.")
    print("=" * 56)

    if not args.no_browser:
        threading.Thread(target=open_browser_when_ready, args=(url,), daemon=True).start()

    uvicorn.run(app, host=args.host, port=port, log_level="info")


if __name__ == "__main__":
    multiprocessing.freeze_support()
    main()
