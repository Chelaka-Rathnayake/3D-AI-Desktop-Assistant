from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from typing import TypedDict

from ..schemas import ProviderHealth


class LLMMessage(TypedDict):
    role: str
    content: str


class LLMProviderError(RuntimeError):
    """Raised when an LLM backend is unreachable, misconfigured, or missing a model."""


class LLMProvider(ABC):
    """Provider-independent interface so local Ollama or future hosted APIs plug in seamlessly."""

    @abstractmethod
    async def check_health(self) -> ProviderHealth:
        """Checks whether the provider is reachable and lists available models if supported."""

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
