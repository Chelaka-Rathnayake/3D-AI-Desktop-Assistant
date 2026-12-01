from __future__ import annotations

import json
from collections.abc import AsyncIterator

import httpx

from ..config import get_external_api_key
from ..schemas import ProviderHealth
from .base import LLMMessage, LLMProvider, LLMProviderError


class OpenAICompatibleProvider(LLMProvider):
    """
    Provider-independent adapter for any OpenAI-compatible HTTP endpoint
    (e.g., local LM Studio, llama.cpp server, or optional future hosted providers).
    Reads API key strictly from environment variable AIRA_EXTERNAL_API_KEY.
    """

    def __init__(
        self,
        base_url: str,
        model: str,
        timeout_sec: float = 90.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model.strip()
        self.timeout_sec = timeout_sec

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        api_key = get_external_api_key()
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        return headers

    async def check_health(self) -> ProviderHealth:
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                resp = await client.get(f"{self.base_url}/models", headers=self._headers())
                resp.raise_for_status()
                data = resp.json()
        except httpx.ConnectError:
            return ProviderHealth(
                ok=False,
                provider="openai_compatible",
                model=self.model,
                detail=f"External endpoint at {self.base_url} is not reachable.",
                available_models=[],
            )
        except Exception as exc:
            return ProviderHealth(
                ok=False,
                provider="openai_compatible",
                model=self.model,
                detail=f"Provider check failed: {exc}",
                available_models=[],
            )

        models = [
            m.get("id", "")
            for m in data.get("data", [])
            if isinstance(m, dict) and m.get("id")
        ]
        return ProviderHealth(
            ok=True,
            provider="openai_compatible",
            model=self.model,
            detail=f"Connected to OpenAI-compatible endpoint ({self.model}).",
            available_models=models[:30],
        )

    async def generate(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> str:
        payload = {
            "model": self.model,
            "messages": messages,
            "temperature": temperature,
            "stream": False,
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                resp = await client.post(
                    f"{self.base_url}/chat/completions",
                    headers=self._headers(),
                    json=payload,
                )
                resp.raise_for_status()
                data = resp.json()
                choices = data.get("choices", [])
                if not choices:
                    return ""
                return str(choices[0].get("message", {}).get("content", "")).strip()
        except Exception as exc:
            raise LLMProviderError(f"OpenAI-compatible request failed: {exc}") from exc

    async def stream(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        payload = {
            "model": self.model,
            "messages": messages,
            "temperature": temperature,
            "stream": True,
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                async with client.stream(
                    "POST",
                    f"{self.base_url}/chat/completions",
                    headers=self._headers(),
                    json=payload,
                ) as resp:
                    resp.raise_for_status()
                    async for line in resp.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        raw = line[5:].strip()
                        if raw == "[DONE]":
                            break
                        try:
                            chunk = json.loads(raw)
                        except json.JSONDecodeError:
                            continue
                        choices = chunk.get("choices", [])
                        if not choices:
                            continue
                        delta = choices[0].get("delta", {}).get("content", "")
                        if delta:
                            yield str(delta)
        except Exception as exc:
            raise LLMProviderError(f"OpenAI-compatible stream failed: {exc}") from exc
