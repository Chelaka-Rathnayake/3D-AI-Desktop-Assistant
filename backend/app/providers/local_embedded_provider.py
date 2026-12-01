from __future__ import annotations

import json
from collections.abc import AsyncIterator

import httpx

from ..schemas import ProviderHealth
from .base import LLMMessage, LLMProvider, LLMProviderError


class LocalEmbeddedLlamaProvider(LLMProvider):
    """
    Default zero-setup local AI provider backed by Aira's bundled llama.cpp server
    (llama-server.exe running locally on 127.0.0.1:8766 with no external dependencies).
    """

    def __init__(
        self,
        base_url: str = "http://127.0.0.1:8766/v1",
        timeout_sec: float = 90.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.root_url = (
            self.base_url[:-3] if self.base_url.endswith("/v1") else self.base_url
        )
        self.timeout_sec = timeout_sec

    async def check_health(self) -> ProviderHealth:
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                health_resp = await client.get(f"{self.root_url}/health")
                if health_resp.status_code == 503:
                    return ProviderHealth(
                        ok=False,
                        provider="local_embedded",
                        model="loading",
                        detail="Aira's built-in AI engine is loading the model into memory...",
                        available_models=[],
                    )
                health_resp.raise_for_status()

                model_name = "built-in-gguf"
                models_list: list[str] = []
                try:
                    models_resp = await client.get(f"{self.base_url}/models")
                    if models_resp.ok:
                        data = models_resp.json()
                        models_list = [
                            str(m.get("id", ""))
                            for m in data.get("data", [])
                            if isinstance(m, dict) and m.get("id")
                        ]
                        if models_list:
                            model_name = models_list[0]
                except Exception:
                    pass

                return ProviderHealth(
                    ok=True,
                    provider="local_embedded",
                    model=model_name,
                    detail=f"Built-in local AI engine running ({model_name}).",
                    available_models=models_list,
                )
        except httpx.ConnectError:
            return ProviderHealth(
                ok=False,
                provider="local_embedded",
                model="none",
                detail=(
                    "Built-in local AI engine is stopped or no model is downloaded yet. "
                    "Open the Models & Setup tab to download a model or start the engine."
                ),
                available_models=[],
            )
        except Exception as exc:
            return ProviderHealth(
                ok=False,
                provider="local_embedded",
                model="unknown",
                detail=f"Built-in local AI engine check failed: {exc}",
                available_models=[],
            )

    async def generate(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> str:
        payload = {
            "messages": messages,
            "temperature": temperature,
            "max_tokens": 384,
            "stream": False,
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                resp = await client.post(
                    f"{self.base_url}/chat/completions",
                    json=payload,
                )
                if resp.status_code == 503:
                    raise LLMProviderError(
                        "Aira's built-in AI model is still loading into memory. Please try again in a few seconds."
                    )
                resp.raise_for_status()
                data = resp.json()
                choices = data.get("choices", [])
                if not choices:
                    return ""
                return str(choices[0].get("message", {}).get("content", "")).strip()
        except LLMProviderError:
            raise
        except httpx.ConnectError as exc:
            raise LLMProviderError(
                "Aira's built-in AI engine is not running. Open the Models & Setup tab to download a model or start the engine."
            ) from exc
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                "Built-in AI engine timed out on CPU. Try switching to the Ultra-Light Qwen 2.5 0.5B model in Models & Setup."
            ) from exc
        except Exception as exc:
            raise LLMProviderError(f"Built-in AI request failed: {exc}") from exc

    async def stream(
        self,
        messages: list[LLMMessage],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        payload = {
            "messages": messages,
            "temperature": temperature,
            "max_tokens": 384,
            "stream": True,
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
                async with client.stream(
                    "POST",
                    f"{self.base_url}/chat/completions",
                    json=payload,
                ) as resp:
                    if resp.status_code == 503:
                        raise LLMProviderError(
                            "Aira's built-in AI model is still loading into memory. Please try again shortly."
                        )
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
        except LLMProviderError:
            raise
        except httpx.ConnectError as exc:
            raise LLMProviderError(
                "Aira's built-in AI engine is not running. Open the Models & Setup tab to download a model or start the engine."
            ) from exc
        except httpx.TimeoutException as exc:
            raise LLMProviderError(
                "Built-in AI engine timed out while generating on CPU."
            ) from exc
        except Exception as exc:
            raise LLMProviderError(f"Built-in AI streaming failed: {exc}") from exc
