from __future__ import annotations

import json
from collections.abc import AsyncIterator

import httpx

from ..config import get_external_api_key
from ..schemas import ProviderHealth
from .base import LLMMessage, LLMProvider, LLMProviderError


def _classify_custom_http_error(status_code: int, body_text: str, model: str) -> LLMProviderError:
    lower = body_text.lower()
    if status_code in (401, 403):
        return LLMProviderError(
            f"Custom provider rejected your API key (HTTP {status_code}). Check or replace your stored key.",
            error_code="invalid_api_key",
            status_code=401,
        )
    if status_code == 402 or "insufficient" in lower or "billing" in lower:
        return LLMProviderError(
            "Custom provider reported insufficient credits or billing issue. You can switch back to free Local AI.",
            error_code="insufficient_credits",
            status_code=402,
        )
    if status_code == 429:
        return LLMProviderError(
            "Custom provider rate limit reached (429). Wait briefly or switch back to Local AI.",
            error_code="rate_limit",
            status_code=429,
        )
    if status_code == 404:
        return LLMProviderError(
            f"Model '{model}' or endpoint was not found (404) on the custom provider.",
            error_code="unsupported_model",
            status_code=404,
        )
    if status_code >= 500:
        return LLMProviderError(
            f"Custom provider service unavailable (HTTP {status_code}).",
            error_code="service_unavailable",
            status_code=503,
        )
    return LLMProviderError(
        f"Custom OpenAI-compatible provider returned HTTP {status_code}.",
        error_code="unknown",
        status_code=502,
    )


class OpenAICompatibleProvider(LLMProvider):
    """
    Provider-independent adapter for any custom OpenAI-compatible HTTP endpoint
    (e.g., local LM Studio, llama.cpp server, OpenRouter, Groq, vLLM).
    Uses per-request BYOK header (from Electron safeStorage) with env var fallback.
    """

    def __init__(
        self,
        base_url: str,
        model: str,
        api_key: str = "",
        timeout_sec: float = 90.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model.strip()
        self._api_key = (api_key or get_external_api_key()).strip()
        self.timeout_sec = timeout_sec

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"
        return headers

    async def check_health(self) -> ProviderHealth:
        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                resp = await client.get(f"{self.base_url}/models", headers=self._headers())
                if resp.status_code != 200:
                    err = _classify_custom_http_error(resp.status_code, resp.text, self.model)
                    return ProviderHealth(
                        ok=False,
                        provider="openai_compatible",
                        model=self.model,
                        detail=str(err),
                        available_models=[],
                        error_code=err.error_code,
                    )
                data = resp.json()
        except httpx.ConnectError:
            return ProviderHealth(
                ok=False,
                provider="openai_compatible",
                model=self.model,
                detail=f"Custom endpoint at {self.base_url} is not reachable.",
                available_models=[],
                error_code="network_unavailable",
            )
        except Exception as exc:
            return ProviderHealth(
                ok=False,
                provider="openai_compatible",
                model=self.model,
                detail=f"Custom provider check failed: {type(exc).__name__}",
                available_models=[],
                error_code="service_unavailable",
            )

        models = [
            str(m.get("id", ""))
            for m in data.get("data", [])
            if isinstance(m, dict) and m.get("id")
        ]
        return ProviderHealth(
            ok=True,
            provider="openai_compatible",
            model=self.model,
            detail=f"Connected to custom endpoint ({self.model}).",
            available_models=models[:40],
        )

    async def test_connection(self) -> ProviderHealth:
        base_health = await self.check_health()
        if not base_health.ok:
            return base_health

        probe_payload = {
            "model": self.model,
            "messages": [{"role": "user", "content": "Hi"}],
            "max_tokens": 1,
        }
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.post(
                    f"{self.base_url}/chat/completions",
                    headers=self._headers(),
                    json=probe_payload,
                )
                if resp.status_code != 200:
                    err = _classify_custom_http_error(resp.status_code, resp.text, self.model)
                    return ProviderHealth(
                        ok=False,
                        provider="openai_compatible",
                        model=self.model,
                        detail=f"Model '{self.model}' failed compatibility test on custom endpoint: {err}",
                        available_models=base_health.available_models,
                        error_code=err.error_code,
                    )
        except Exception as exc:
            return ProviderHealth(
                ok=False,
                provider="openai_compatible",
                model=self.model,
                detail=f"Custom endpoint model compatibility test failed: {type(exc).__name__}",
                available_models=base_health.available_models,
                error_code="service_unavailable",
            )

        return ProviderHealth(
            ok=True,
            provider="openai_compatible",
            model=self.model,
            detail=f"Verified! Model '{self.model}' is compatible and ready on your custom endpoint.",
            available_models=base_health.available_models,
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
                if resp.status_code != 200:
                    raise _classify_custom_http_error(resp.status_code, resp.text, self.model)
                data = resp.json()
                choices = data.get("choices", [])
                if not choices:
                    return ""
                return str(choices[0].get("message", {}).get("content", "")).strip()
        except LLMProviderError:
            raise
        except httpx.ConnectError as exc:
            raise LLMProviderError(
                f"Cannot reach custom endpoint at {self.base_url}. You can switch back to Local AI.",
                error_code="network_unavailable",
                status_code=503,
            ) from exc
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                "Custom provider request timed out.",
                error_code="service_unavailable",
                status_code=504,
            ) from exc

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
                    if resp.status_code != 200:
                        body = (await resp.aread()).decode("utf-8", errors="ignore")
                        raise _classify_custom_http_error(resp.status_code, body, self.model)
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
        except LLMProviderError:
            raise
        except httpx.ConnectError as exc:
            raise LLMProviderError(
                f"Cannot reach custom endpoint at {self.base_url}. You can switch back to Local AI.",
                error_code="network_unavailable",
                status_code=503,
            ) from exc
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                "Custom provider streaming timed out.",
                error_code="service_unavailable",
                status_code=504,
            ) from exc
