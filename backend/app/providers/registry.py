from __future__ import annotations

import os

from ..schemas import ProviderKind, ProviderSettings
from .anthropic_provider import AnthropicProvider
from .base import LLMProvider
from .gemini_provider import GeminiProvider
from .local_embedded_provider import LocalEmbeddedLlamaProvider
from .ollama_provider import OllamaProvider
from .openai_compatible_provider import OpenAICompatibleProvider
from .openai_provider import OpenAIProvider


def _resolve_api_key(provider: ProviderKind, request_api_key: str | None) -> str:
    """
    Uses per-request BYOK credential passed from Electron safeStorage over loopback,
    falling back strictly to standard OS environment variables when run standalone.
    Never reads credentials from SQLite.
    """
    if request_api_key and request_api_key.strip():
        return request_api_key.strip()

    env_map: dict[ProviderKind, str] = {
        "openai": "OPENAI_API_KEY",
        "gemini": "GEMINI_API_KEY",
        "anthropic": "ANTHROPIC_API_KEY",
        "openai_compatible": "AIRA_EXTERNAL_API_KEY",
        "local_embedded": "",
        "ollama": "",
    }
    env_var = env_map.get(provider, "")
    return os.environ.get(env_var, "").strip() if env_var else ""


def create_provider(
    settings: ProviderSettings,
    timeout_sec: float = 90.0,
    api_key: str | None = None,
    provider_override: ProviderKind | None = None,
    model_override: str | None = None,
    base_url_override: str | None = None,
) -> LLMProvider:
    active: ProviderKind = provider_override or settings.provider
    resolved_key = _resolve_api_key(active, api_key)

    if active == "local_embedded":
        return LocalEmbeddedLlamaProvider(
            base_url=base_url_override or settings.embedded_llama_url,
            timeout_sec=timeout_sec,
        )

    if active == "openai":
        return OpenAIProvider(
            model=model_override or settings.openai_model,
            api_key=resolved_key,
            timeout_sec=timeout_sec,
        )

    if active == "gemini":
        return GeminiProvider(
            model=model_override or settings.gemini_model,
            api_key=resolved_key,
            timeout_sec=timeout_sec,
        )

    if active == "anthropic":
        return AnthropicProvider(
            model=model_override or settings.anthropic_model,
            api_key=resolved_key,
            timeout_sec=timeout_sec,
        )

    if active == "openai_compatible":
        return OpenAICompatibleProvider(
            base_url=base_url_override or settings.external_base_url,
            model=model_override or settings.external_model,
            api_key=resolved_key,
            timeout_sec=timeout_sec,
        )

    return OllamaProvider(
        base_url=base_url_override or settings.ollama_base_url,
        model=model_override or settings.ollama_model,
        timeout_sec=timeout_sec,
    )
