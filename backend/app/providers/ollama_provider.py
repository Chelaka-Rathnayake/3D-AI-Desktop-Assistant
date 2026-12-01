from __future__ import annotations

import json
from collections.abc import AsyncIterator

import httpx

from ..schemas import ProviderHealth
from .base import LLMMessage, LLMProvider, LLMProviderError


class OllamaProvider(LLMProvider):
    """Zero-budget local LLM inference provider using Ollama's local HTTP API."""

    def __init__(
        self,
        base_url: str,
        model: str,
        timeout_sec: float = 90.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model.strip()
        self.timeout_sec = timeout_sec

    async def check_health(self) -> ProviderHealth:
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                resp = await client.get(f"{self.base_url}/api/tags")
                resp.raise_for_status()
                data = resp.json()
        except httpx.ConnectError:
            return ProviderHealth(
                ok=False,
                provider="ollama",
                model=self.model,
                detail=(
                    f"Ollama is not reachable at {self.base_url}. "
                    "Install and start Ollama, then pull a lightweight model such as `ollama pull qwen2.5:3b`."
                ),
                available_models=[],
            )
        except Exception as exc:
            return ProviderHealth(
                ok=False,
                provider="ollama",
                model=self.model,
                detail=f"Ollama health check failed: {exc}",
                available_models=[],
            )

        models = [
            m.get("name", "")
            for m in data.get("models", [])
            if isinstance(m, dict) and m.get("name")
        ]

        model_installed = any(
            m == self.model or m.split(":")[0] == self.model.split(":")[0]
            for m in models
        )

        if not models:
            return ProviderHealth(
                ok=False,
                provider="ollama",
                model=self.model,
                detail=(
                    "Ollama is running, but no models are installed yet. "
                    f"Run `ollama pull {self.model}` to download a lightweight local model."
                ),
                available_models=[],
            )

        if not model_installed:
            return ProviderHealth(
                ok=False,
                provider="ollama",
                model=self.model,
                detail=(
                    f"Model '{self.model}' is not pulled in Ollama yet. "
                    f"Select an installed model ({', '.join(models[:4])}) or run `ollama pull {self.model}`."
                ),
                available_models=models,
            )

        return ProviderHealth(
            ok=True,
            provider="ollama",
            model=self.model,
            detail=f"Connected to local Ollama ({self.model}).",
            available_models=models,
        )

    async def generate(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> str:
        payload = {
            "model": self.model,
            "messages": messages,
            "stream": False,
            "options": {"temperature": temperature},
        }

        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                resp = await client.post(f"{self.base_url}/api/chat", json=payload)
                if resp.status_code == 404:
                    raise LLMProviderError(
                        f"Ollama model '{self.model}' was not found. Pull it with `ollama pull {self.model}` or choose an installed model in Settings."
                    )
                resp.raise_for_status()
                data = resp.json()
                return str(data.get("message", {}).get("content", "")).strip()
        except LLMProviderError:
            raise
        except httpx.ConnectError as exc:
            raise LLMProviderError(
                f"Cannot reach Ollama at {self.base_url}. Make sure Ollama is running locally."
            ) from exc
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                f"Ollama timed out waiting for '{self.model}'. Try a smaller model (e.g., qwen2.5:1.5b or qwen2.5:3b) for faster CPU responses."
            ) from exc
        except Exception as exc:
            raise LLMProviderError(f"Ollama request failed: {exc}") from exc

    async def stream(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        payload = {
            "model": self.model,
            "messages": messages,
            "stream": True,
            "options": {"temperature": temperature},
        }

        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                async with client.stream(
                    "POST",
                    f"{self.base_url}/api/chat",
                    json=payload,
                ) as resp:
                    if resp.status_code == 404:
                        raise LLMProviderError(
                            f"Ollama model '{self.model}' was not found. Pull it with `ollama pull {self.model}` or select another model."
                        )
                    resp.raise_for_status()

                    async for line in resp.aiter_lines():
                        if not line.strip():
                            continue
                        try:
                            chunk = json.loads(line)
                        except json.JSONDecodeError:
                            continue

                        if chunk.get("error"):
                            raise LLMProviderError(f"Ollama error: {chunk['error']}")

                        token = chunk.get("message", {}).get("content", "")
                        if token:
                            yield str(token)

                        if chunk.get("done"):
                            break
        except LLMProviderError:
            raise
        except httpx.ConnectError as exc:
            raise LLMProviderError(
                f"Cannot reach Ollama at {self.base_url}. Make sure Ollama is running locally."
            ) from exc
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                f"Ollama timed out generating from '{self.model}'. Consider a smaller 1.5B–3B quantized model for CPU inference."
            ) from exc
        except Exception as exc:
            raise LLMProviderError(f"Ollama streaming failed: {exc}") from exc
