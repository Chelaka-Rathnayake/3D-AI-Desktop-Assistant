from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import httpx

from app.config import BackendConfig
from app.emotions import (
    blend_emotional_state,
    extract_emotion_and_clean_reply,
    map_emotion_to_companion,
)
from app.main import create_app
from app.privacy import check_memory_privacy, detect_memory_candidate
from app.providers.base import LLMMessage, LLMProvider, LLMProviderError
from app.schemas import EmotionalStateModel, ProviderHealth


class MockLLMProvider(LLMProvider):
    def __init__(
        self,
        reply: str = "[emotion:playful] Oh, look who decided to chat!",
        fail: bool = False,
    ) -> None:
        self.reply = reply
        self.fail = fail
        self.last_messages: list[LLMMessage] = []

    async def check_health(self) -> ProviderHealth:
        return ProviderHealth(
            ok=not self.fail,
            provider="ollama",
            model="qwen2.5:3b",
            detail="Mock provider healthy" if not self.fail else "Mock provider offline",
            available_models=[] if self.fail else ["qwen2.5:3b", "llama3.2:3b"],
        )

    async def generate(self, messages: list[LLMMessage], temperature: float = 0.75) -> str:
        self.last_messages = messages
        if self.fail:
            raise LLMProviderError("Ollama is offline in mock test.")
        return self.reply

    async def stream(
        self, messages: list[LLMMessage], temperature: float = 0.75
    ) -> AsyncIterator[str]:
        self.last_messages = messages
        if self.fail:
            raise LLMProviderError("Ollama stream unavailable in mock test.")
        chunk_size = 7
        for i in range(0, len(self.reply), chunk_size):
            yield self.reply[i : i + chunk_size]


def make_async_client(tmp_path: Path, provider: LLMProvider) -> httpx.AsyncClient:
    cfg = BackendConfig(db_path=tmp_path / "test_aira.db")
    app = create_app(config=cfg, provider_factory=lambda _settings, _timeout: provider)
    transport = httpx.ASGITransport(app=app)
    return httpx.AsyncClient(transport=transport, base_url="http://test")


def test_privacy_blocks_credentials_and_allows_safe_preferences() -> None:
    assert check_memory_privacy("I prefer dark themes and TypeScript.").allowed is True
    assert check_memory_privacy("My password is supersecret123").allowed is False
    assert check_memory_privacy("API key sk-abcdef123456789012345678").allowed is False
    assert check_memory_privacy("ghp_1234567890abcdefghij1234567890").allowed is False

    candidate = detect_memory_candidate("I am building a 3D AI desktop assistant in Electron.")
    assert candidate is not None
    assert candidate[0] == "project"
    assert detect_memory_candidate("Remember that my password is hunter2") is None


def test_emotion_extraction_inertia_and_vrm_mapping() -> None:
    emotion, clean = extract_emotion_and_clean_reply(
        "[emotion:curious] Wait, why did you choose FastAPI?",
        "I picked FastAPI",
        "neutral",
    )
    assert emotion == "curious"
    assert clean == "Wait, why did you choose FastAPI?"

    state, expr = map_emotion_to_companion("curious")
    assert state == "CONFUSED"
    assert expr == "thinking"

    start = EmotionalStateModel(
        current_emotion="happy", intensity=0.7, mood_valence=0.8, mood_energy=0.7
    )
    blended = blend_emotional_state(start, "neutral")
    assert blended.mood_valence > 0.3
    assert blended.current_emotion in ("playful", "happy")


def test_memory_crud_privacy_and_context_injection(tmp_path: Path) -> None:
    async def _run() -> None:
        mock = MockLLMProvider("[emotion:happy] Got it! TypeScript and FastAPI make a great combo.")
        async with make_async_client(tmp_path, mock) as client:
            bad = await client.post(
                "/api/memories",
                json={"category": "fact", "content": "My password is 12345"},
            )
            assert bad.status_code == 400

            created = await client.post(
                "/api/memories",
                json={
                    "category": "project",
                    "content": "User is building Aira with React, Electron, and FastAPI.",
                },
            )
            assert created.status_code == 200
            mem_id = created.json()["id"]

            listed = await client.get("/api/memories")
            assert len(listed.json()) == 1

            chat_resp = await client.post(
                "/api/chat",
                json={"message": "How should I organize my FastAPI project?"},
            )
            assert chat_resp.status_code == 200
            data = chat_resp.json()
            assert data["memories_used"] == 1
            assert data["emotion"] == "happy"
            assert data["companion_state"] == "HAPPY"
            assert "React, Electron, and FastAPI" in mock.last_messages[0]["content"]

            toggled = await client.patch(
                "/api/memories/settings",
                json={"memory_enabled": False},
            )
            assert toggled.status_code == 200
            assert toggled.json()["memory_enabled"] is False

            chat_no_mem = await client.post(
                "/api/chat",
                json={
                    "conversation_id": data["conversation_id"],
                    "message": "Tell me more about FastAPI.",
                },
            )
            assert chat_no_mem.status_code == 200
            assert chat_no_mem.json()["memories_used"] == 0

            deleted = await client.delete(f"/api/memories/{mem_id}")
            assert deleted.status_code == 200
            assert (await client.get("/api/memories")).json() == []

    asyncio.run(_run())


def test_conversation_lifecycle_and_streaming(tmp_path: Path) -> None:
    async def _run() -> None:
        mock = MockLLMProvider("[emotion:playful] Sure thing—streaming live from Aira's brain!")
        async with make_async_client(tmp_path, mock) as client:
            async with client.stream(
                "POST",
                "/api/chat/stream",
                json={"message": "I prefer concise explanations when debugging Python."},
            ) as resp:
                assert resp.status_code == 200
                body = "".join([chunk async for chunk in resp.aiter_text()])

            assert "event: meta" in body
            assert "event: token" in body
            assert "event: done" in body
            assert "[emotion:playful]" not in body
            assert "streaming live from Aira's brain!" in body

            convs = (await client.get("/api/conversations")).json()
            assert len(convs) == 1
            conv_id = convs[0]["id"]
            assert convs[0]["message_count"] == 2

            cleared = await client.post(f"/api/conversations/{conv_id}/clear")
            assert cleared.status_code == 200
            detail = (await client.get(f"/api/conversations/{conv_id}")).json()
            assert detail["messages"] == []

            removed = await client.delete(f"/api/conversations/{conv_id}")
            assert removed.status_code == 200
            assert (await client.get("/api/conversations")).json() == []

    asyncio.run(_run())


def test_offline_provider_and_desktop_react(tmp_path: Path) -> None:
    async def _run() -> None:
        offline_mock = MockLLMProvider(fail=True)
        async with make_async_client(tmp_path, offline_mock) as client:
            health = await client.get("/api/health")
            assert health.status_code == 200
            assert health.json()["provider_health"]["ok"] is False

            chat = await client.post("/api/chat", json={"message": "Hello?"})
            assert chat.status_code == 503
            assert "offline" in chat.json()["detail"].lower()

        online_mock = MockLLMProvider("[emotion:annoyed] Hey, stop poking me like a button!")
        async with make_async_client(tmp_path, online_mock) as client:
            react = await client.post(
                "/api/react",
                json={"trigger": "rapid_poke", "click_count": 4},
            )
            assert react.status_code == 200
            payload = react.json()
            assert payload["from_ai"] is True
            assert payload["emotion"] == "annoyed"
            assert payload["companion_state"] == "ANGRY"
            assert "stop poking me" in payload["text"]

    asyncio.run(_run())
