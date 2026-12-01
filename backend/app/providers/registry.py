from __future__ import annotations

from ..schemas import ProviderSettings
from .base import LLMProvider
from .local_embedded_provider import LocalEmbeddedLlamaProvider
from .ollama_provider import OllamaProvider
from .openai_compatible_provider import OpenAICompatibleProvider


def create_provider(settings: ProviderSettings, timeout_sec: float = 90.0) -> LLMProvider:
    if settings.provider == "local_embedded":
        return LocalEmbeddedLlamaProvider(
            base_url=settings.embedded_llama_url,
            timeout_sec=timeout_sec,
        )

    if settings.provider == "openai_compatible":
        return OpenAICompatibleProvider(
            base_url=settings.external_base_url,
            model=settings.external_model,
            timeout_sec=timeout_sec,
        )

    return OllamaProvider(
        base_url=settings.ollama_base_url,
        model=settings.ollama_model,
        timeout_sec=timeout_sec,
    )
