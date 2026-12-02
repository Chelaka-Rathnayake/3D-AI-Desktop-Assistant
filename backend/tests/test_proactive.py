from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import httpx

from app.config import BackendConfig
from app.main import create_app
from app.providers.base import LLMMessage, LLMProvider
from app.schemas import ProviderHealth, ProviderSettings


class SpyExternalProvider(LLMProvider):
    def __init__(self, provider_name: str = "gemini") -> None:
        self.provider_name = provider_name
        self.call_count = 0
        self.last_messages: list[LLMMessage] = []

    async def check_health(self) -> ProviderHealth:
        return ProviderHealth(
            ok=True,
            provider=self.provider_name,  # type: ignore[arg-type]
            model="spy-model",
            detail="ok",
            available_models=["spy-model"],
        )

    async def generate(self, messages: list[LLMMessage], temperature: float = 0.75) -> str:
        self.call_count += 1
        self.last_messages = messages
        return "[emotion:playful] Back in VS Code? Let's write something bug-free!"

    async def stream(
        self, messages: list[LLMMessage], temperature: float = 0.75
    ) -> AsyncIterator[str]:
        yield await self.generate(messages, temperature)


def test_proactive_endpoint_never_leaks_to_external_cloud_by_default_and_varies_lines(
    tmp_path: Path,
) -> None:
    spy_cloud = SpyExternalProvider("gemini")
    spy_local = SpyExternalProvider("local_embedded")

    def factory(
        settings: ProviderSettings,
        timeout_sec: float = 30.0,
        api_key: str | None = None,
        provider_override=None,
        model_override=None,
        base_url_override=None,
    ) -> LLMProvider:
        kind = provider_override or settings.provider
        return spy_cloud if kind == "gemini" else spy_local

    cfg = BackendConfig(db_path=tmp_path / "proactive_test.db")
    app = create_app(config=cfg, provider_factory=factory)

    async def scenario() -> None:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://test",
        ) as client:
            # 1. With Gemini active and allow_external_ai=False (default), cloud API MUST NOT be called
            await client.patch(
                "/api/settings",
                json={"provider": {"provider": "gemini", "gemini_model": "gemini-2.5-flash"}},
            )
            r1 = await client.post(
                "/api/proactive",
                json={
                    "event_type": "CODING_APP_ACTIVE",
                    "app_name": "VS Code",
                    "app_category": "coding",
                    "allow_external_ai": False,
                },
            )
            assert r1.status_code == 200
            d1 = r1.json()
            assert spy_cloud.call_count == 0
            assert d1["from_ai"] is False
            assert d1["provider"] == "personality_local"
            assert d1["text"]

            # 2. Second identical event produces a non-repeating contextual variation
            r2 = await client.post(
                "/api/proactive",
                json={
                    "event_type": "CODING_APP_ACTIVE",
                    "app_name": "VS Code",
                    "app_category": "coding",
                    "allow_external_ai": False,
                },
            )
            assert r2.status_code == 200
            assert r2.json()["text"] != d1["text"]

            # 3. With local_embedded active, uses local AI cleanly and NEVER writes to memories table
            await client.patch(
                "/api/settings",
                json={"provider": {"provider": "local_embedded"}},
            )
            r3 = await client.post(
                "/api/proactive",
                json={
                    "event_type": "CODING_APP_ACTIVE",
                    "app_name": "VS Code",
                    "app_category": "coding",
                },
            )
            assert r3.status_code == 200
            assert spy_local.call_count == 1
            assert r3.json()["from_ai"] is True
            assert r3.json()["provider"] == "local_embedded"

            # Verify zero contextual activity was silently saved into SQLite long-term memories
            mems = (await client.get("/api/memories")).json()
            assert mems == []

            # 4. Opt-in desktop_context metadata is injected into Chat system prompt when active
            r4 = await client.post(
                "/api/chat",
                json={
                    "message": "What app am I in?",
                    "desktop_context": {
                        "active_app": "VS Code",
                        "app_category": "coding",
                        "duration_minutes": 12,
                        "idle_state": "active",
                        "is_fullscreen": False,
                    },
                },
            )
            assert r4.status_code == 200
            sys_prompt = spy_local.last_messages[0]["content"]
            assert "Current desktop app: VS Code (coding), active ~12 min" in sys_prompt

    asyncio.run(scenario())
