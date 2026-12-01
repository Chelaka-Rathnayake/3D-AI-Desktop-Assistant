"""Local launcher for Aira's FastAPI AI backend (works both in dev Python and PyInstaller standalone .exe)."""

import uvicorn

from app.config import load_backend_config
from app.main import app


def main() -> None:
    cfg = load_backend_config()
    uvicorn.run(
        app,
        host=cfg.host,
        port=cfg.port,
        reload=False,
        log_level="info",
    )


if __name__ == "__main__":
    main()
