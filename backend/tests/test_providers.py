from __future__ import annotations

import asyncio
import json
import sqlite3
from pathlib import Path
from unittest.mock import patch

import httpx
import pytest

from app.config import BackendConfig
from app.main import create_app
from app.providers.anthropic_provider import AnthropicProvider
from app.providers.base import LLMProviderError
from app.providers.gemini_provider import GeminiProvider
from app.providers.openai_compatible_provider import OpenAICompatibleProvider
from app.providers.openai_provider import OpenAIProvider


_REAL_ASYNC_CLIENT = httpx.AsyncClient


def _mock_client_factory(handler):
    """Returns a drop-in httpx.AsyncClient factory backed by an in-memory httpx.MockTransport."""
    transport = httpx.MockTransport(handler)

    def _factory(*args, **kwargs):
        kwargs.pop("transport", None)
        return _REAL_ASYNC_CLIENT(transport=transport, **kwargs)

    return _factory


def test_openai_provider_models_stream_and_error_handling() -> None:
    async def _run() -> None:
        captured_headers: dict[str, str] = {}

        def handler(request: httpx.Request) -> httpx.Response:
            captured_headers.update(dict(request.headers))
            if request.url.path.endswith("/models"):
                if request.headers.get("authorization") != "Bearer sk-valid-openai":
                    return httpx.Response(401, json={"error": {"message": "Invalid key"}})
                return httpx.Response(
                    200,
                    json={"data": [{"id": "gpt-4o-mini"}, {"id": "gpt-4.1-mini"}, {"id": "text-embedding-3-small"}]},
                )
            if request.url.path.endswith("/chat/completions"):
                body = json.loads(request.content.decode())
                if body.get("model") == "bad-model":
                    return httpx.Response(404, json={"error": {"code": "model_not_found"}})
                if body.get("stream"):
                    sse = (
                        'data: {"choices":[{"delta":{"content":"[emotion:playful] Hello "}}]}\n\n'
                        'data: {"choices":[{"delta":{"content":"from OpenAI!"}}]}\n\n'
                        "data: [DONE]\n\n"
                    )
                    return httpx.Response(200, content=sse.encode(), headers={"content-type": "text/event-stream"})
                return httpx.Response(
                    200,
                    json={"choices": [{"message": {"content": "[emotion:happy] Hi from OpenAI!"}}]},
                )
            return httpx.Response(404)

        with patch("app.providers.openai_provider.httpx.AsyncClient", side_effect=_mock_client_factory(handler)):
            # Invalid key
            bad = OpenAIProvider(model="gpt-4o-mini", api_key="sk-wrong")
            bad_health = await bad.check_health()
            assert bad_health.ok is False
            assert bad_health.error_code == "invalid_api_key"

            # Valid key + model filtering + streaming
            good = OpenAIProvider(model="gpt-4o-mini", api_key="sk-valid-openai")
            health = await good.check_health()
            assert health.ok is True
            assert "gpt-4o-mini" in health.available_models
            assert "text-embedding-3-small" not in health.available_models

            chunks = [c async for c in good.stream([{"role": "user", "content": "Hi"}])]
            assert "".join(chunks) == "[emotion:playful] Hello from OpenAI!"

            # Unsupported model error classification
            unsupported = OpenAIProvider(model="bad-model", api_key="sk-valid-openai")
            with pytest.raises(LLMProviderError) as exc_info:
                await unsupported.generate([{"role": "user", "content": "Hi"}])
            assert exc_info.value.error_code == "unsupported_model"

    asyncio.run(_run())


def test_gemini_provider_header_auth_models_stream_and_quota() -> None:
    async def _run() -> None:
        seen_urls: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen_urls.append(str(request.url))
            key = request.headers.get("x-goog-api-key")
            if key == "bad-key":
                return httpx.Response(401, json={"error": {"status": "API_KEY_INVALID"}})
            if key == "rate-limited":
                return httpx.Response(429, json={"error": {"status": "RESOURCE_EXHAUSTED"}})

            if request.url.path.endswith("/models"):
                return httpx.Response(
                    200,
                    json={
                        "models": [
                            {"name": "models/gemini-2.5-flash", "supportedGenerationMethods": ["generateContent"]},
                            {"name": "models/embedding-001", "supportedGenerationMethods": ["embedContent"]},
                        ]
                    },
                )
            if ":streamGenerateContent" in request.url.path:
                sse = (
                    'data: {"candidates":[{"content":{"parts":[{"text":"[emotion:curious] Hi "}]}}]}\n\n'
                    'data: {"candidates":[{"content":{"parts":[{"text":"from Gemini!"}]}}]}\n\n'
                )
                return httpx.Response(200, content=sse.encode())
            return httpx.Response(
                200,
                json={"candidates": [{"content": {"parts": [{"text": "[emotion:happy] Gemini ready!"}]}}]},
            )

        with patch("app.providers.gemini_provider.httpx.AsyncClient", side_effect=_mock_client_factory(handler)):
            provider = GeminiProvider(model="gemini-2.5-flash", api_key="valid-gemini-secret")
            health = await provider.check_health()
            assert health.ok is True
            assert health.available_models == ["gemini-2.5-flash"]

            chunks = [c async for c in provider.stream([{"role": "system", "content": "You are Aira"}, {"role": "user", "content": "Hi"}])]
            assert "".join(chunks) == "[emotion:curious] Hi from Gemini!"

            # Verify API key was NEVER placed into any request URL query string
            for url in seen_urls:
                assert "valid-gemini-secret" not in url

            # Rate limit check
            limited = GeminiProvider(model="gemini-2.5-flash", api_key="rate-limited")
            with pytest.raises(LLMProviderError) as exc_info:
                await limited.generate([{"role": "user", "content": "Hi"}])
            assert exc_info.value.error_code == "rate_limit"

    asyncio.run(_run())


def test_gemini_test_connection_catches_incompatible_model_before_chat() -> None:
    async def _run() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            if request.url.path.endswith("/models"):
                return httpx.Response(
                    200,
                    json={
                        "models": [
                            {"name": "models/gemini-3-flash", "supportedGenerationMethods": ["generateContent"]},
                            {"name": "models/gemini-pro-5", "supportedGenerationMethods": ["generateContent"]},
                        ]
                    },
                )
            if "gemini-pro-5:generateContent" in request.url.path:
                return httpx.Response(404, json={"error": {"message": "Model not found for this account"}})
            if "gemini-3-flash:generateContent" in request.url.path:
                return httpx.Response(
                    200,
                    json={"candidates": [{"content": {"parts": [{"text": "Hi"}]}}]},
                )
            return httpx.Response(404)

        with patch("app.providers.gemini_provider.httpx.AsyncClient", side_effect=_mock_client_factory(handler)):
            # Model listed in /models, yet fails generateContent -> test_connection MUST fail clearly!
            incompat = GeminiProvider(model="gemini-pro-5", api_key="valid-key")
            bad_test = await incompat.test_connection()
            assert bad_test.ok is False
            assert bad_test.error_code == "unsupported_model"
            assert "not compatible" in bad_test.detail.lower()
            assert "gemini-3-flash" in bad_test.detail

            # Compatible model passes test_connection!
            compat = GeminiProvider(model="gemini-3-flash", api_key="valid-key")
            ok_test = await compat.test_connection()
            assert ok_test.ok is True
            assert "verified" in ok_test.detail.lower()

    asyncio.run(_run())


def test_anthropic_provider_messages_streaming_and_credits() -> None:
    async def _run() -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            assert request.headers.get("anthropic-version") == "2023-06-01"
            key = request.headers.get("x-api-key")
            if key == "no-credits":
                return httpx.Response(402, json={"error": {"message": "Your credit balance is too low"}})
            if request.url.path.endswith("/models"):
                return httpx.Response(200, json={"data": [{"id": "claude-haiku-4-5"}, {"id": "claude-sonnet-4-6"}]})
            if request.url.path.endswith("/messages"):
                body = json.loads(request.content.decode())
                if body.get("stream"):
                    sse = (
                        'event: content_block_delta\n'
                        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"[emotion:playful] Claude "}}\n\n'
                        'event: content_block_delta\n'
                        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"checking in!"}}\n\n'
                    )
                    return httpx.Response(200, content=sse.encode())
                return httpx.Response(200, json={"content": [{"type": "text", "text": "[emotion:happy] Claude ok!"}]})
            return httpx.Response(404)

        with patch("app.providers.anthropic_provider.httpx.AsyncClient", side_effect=_mock_client_factory(handler)):
            provider = AnthropicProvider(model="claude-haiku-4-5", api_key="sk-ant-valid")
            health = await provider.check_health()
            assert health.ok is True
            assert "claude-haiku-4-5" in health.available_models

            chunks = [c async for c in provider.stream([{"role": "system", "content": "You are Aira"}, {"role": "user", "content": "Hi"}])]
            assert "".join(chunks) == "[emotion:playful] Claude checking in!"

            broke = AnthropicProvider(model="claude-haiku-4-5", api_key="no-credits")
            with pytest.raises(LLMProviderError) as exc_info:
                await broke.generate([{"role": "user", "content": "Hi"}])
            assert exc_info.value.error_code == "insufficient_credits"

    asyncio.run(_run())


def test_provider_switching_preserves_memory_personality_and_never_leaks_keys_to_sqlite(tmp_path: Path) -> None:
    async def _run() -> None:
        db_file = tmp_path / "switch_test.db"
        cfg = BackendConfig(db_path=db_file)
        app = create_app(config=cfg)
        captured_system_prompts: list[str] = []

        def openai_handler(request: httpx.Request) -> httpx.Response:
            if request.url.path.endswith("/chat/completions"):
                body = json.loads(request.content.decode())
                captured_system_prompts.append(body["messages"][0]["content"])
                return httpx.Response(
                    200,
                    json={"choices": [{"message": {"content": "[emotion:happy] OpenAI remembers your TypeScript app!"}}]},
                )
            return httpx.Response(401)

        def gemini_handler(request: httpx.Request) -> httpx.Response:
            body = json.loads(request.content.decode())
            captured_system_prompts.append(body["systemInstruction"]["parts"][0]["text"])
            return httpx.Response(
                200,
                json={"candidates": [{"content": {"parts": [{"text": "[emotion:curious] Gemini still knows your TypeScript app!"}]}}]},
            )

        secret_openai = "sk-never-store-in-sqlite-openai-999"
        secret_gemini = "AIzaNeverStoreInSqliteGemini999"

        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            # 1. Save a user-approved memory + customize Aira's personality
            await client.post(
                "/api/memories",
                json={"category": "project", "content": "User is building Aira with TypeScript and Electron."},
            )
            current = (await client.get("/api/settings")).json()
            current["personality"]["custom_notes"] = "Loves clean modular TypeScript."
            current["provider"]["provider"] = "openai"
            await client.patch("/api/settings", json={"provider": current["provider"], "personality": current["personality"]})

            # 2. Chat using OpenAI (passing BYOK key solely via per-request header)
            with patch("app.providers.openai_provider.httpx.AsyncClient", side_effect=_mock_client_factory(openai_handler)):
                resp1 = await client.post(
                    "/api/chat",
                    headers={"X-Aira-Provider-Key": secret_openai},
                    json={"message": "What am I building with TypeScript?"},
                )
            assert resp1.status_code == 200
            conv_id = resp1.json()["conversation_id"]
            assert resp1.json()["memories_used"] == 1
            assert secret_openai not in resp1.text

            # 3. Hot-switch to Gemini without restarting & continue same conversation
            current["provider"]["provider"] = "gemini"
            await client.patch("/api/settings", json={"provider": current["provider"]})

            with patch("app.providers.gemini_provider.httpx.AsyncClient", side_effect=_mock_client_factory(gemini_handler)):
                resp2 = await client.post(
                    "/api/chat",
                    headers={"X-Aira-Provider-Key": secret_gemini},
                    json={"conversation_id": conv_id, "message": "Do you still remember my project?"},
                )
            assert resp2.status_code == 200
            assert resp2.json()["memories_used"] == 1
            assert secret_gemini not in resp2.text

            # 4. Both providers received the exact same Aira persona, custom notes, and SQLite memory!
            assert len(captured_system_prompts) == 2
            for sys_prompt in captured_system_prompts:
                assert "You are Aira" in sys_prompt
                assert "Loves clean modular TypeScript." in sys_prompt
                assert "building Aira with TypeScript and Electron" in sys_prompt

            # 5. Failing external provider signals can_fallback_to_local=true in SSE stream
            def failing_openai(_req: httpx.Request) -> httpx.Response:
                return httpx.Response(401, json={"error": {"message": "Bad key"}})

            current["provider"]["provider"] = "openai"
            await client.patch("/api/settings", json={"provider": current["provider"]})
            with patch("app.providers.openai_provider.httpx.AsyncClient", side_effect=_mock_client_factory(failing_openai)):
                async with client.stream(
                    "POST",
                    "/api/chat/stream",
                    headers={"X-Aira-Provider-Key": "sk-bad"},
                    json={"conversation_id": conv_id, "message": "Test error fallback"},
                ) as err_stream:
                    body = "".join([c async for c in err_stream.aiter_text()])
            assert "event: error" in body
            assert '"error_code": "invalid_api_key"' in body
            assert '"can_fallback_to_local": true' in body

            # 6. Verify ZERO API keys exist anywhere inside the raw SQLite database file!
            raw_db_bytes = db_file.read_bytes()
            assert secret_openai.encode() not in raw_db_bytes
            assert secret_gemini.encode() not in raw_db_bytes

            # 7. Verify conversation history retained all turns seamlessly across providers
            detail = (await client.get(f"/api/conversations/{conv_id}")).json()
            assert len(detail["messages"]) >= 4

    asyncio.run(_run())
