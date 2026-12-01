from __future__ import annotations

import json
from collections.abc import AsyncIterator

import httpx

from ..schemas import ProviderHealth
from .base import LLMMessage, LLMProvider, LLMProviderError

OFFICIAL_OPENAI_MODELS: list[str] = [
    "gpt-4o-mini",
    "gpt-4.1-mini",
    "gpt-4o",
    "gpt-4.1",
]


def _classify_openai_http_error(status_code: int, body_text: str, model: str) -> LLMProviderError:
    lower = body_text.lower()
    if status_code == 401:
        return LLMProviderError(
            "OpenAI rejected your API key (401 Unauthorized). Check or replace your stored key in Provider Hub.",
            error_code="invalid_api_key",
            status_code=401,
        )
    if status_code == 402 or "insufficient_quota" in lower or "billing" in lower:
        return LLMProviderError(
            "OpenAI account has insufficient API credits or billing is not active. You can switch back to free Local AI anytime.",
            error_code="insufficient_credits",
            status_code=402,
        )
    if status_code == 429:
        return LLMProviderError(
            "OpenAI rate limit reached (429). Wait a moment or switch back to Local AI.",
            error_code="rate_limit",
            status_code=429,
        )
    if status_code == 404 or "model_not_found" in lower:
        return LLMProviderError(
            f"OpenAI model '{model}' is unavailable or not enabled on your API account.",
            error_code="unsupported_model",
            status_code=404,
        )
    if status_code >= 500:
        return LLMProviderError(
            f"OpenAI API service is temporarily unavailable (HTTP {status_code}).",
            error_code="service_unavailable",
            status_code=503,
        )
    return LLMProviderError(
        f"OpenAI API returned HTTP {status_code}.",
        error_code="unknown",
        status_code=502,
    )


class OpenAIProvider(LLMProvider):
    """Official OpenAI REST API adapter (https://api.openai.com/v1) using BYOK Bearer auth."""

    def __init__(
        self,
        model: str,
        api_key: str,
        base_url: str = "https://api.openai.com/v1",
        timeout_sec: float = 90.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model.strip() or OFFICIAL_OPENAI_MODELS[0]
        self._api_key = api_key.strip()
        self.timeout_sec = timeout_sec

    def _headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {self._api_key}",
        }

    def _require_key(self) -> None:
        if not self._api_key:
            raise LLMProviderError(
                "No OpenAI API key configured. Add your key in Provider Hub or switch to Local AI.",
                error_code="invalid_api_key",
                status_code=401,
            )

    async def check_health(self) -> ProviderHealth:
        if not self._api_key:
            return ProviderHealth(
                ok=False,
                provider="openai",
                model=self.model,
                detail="No OpenAI API key stored. Click Configure to add your OpenAI API key.",
                available_models=list(OFFICIAL_OPENAI_MODELS),
                error_code="invalid_api_key",
            )

        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(f"{self.base_url}/models", headers=self._headers())
                if resp.status_code != 200:
                    err = _classify_openai_http_error(resp.status_code, resp.text, self.model)
                    return ProviderHealth(
                        ok=False,
                        provider="openai",
                        model=self.model,
                        detail=str(err),
                        available_models=list(OFFICIAL_OPENAI_MODELS),
                        error_code=err.error_code,
                    )
                data = resp.json()
        except httpx.ConnectError:
            return ProviderHealth(
                ok=False,
                provider="openai",
                model=self.model,
                detail="Cannot reach api.openai.com. Check your internet connection or use Local AI offline.",
                available_models=list(OFFICIAL_OPENAI_MODELS),
                error_code="network_unavailable",
            )
        except Exception as exc:
            return ProviderHealth(
                ok=False,
                provider="openai",
                model=self.model,
                detail=f"OpenAI connection check failed: {type(exc).__name__}",
                available_models=list(OFFICIAL_OPENAI_MODELS),
                error_code="service_unavailable",
            )

        discovered = sorted(
            {
                str(m.get("id", ""))
                for m in data.get("data", [])
                if isinstance(m, dict)
                and isinstance(m.get("id"), str)
                and (
                    m["id"].startswith("gpt-")
                    or m["id"].startswith("o1")
                    or m["id"].startswith("o3")
                    or m["id"].startswith("o4")
                )
            }
        )
        models = discovered if discovered else list(OFFICIAL_OPENAI_MODELS)
        if discovered and self.model not in discovered:
            suggested = models[0]
            return ProviderHealth(
                ok=False,
                provider="openai",
                model=self.model,
                detail=(
                    f"Model '{self.model}' is not available on your OpenAI account. "
                    f"Click Configure → Fetch Models and choose a compatible model (for example '{suggested}')."
                ),
                available_models=models[:40],
                error_code="unsupported_model",
            )

        return ProviderHealth(
            ok=True,
            provider="openai",
            model=self.model,
            detail=f"Connected to OpenAI API ({self.model}).",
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
        suggested = next(
            (m for m in base_health.available_models if m != self.model),
            base_health.available_models[0] if base_health.available_models else None,
        )
        suggestion_hint = f" Try selecting '{suggested}' in Configure → Fetch Models." if suggested else ""

        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.post(
                    f"{self.base_url}/chat/completions",
                    headers=self._headers(),
                    json=probe_payload,
                )
                if resp.status_code != 200:
                    err = _classify_openai_http_error(resp.status_code, resp.text, self.model)
                    return ProviderHealth(
                        ok=False,
                        provider="openai",
                        model=self.model,
                        detail=f"Model '{self.model}' is not compatible with your OpenAI account: {err}{suggestion_hint}",
                        available_models=base_health.available_models,
                        error_code=err.error_code,
                    )
        except httpx.ConnectError:
            return ProviderHealth(
                ok=False,
                provider="openai",
                model=self.model,
                detail="Network unavailable while testing OpenAI model compatibility.",
                available_models=base_health.available_models,
                error_code="network_unavailable",
            )
        except Exception as exc:
            return ProviderHealth(
                ok=False,
                provider="openai",
                model=self.model,
                detail=f"OpenAI model compatibility test failed: {type(exc).__name__}",
                available_models=base_health.available_models,
                error_code="service_unavailable",
            )

        return ProviderHealth(
            ok=True,
            provider="openai",
            model=self.model,
            detail=f"Verified! Model '{self.model}' is compatible and ready on your OpenAI account.",
            available_models=base_health.available_models,
        )

    async def generate(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> str:
        self._require_key()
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
                    raise _classify_openai_http_error(resp.status_code, resp.text, self.model)
                data = resp.json()
                choices = data.get("choices", [])
                if not choices:
                    return ""
                return str(choices[0].get("message", {}).get("content", "")).strip()
        except LLMProviderError:
            raise
        except httpx.ConnectError as exc:
            raise LLMProviderError(
                "Network unavailable: cannot reach OpenAI API. You can switch back to offline Local AI.",
                error_code="network_unavailable",
                status_code=503,
            ) from exc
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                "OpenAI API request timed out.",
                error_code="service_unavailable",
                status_code=504,
            ) from exc

    async def stream(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        self._require_key()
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
                        raise _classify_openai_http_error(resp.status_code, body, self.model)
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
                "Network unavailable: cannot reach OpenAI API. You can switch back to offline Local AI.",
                error_code="network_unavailable",
                status_code=503,
            ) from exc
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                "OpenAI streaming timed out.",
                error_code="service_unavailable",
                status_code=504,
            ) from exc
