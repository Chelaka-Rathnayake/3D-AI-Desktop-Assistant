from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from typing import Literal, TypedDict

from ..schemas import ProviderHealth

ProviderErrorCode = Literal[
    "invalid_api_key",
    "insufficient_credits",
    "rate_limit",
    "unsupported_model",
    "network_unavailable",
    "service_unavailable",
    "unknown",
]


class LLMMessage(TypedDict):
    role: str
    content: str


class LLMProviderError(RuntimeError):
    """Structured error raised when an LLM backend or external API fails."""

    def __init__(
        self,
        message: str,
        error_code: ProviderErrorCode = "unknown",
        status_code: int = 503,
    ) -> None:
        super().__init__(message)
        self.error_code: ProviderErrorCode = error_code
        self.status_code: int = status_code


class LLMProvider(ABC):
    """Provider-independent interface so local and external providers plug in cleanly."""

    @abstractmethod
    async def check_health(self) -> ProviderHealth:
        """Lightweight connectivity / credential & model-list check."""

    async def test_connection(self) -> ProviderHealth:
        """
        Thorough provider + model compatibility verification called by the UI Test Connection button.
        External cloud adapters override this to verify the selected model can actually generate on the account.
        """
        return await self.check_health()

    async def list_models(self) -> list[str]:
        """Returns available model IDs for this provider (falls back to health check list)."""
        health = await self.check_health()
        return health.available_models

    @abstractmethod
    async def generate(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> str:
        """Generates a single complete assistant reply."""

    @abstractmethod
    def stream(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        """Streams assistant text chunks incrementally."""
