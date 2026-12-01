from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = BACKEND_ROOT / "data"


@dataclass(frozen=True)
class BackendConfig:
    host: str = "127.0.0.1"
    port: int = 8765
    db_path: Path = DEFAULT_DATA_DIR / "aira_memory.db"
    default_embedded_llama_url: str = "http://127.0.0.1:8766/v1"
    default_ollama_url: str = "http://127.0.0.1:11434"
    default_ollama_model: str = "qwen2.5:1.5b"
    default_external_base_url: str = "http://127.0.0.1:1234/v1"
    default_external_model: str = "local-model"
    request_timeout_sec: float = 90.0


def load_backend_config() -> BackendConfig:
    host = os.environ.get("AIRA_BACKEND_HOST", "127.0.0.1").strip() or "127.0.0.1"
    port_raw = os.environ.get("AIRA_BACKEND_PORT", "8765").strip()
    try:
        port = int(port_raw)
    except ValueError:
        port = 8765

    db_env = os.environ.get("AIRA_DB_PATH", "").strip()
    db_path = Path(db_env) if db_env else DEFAULT_DATA_DIR / "aira_memory.db"

    embedded_llama_url = (
        os.environ.get("AIRA_EMBEDDED_LLAMA_URL", "http://127.0.0.1:8766/v1").strip()
        or "http://127.0.0.1:8766/v1"
    )
    ollama_url = (
        os.environ.get("AIRA_OLLAMA_URL", "http://127.0.0.1:11434").strip()
        or "http://127.0.0.1:11434"
    )
    ollama_model = (
        os.environ.get("AIRA_OLLAMA_MODEL", "qwen2.5:1.5b").strip()
        or "qwen2.5:1.5b"
    )

    return BackendConfig(
        host=host,
        port=port,
        db_path=db_path,
        default_embedded_llama_url=embedded_llama_url,
        default_ollama_url=ollama_url,
        default_ollama_model=ollama_model,
    )


def get_external_api_key() -> str:
    """
    Reads an optional external LLM API key strictly from environment variables.
    Never hardcoded, never persisted in SQLite, and never exposed to Electron renderer.
    """
    return os.environ.get("AIRA_EXTERNAL_API_KEY", "").strip()
