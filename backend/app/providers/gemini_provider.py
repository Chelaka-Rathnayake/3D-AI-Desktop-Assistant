from __future__ import annotations

import json
from collections.abc import AsyncIterator

import httpx

from ..schemas import ProviderHealth
from .base import LLMMessage, LLMProvider, LLMProviderError

OFFICIAL_GEMINI_MODELS: list[str] = [
    "gemini-2.5-flash",
    "gemini-2.5-pro",
]


def _classify_gemini_http_error(status_code: int, body_text: str, model: str) -> LLMProviderError:
    lower = body_text.lower()
    if status_code in (401, 403) or "api_key_invalid" in lower or "api key not valid" in lower:
        return LLMProviderError(
            "Google Gemini rejected your API key. Verify or replace your stored key in Provider Hub.",
            error_code="invalid_api_key",
            status_code=401,
        )
    if status_code == 429 or "resource_exhausted" in lower or "quota" in lower:
        return LLMProviderError(
            "Google Gemini API quota or rate limit reached (429). Check your billing/quota or switch back to Local AI.",
            error_code="rate_limit",
            status_code=429,
        )
    if status_code == 404 or "not found" in lower:
        return LLMProviderError(
            f"Gemini model '{model}' was not found or is deprecated on your account. Use Fetch Models to pick an available model.",
            error_code="unsupported_model",
            status_code=404,
        )
    if status_code >= 500:
        return LLMProviderError(
            f"Google Gemini API is temporarily unavailable (HTTP {status_code}).",
            error_code="service_unavailable",
            status_code=503,
        )
    return LLMProviderError(
        f"Google Gemini API returned HTTP {status_code}.",
        error_code="unknown",
        status_code=502,
    )


def _to_gemini_payload(messages: list[LLMMessage], temperature: float) -> dict[str, object]:
    system_parts: list[str] = []
    contents: list[dict[str, object]] = []

    for msg in messages:
        role = msg["role"]
        content = msg["content"]
        if role == "system":
            system_parts.append(content)
        else:
            gemini_role = "model" if role == "assistant" else "user"
            contents.append({"role": gemini_role, "parts": [{"text": content}]})

    if not contents:
        contents.append({"role": "user", "parts": [{"text": "Hello"}]})

    payload: dict[str, object] = {
        "contents": contents,
        "generationConfig": {
            "temperature": temperature,
            "maxOutputTokens": 1024,
        },
    }
    if system_parts:
        payload["systemInstruction"] = {
            "parts": [{"text": "\n\n".join(system_parts)}],
        }
    return payload


def _extract_gemini_text(data: dict[str, object]) -> str:
    candidates = data.get("candidates")
    if not isinstance(candidates, list) or not candidates:
        return ""
    first = candidates[0]
    if not isinstance(first, dict):
        return ""
    content = first.get("content")
    if not isinstance(content, dict):
        return ""
    parts = content.get("parts")
    if not isinstance(parts, list):
        return ""
    texts = [str(p.get("text", "")) for p in parts if isinstance(p, dict) and p.get("text")]
    return "".join(texts)


class GeminiProvider(LLMProvider):
    """
    Official Google Gemini Developer API adapter (https://generativelanguage.googleapis.com/v1beta).
    Authenticates strictly via the `x-goog-api-key` HTTP header (never in query string URLs).
    """

    def __init__(
        self,
        model: str,
        api_key: str,
        base_url: str = "https://generativelanguage.googleapis.com/v1beta",
        timeout_sec: float = 90.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model.strip() or OFFICIAL_GEMINI_MODELS[0]
        self._api_key = api_key.strip()
        self.timeout_sec = timeout_sec

    def _headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "x-goog-api-key": self._api_key,
        }

    def _require_key(self) -> None:
        if not self._api_key:
            raise LLMProviderError(
                "No Google Gemini API key configured. Add your key in Provider Hub or switch to Local AI.",
                error_code="invalid_api_key",
                status_code=401,
            )

    async def check_health(self) -> ProviderHealth:
        if not self._api_key:
            return ProviderHealth(
                ok=False,
                provider="gemini",
                model=self.model,
                detail="No Google Gemini API key stored. Click Configure to add your key.",
                available_models=list(OFFICIAL_GEMINI_MODELS),
                error_code="invalid_api_key",
            )

        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(f"{self.base_url}/models", headers=self._headers())
                if resp.status_code != 200:
                    err = _classify_gemini_http_error(resp.status_code, resp.text, self.model)
                    return ProviderHealth(
                        ok=False,
                        provider="gemini",
                        model=self.model,
                        detail=str(err),
                        available_models=list(OFFICIAL_GEMINI_MODELS),
                        error_code=err.error_code,
                    )
                data = resp.json()
        except httpx.ConnectError:
            return ProviderHealth(
                ok=False,
                provider="gemini",
                model=self.model,
                detail="Cannot reach generativelanguage.googleapis.com. Check your network or use Local AI offline.",
                available_models=list(OFFICIAL_GEMINI_MODELS),
                error_code="network_unavailable",
            )
        except Exception as exc:
            return ProviderHealth(
                ok=False,
                provider="gemini",
                model=self.model,
                detail=f"Gemini connection check failed: {type(exc).__name__}",
                available_models=list(OFFICIAL_GEMINI_MODELS),
                error_code="service_unavailable",
            )

        discovered: list[str] = []
        for item in data.get("models", []):
            if not isinstance(item, dict):
                continue
            methods = item.get("supportedGenerationMethods", [])
            name = str(item.get("name", ""))
            if "generateContent" in methods and name.startswith("models/gemini"):
                discovered.append(name.removeprefix("models/"))

        # Prefer newest flash models first so Fetch Models surfaces active chat models at the top
        def _gemini_sort_key(model_id: str) -> tuple[int, str]:
            lower = model_id.lower()
            is_flash = 0 if "flash" in lower else 1
            is_exp = 1 if ("exp" in lower or "preview" in lower or "tts" in lower or "image" in lower) else 0
            return (is_exp, is_flash, model_id)

        models = sorted(set(discovered), key=_gemini_sort_key) if discovered else list(OFFICIAL_GEMINI_MODELS)
        if discovered and self.model not in discovered:
            suggested = models[0]
            return ProviderHealth(
                ok=False,
                provider="gemini",
                model=self.model,
                detail=(
                    f"Model '{self.model}' is not compatible with your Gemini account. "
                    f"Click Configure → Fetch Models and select a compatible model (for example '{suggested}')."
                ),
                available_models=models[:40],
                error_code="unsupported_model",
            )

        return ProviderHealth(
            ok=True,
            provider="gemini",
            model=self.model,
            detail=f"Connected to Google Gemini API ({self.model}).",
            available_models=models[:40],
        )

    async def test_connection(self) -> ProviderHealth:
        base_health = await self.check_health()
        if not base_health.ok:
            return base_health

        # Run a minimal 1-token generateContent probe to confirm the selected model is actually usable on this account
        probe_payload = {
            "contents": [{"role": "user", "parts": [{"text": "Hi"}]}],
            "generationConfig": {"maxOutputTokens": 1, "temperature": 0.0},
        }
        url = f"{self.base_url}/models/{self.model}:generateContent"
        suggested = next(
            (m for m in base_health.available_models if m != self.model),
            base_health.available_models[0] if base_health.available_models else None,
        )
        suggestion_hint = (
            f" Try selecting '{suggested}' in Configure → Fetch Models."
            if suggested
            else " Open Configure → Fetch Models to select a different model."
        )

        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                resp = await client.post(url, headers=self._headers(), json=probe_payload)
                if resp.status_code != 200:
                    err = _classify_gemini_http_error(resp.status_code, resp.text, self.model)
                    if err.error_code == "unsupported_model":
                        msg = f"API key is valid, but model '{self.model}' is not compatible with your account.{suggestion_hint}"
                    elif err.error_code in ("rate_limit", "insufficient_credits"):
                        msg = f"API key is valid, but model '{self.model}' has no available quota/credits on your account.{suggestion_hint}"
                    else:
                        msg = f"Model '{self.model}' failed compatibility test ({err}).{suggestion_hint}"
                    return ProviderHealth(
                        ok=False,
                        provider="gemini",
                        model=self.model,
                        detail=msg,
                        available_models=base_health.available_models,
                        error_code=err.error_code,
                    )
        except httpx.ConnectError:
            return ProviderHealth(
                ok=False,
                provider="gemini",
                model=self.model,
                detail="Network unavailable while verifying Gemini model compatibility.",
                available_models=base_health.available_models,
                error_code="network_unavailable",
            )
        except Exception as exc:
            return ProviderHealth(
                ok=False,
                provider="gemini",
                model=self.model,
                detail=f"Model '{self.model}' compatibility test failed: {type(exc).__name__}",
                available_models=base_health.available_models,
                error_code="service_unavailable",
            )

        return ProviderHealth(
            ok=True,
            provider="gemini",
            model=self.model,
            detail=f"Verified! Model '{self.model}' is compatible and ready on your Gemini account.",
            available_models=base_health.available_models,
        )

    async def generate(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> str:
        self._require_key()
        payload = _to_gemini_payload(messages, temperature)
        url = f"{self.base_url}/models/{self.model}:generateContent"
        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                resp = await client.post(url, headers=self._headers(), json=payload)
                if resp.status_code != 200:
                    raise _classify_gemini_http_error(resp.status_code, resp.text, self.model)
                return _extract_gemini_text(resp.json()).strip()
        except LLMProviderError:
            raise
        except httpx.ConnectError as exc:
            raise LLMProviderError(
                "Network unavailable: cannot reach Google Gemini API. You can switch back to offline Local AI.",
                error_code="network_unavailable",
                status_code=503,
            ) from exc
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                "Google Gemini API request timed out.",
                error_code="service_unavailable",
                status_code=504,
            ) from exc

    async def stream(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        self._require_key()
        payload = _to_gemini_payload(messages, temperature)
        url = f"{self.base_url}/models/{self.model}:streamGenerateContent?alt=sse"
        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                async with client.stream("POST", url, headers=self._headers(), json=payload) as resp:
                    if resp.status_code != 200:
                        body = (await resp.aread()).decode("utf-8", errors="ignore")
                        raise _classify_gemini_http_error(resp.status_code, body, self.model)
                    async for line in resp.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        raw = line[5:].strip()
                        if not raw or raw == "[DONE]":
                            continue
                        try:
                            chunk = json.loads(raw)
                        except json.JSONDecodeError:
                            continue
                        text = _extract_gemini_text(chunk)
                        if text:
                            yield text
        except LLMProviderError:
            raise
        except httpx.ConnectError as exc:
            raise LLMProviderError(
                "Network unavailable: cannot reach Google Gemini API. You can switch back to offline Local AI.",
                error_code="network_unavailable",
                status_code=503,
            ) from exc
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                "Google Gemini streaming timed out.",
                error_code="service_unavailable",
                status_code=504,
            ) from exc
