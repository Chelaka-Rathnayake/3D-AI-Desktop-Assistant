from __future__ import annotations

import json
from collections.abc import AsyncIterator

import httpx

from ..schemas import ProviderHealth
from .base import LLMMessage, LLMProvider, LLMProviderError

OFFICIAL_ANTHROPIC_MODELS: list[str] = [
    "claude-haiku-4-5",
    "claude-sonnet-4-6",
    "claude-sonnet-5-5",
]

ANTHROPIC_VERSION = "2023-06-01"


def _classify_anthropic_http_error(status_code: int, body_text: str, model: str) -> LLMProviderError:
    lower = body_text.lower()
    if status_code in (401, 403) or "authentication_error" in lower:
        return LLMProviderError(
            "Anthropic rejected your API key (401). Check or replace your stored key in Provider Hub.",
            error_code="invalid_api_key",
            status_code=401,
        )
    if status_code == 402 or "credit balance" in lower or "billing" in lower:
        return LLMProviderError(
            "Anthropic API credit balance is insufficient. Add credits in your Anthropic Console or switch back to free Local AI.",
            error_code="insufficient_credits",
            status_code=402,
        )
    if status_code == 429 or "rate_limit" in lower:
        return LLMProviderError(
            "Anthropic rate limit reached (429). Wait briefly or switch back to Local AI.",
            error_code="rate_limit",
            status_code=429,
        )
    if status_code == 404 or "not_found_error" in lower:
        return LLMProviderError(
            f"Anthropic model '{model}' was not found on your account. Use Fetch Models to pick a supported model.",
            error_code="unsupported_model",
            status_code=404,
        )
    if status_code in (500, 502, 503, 529):
        return LLMProviderError(
            f"Anthropic Claude API is temporarily unavailable or overloaded (HTTP {status_code}).",
            error_code="service_unavailable",
            status_code=503,
        )
    return LLMProviderError(
        f"Anthropic API returned HTTP {status_code}.",
        error_code="unknown",
        status_code=502,
    )


def _to_anthropic_payload(
    messages: list[LLMMessage],
    model: str,
    temperature: float,
    stream: bool,
) -> dict[str, object]:
    system_parts: list[str] = []
    chat_messages: list[dict[str, str]] = []

    for msg in messages:
        if msg["role"] == "system":
            system_parts.append(msg["content"])
        else:
            role = "assistant" if msg["role"] == "assistant" else "user"
            # Merge adjacent same-role turns cleanly for strict Messages API alternation
            if chat_messages and chat_messages[-1]["role"] == role:
                chat_messages[-1]["content"] += "\n" + msg["content"]
            else:
                chat_messages.append({"role": role, "content": msg["content"]})

    if not chat_messages or chat_messages[0]["role"] != "user":
        chat_messages.insert(0, {"role": "user", "content": "Hello"})

    payload: dict[str, object] = {
        "model": model,
        "max_tokens": 1024,
        "temperature": min(1.0, max(0.0, temperature)),
        "messages": chat_messages,
        "stream": stream,
    }
    if system_parts:
        payload["system"] = "\n\n".join(system_parts)
    return payload


class AnthropicProvider(LLMProvider):
    """Official Anthropic Claude Messages API adapter (https://api.anthropic.com/v1)."""

    def __init__(
        self,
        model: str,
        api_key: str,
        base_url: str = "https://api.anthropic.com/v1",
        timeout_sec: float = 90.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model.strip() or OFFICIAL_ANTHROPIC_MODELS[0]
        self._api_key = api_key.strip()
        self.timeout_sec = timeout_sec

    def _headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "x-api-key": self._api_key,
            "anthropic-version": ANTHROPIC_VERSION,
        }

    def _require_key(self) -> None:
        if not self._api_key:
            raise LLMProviderError(
                "No Anthropic API key configured. Add your key in Provider Hub or switch to Local AI.",
                error_code="invalid_api_key",
                status_code=401,
            )

    async def check_health(self) -> ProviderHealth:
        if not self._api_key:
            return ProviderHealth(
                ok=False,
                provider="anthropic",
                model=self.model,
                detail="No Anthropic API key stored. Click Configure to add your key.",
                available_models=list(OFFICIAL_ANTHROPIC_MODELS),
                error_code="invalid_api_key",
            )

        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(f"{self.base_url}/models", headers=self._headers())
                if resp.status_code != 200:
                    err = _classify_anthropic_http_error(resp.status_code, resp.text, self.model)
                    return ProviderHealth(
                        ok=False,
                        provider="anthropic",
                        model=self.model,
                        detail=str(err),
                        available_models=list(OFFICIAL_ANTHROPIC_MODELS),
                        error_code=err.error_code,
                    )
                data = resp.json()
        except httpx.ConnectError:
            return ProviderHealth(
                ok=False,
                provider="anthropic",
                model=self.model,
                detail="Cannot reach api.anthropic.com. Check your internet connection or use Local AI offline.",
                available_models=list(OFFICIAL_ANTHROPIC_MODELS),
                error_code="network_unavailable",
            )
        except Exception as exc:
            return ProviderHealth(
                ok=False,
                provider="anthropic",
                model=self.model,
                detail=f"Anthropic connection check failed: {type(exc).__name__}",
                available_models=list(OFFICIAL_ANTHROPIC_MODELS),
                error_code="service_unavailable",
            )

        discovered = [
            str(m.get("id", ""))
            for m in data.get("data", [])
            if isinstance(m, dict) and m.get("id")
        ]
        models = discovered if discovered else list(OFFICIAL_ANTHROPIC_MODELS)
        if discovered and self.model not in discovered:
            suggested = models[0]
            return ProviderHealth(
                ok=False,
                provider="anthropic",
                model=self.model,
                detail=(
                    f"Model '{self.model}' is not available on your Anthropic account. "
                    f"Click Configure → Fetch Models and select a compatible model (for example '{suggested}')."
                ),
                available_models=models[:30],
                error_code="unsupported_model",
            )

        return ProviderHealth(
            ok=True,
            provider="anthropic",
            model=self.model,
            detail=f"Connected to Anthropic Claude API ({self.model}).",
            available_models=models[:30],
        )

    async def test_connection(self) -> ProviderHealth:
        base_health = await self.check_health()
        if not base_health.ok:
            return base_health

        probe_payload = {
            "model": self.model,
            "max_tokens": 1,
            "messages": [{"role": "user", "content": "Hi"}],
        }
        suggested = next(
            (m for m in base_health.available_models if m != self.model),
            base_health.available_models[0] if base_health.available_models else None,
        )
        suggestion_hint = f" Try selecting '{suggested}' in Configure → Fetch Models." if suggested else ""

        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.post(
                    f"{self.base_url}/messages",
                    headers=self._headers(),
                    json=probe_payload,
                )
                if resp.status_code != 200:
                    err = _classify_anthropic_http_error(resp.status_code, resp.text, self.model)
                    return ProviderHealth(
                        ok=False,
                        provider="anthropic",
                        model=self.model,
                        detail=f"Model '{self.model}' is not compatible with your Anthropic account: {err}{suggestion_hint}",
                        available_models=base_health.available_models,
                        error_code=err.error_code,
                    )
        except httpx.ConnectError:
            return ProviderHealth(
                ok=False,
                provider="anthropic",
                model=self.model,
                detail="Network unavailable while testing Anthropic model compatibility.",
                available_models=base_health.available_models,
                error_code="network_unavailable",
            )
        except Exception as exc:
            return ProviderHealth(
                ok=False,
                provider="anthropic",
                model=self.model,
                detail=f"Anthropic model compatibility test failed: {type(exc).__name__}",
                available_models=base_health.available_models,
                error_code="service_unavailable",
            )

        return ProviderHealth(
            ok=True,
            provider="anthropic",
            model=self.model,
            detail=f"Verified! Model '{self.model}' is compatible and ready on your Anthropic account.",
            available_models=base_health.available_models,
        )

    async def generate(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> str:
        self._require_key()
        payload = _to_anthropic_payload(messages, self.model, temperature, stream=False)
        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                resp = await client.post(
                    f"{self.base_url}/messages",
                    headers=self._headers(),
                    json=payload,
                )
                if resp.status_code != 200:
                    raise _classify_anthropic_http_error(resp.status_code, resp.text, self.model)
                data = resp.json()
                blocks = data.get("content", [])
                texts = [
                    str(b.get("text", ""))
                    for b in blocks
                    if isinstance(b, dict) and b.get("type") == "text"
                ]
                return "".join(texts).strip()
        except LLMProviderError:
            raise
        except httpx.ConnectError as exc:
            raise LLMProviderError(
                "Network unavailable: cannot reach Anthropic API. You can switch back to offline Local AI.",
                error_code="network_unavailable",
                status_code=503,
            ) from exc
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                "Anthropic API request timed out.",
                error_code="service_unavailable",
                status_code=504,
            ) from exc

    async def stream(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        self._require_key()
        payload = _to_anthropic_payload(messages, self.model, temperature, stream=True)
        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                async with client.stream(
                    "POST",
                    f"{self.base_url}/messages",
                    headers=self._headers(),
                    json=payload,
                ) as resp:
                    if resp.status_code != 200:
                        body = (await resp.aread()).decode("utf-8", errors="ignore")
                        raise _classify_anthropic_http_error(resp.status_code, body, self.model)
                    async for line in resp.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        raw = line[5:].strip()
                        if not raw:
                            continue
                        try:
                            chunk = json.loads(raw)
                        except json.JSONDecodeError:
                            continue
                        if chunk.get("type") == "content_block_delta":
                            delta = chunk.get("delta", {})
                            if isinstance(delta, dict) and delta.get("type") == "text_delta":
                                text = delta.get("text", "")
                                if text:
                                    yield str(text)
                        elif chunk.get("type") == "error":
                            err_msg = chunk.get("error", {}).get("message", "Anthropic stream error")
                            raise LLMProviderError(str(err_msg), error_code="service_unavailable", status_code=503)
        except LLMProviderError:
            raise
        except httpx.ConnectError as exc:
            raise LLMProviderError(
                "Network unavailable: cannot reach Anthropic API. You can switch back to offline Local AI.",
                error_code="network_unavailable",
                status_code=503,
            ) from exc
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                "Anthropic streaming timed out.",
                error_code="service_unavailable",
                status_code=504,
            ) from exc
