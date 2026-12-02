from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import httpx

from app.config import BackendConfig
from app.main import create_app
from app.providers.base import LLMMessage, LLMProvider, LLMProviderError
from app.schemas import ProviderHealth, ProviderSettings


class RecordingProvider(LLMProvider):
    """Mock provider that records exact system prompts & history sent by the pipeline."""

    def __init__(
        self,
        provider_name: str,
        model_name: str,
        reply_fn=None,
        fail_error: LLMProviderError | None = None,
    ) -> None:
        self.provider_name = provider_name
        self.model_name = model_name
        self.reply_fn = reply_fn
        self.fail_error = fail_error
        self.calls: list[list[LLMMessage]] = []

    async def check_health(self) -> ProviderHealth:
        return ProviderHealth(
            ok=self.fail_error is None,
            provider=self.provider_name,  # type: ignore[arg-type]
            model=self.model_name,
            detail="mock ok",
            available_models=[self.model_name],
        )

    async def generate(self, messages: list[LLMMessage], temperature: float = 0.75) -> str:
        self.calls.append(messages)
        if self.fail_error is not None:
            raise self.fail_error
        if self.reply_fn:
            return self.reply_fn(messages)
        return "[emotion:playful] Got it!"

    async def stream(
        self, messages: list[LLMMessage], temperature: float = 0.75
    ) -> AsyncIterator[str]:
        text = await self.generate(messages, temperature)
        for i in range(0, len(text), 6):
            yield text[i : i + 6]


def _build_app_with_switchable_providers(
    tmp_path: Path,
    providers_by_kind: dict[str, RecordingProvider],
):
    cfg = BackendConfig(db_path=tmp_path / "intel2.db")

    def factory(
        settings: ProviderSettings,
        timeout_sec: float = 30.0,
        api_key: str | None = None,
        provider_override=None,
        model_override=None,
        base_url_override=None,
    ) -> LLMProvider:
        kind = provider_override or settings.provider
        return providers_by_kind[kind]

    app = create_app(config=cfg, provider_factory=factory)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


def test_scenarios_a_through_f_h_i_j_multiturn_continuity_and_orchestration(
    tmp_path: Path,
) -> None:
    """
    Tests mocked multi-turn scenarios A, B, C, D, E, F, H, I, and J end-to-end
    through FastAPI + SQLite + Planner + Working State + Action Feedback.
    """
    local_mock = RecordingProvider(
        "local_embedded",
        "Qwen 2.5 1.5B Instruct",
        reply_fn=lambda msgs: "[emotion:happy] On it!",
    )

    async def scenario() -> None:
        async with _build_app_with_switchable_providers(
            tmp_path, {"local_embedded": local_mock}
        ) as client:
            headers = {"X-Aira-Local-Model": "Qwen 2.5 1.5B Instruct"}

            # --- Scenario A: User identifies themselves & gives preferred nickname ---
            r_a = await client.post(
                "/api/chat",
                headers=headers,
                json={"message": "Hi Aira, my name is Chelaka Rathnayake, please call me Chela."},
            )
            assert r_a.status_code == 200
            d_a = r_a.json()
            conv_id = d_a["conversation_id"]
            assert d_a["working_state"]["preferred_user_name"] == "Chela"
            assert d_a["working_state"]["user_full_name"] == "Chelaka Rathnayake"
            assert d_a["diagnostics"]["provider"] == "local_embedded"
            assert d_a["diagnostics"]["model"] == "Qwen 2.5 1.5B Instruct"
            assert d_a["action_plan"] is None
            assert d_a["memory_suggestion"] is not None

            # --- Scenario B: Open Notepad ---
            r_b = await client.post(
                "/api/chat",
                headers=headers,
                json={"conversation_id": conv_id, "message": "Open Notepad."},
            )
            d_b = r_b.json()
            assert d_b["action_plan"]["intent"] == "open_application"
            assert d_b["action_plan"]["steps"] == [
                {"action": "open_application", "arguments": {"application": "Notepad"}}
            ]
            # Report verified Electron execution feedback back to backend
            fb_b = await client.post(
                f"/api/conversations/{conv_id}/action-feedback",
                json={
                    "intent": "open_application",
                    "steps": [
                        {
                            "action": "open_application",
                            "arguments": {"application": "Notepad"},
                            "status": "executed",
                            "detail": "Launched Notepad.",
                            "launched_name": "Notepad",
                        }
                    ],
                },
            )
            assert fb_b.status_code == 200
            assert fb_b.json()["working_state"]["last_opened_app"] == "Notepad"

            # --- Scenario C: Open Calculator ---
            r_c = await client.post(
                "/api/chat",
                headers=headers,
                json={"conversation_id": conv_id, "message": "Open Calculator."},
            )
            d_c = r_c.json()
            assert d_c["action_plan"]["steps"] == [
                {"action": "open_application", "arguments": {"application": "Calculator"}}
            ]

            # --- Scenario D: "I want to listen to a song" -> "Perfect by Ed Sheeran" ---
            r_d1 = await client.post(
                "/api/chat",
                headers=headers,
                json={"conversation_id": conv_id, "message": "I want to listen to a song."},
            )
            d_d1 = r_d1.json()
            assert d_d1["action_plan"]["intent"] == "clarification"
            assert d_d1["action_plan"]["needs_clarification"] is True
            assert d_d1["action_plan"]["steps"] == []
            assert d_d1["working_state"]["pending_intent"] == "play_media"

            r_d2 = await client.post(
                "/api/chat",
                headers=headers,
                json={"conversation_id": conv_id, "message": "Perfect by Ed Sheeran"},
            )
            d_d2 = r_d2.json()
            assert d_d2["action_plan"]["intent"] == "play_media"
            assert d_d2["action_plan"]["steps"] == [
                {
                    "action": "search_web",
                    "arguments": {"query": "Perfect by Ed Sheeran", "engine": "youtube"},
                }
            ]
            assert d_d2["working_state"]["pending_intent"] is None
            assert d_d2["working_state"]["last_media_query"] == "Perfect by Ed Sheeran"

            # --- Scenario E: "Open YouTube and play Perfect by Ed Sheeran." (Multi-step, NOT an app name!) ---
            r_e = await client.post(
                "/api/chat",
                headers=headers,
                json={
                    "conversation_id": conv_id,
                    "message": "Open YouTube and play Perfect by Ed Sheeran.",
                },
            )
            d_e = r_e.json()
            assert d_e["action_plan"]["intent"] == "play_media"
            assert len(d_e["action_plan"]["steps"]) == 2
            assert d_e["action_plan"]["steps"][0] == {
                "action": "open_url",
                "arguments": {"url": "https://www.youtube.com"},
            }
            assert d_e["action_plan"]["steps"][1] == {
                "action": "search_web",
                "arguments": {"query": "Perfect by Ed Sheeran", "engine": "youtube"},
            }

            # --- Scenario F: Open VS Code -> follow-up coding question ---
            r_f1 = await client.post(
                "/api/chat",
                headers=headers,
                json={"conversation_id": conv_id, "message": "Open VS Code."},
            )
            assert r_f1.json()["action_plan"]["steps"] == [
                {"action": "open_application", "arguments": {"application": "Visual Studio Code"}}
            ]
            await client.post(
                f"/api/conversations/{conv_id}/action-feedback",
                json={
                    "intent": "open_application",
                    "steps": [
                        {
                            "action": "open_application",
                            "arguments": {"application": "Visual Studio Code"},
                            "status": "executed",
                            "detail": "Launched Visual Studio Code.",
                            "launched_name": "Visual Studio Code",
                        }
                    ],
                },
            )
            r_f2 = await client.post(
                "/api/chat",
                headers=headers,
                json={
                    "conversation_id": conv_id,
                    "message": "How do I avoid a race condition with async fetch in TypeScript?",
                },
            )
            d_f2 = r_f2.json()
            assert d_f2["action_plan"] is None
            assert d_f2["diagnostics"]["intent"] == "conversation"
            # Verify system prompt passed recent VS Code + Chela context
            sys_prompt_f2 = local_mock.calls[-1][0]["content"]
            assert "Chela" in sys_prompt_f2
            assert "Visual Studio Code" in sys_prompt_f2

            # --- Scenario H: Unrelated casual question after desktop action ---
            r_h = await client.post(
                "/api/chat",
                headers=headers,
                json={
                    "conversation_id": conv_id,
                    "message": "Why is the sky blue?",
                },
            )
            d_h = r_h.json()
            assert d_h["action_plan"] is None
            assert d_h["diagnostics"]["intent"] == "conversation"
            sys_prompt_h = local_mock.calls[-1][0]["content"]
            assert "do NOT ask about 'projects'" in sys_prompt_h

            # --- Scenario I: Multi-step instruction + browser follow-up continuity ---
            r_i1 = await client.post(
                "/api/chat",
                headers=headers,
                json={
                    "conversation_id": conv_id,
                    "message": "Open Notepad and open Calculator.",
                },
            )
            d_i1 = r_i1.json()
            assert d_i1["action_plan"]["intent"] == "multi_step"
            assert d_i1["action_plan"]["steps"] == [
                {"action": "open_application", "arguments": {"application": "Notepad"}},
                {"action": "open_application", "arguments": {"application": "Calculator"}},
            ]

            await client.post(
                "/api/chat",
                headers=headers,
                json={"conversation_id": conv_id, "message": "Open Edge."},
            )
            await client.post(
                f"/api/conversations/{conv_id}/action-feedback",
                json={
                    "intent": "open_application",
                    "steps": [
                        {
                            "action": "open_application",
                            "arguments": {"application": "Microsoft Edge"},
                            "status": "executed",
                            "detail": "Launched Microsoft Edge.",
                            "launched_name": "Microsoft Edge",
                        }
                    ],
                },
            )
            r_i2 = await client.post(
                "/api/chat",
                headers=headers,
                json={"conversation_id": conv_id, "message": "Search for Laravel tutorials."},
            )
            d_i2 = r_i2.json()
            assert d_i2["action_plan"]["intent"] == "follow_up"
            assert d_i2["action_plan"]["steps"] == [
                {
                    "action": "search_web",
                    "arguments": {"query": "Laravel tutorials", "engine": "google"},
                }
            ]

            # --- Scenario J: User corrects an earlier instruction ---
            r_j1 = await client.post(
                "/api/chat",
                headers=headers,
                json={"conversation_id": conv_id, "message": "Actually, Shape of You instead."},
            )
            d_j1 = r_j1.json()
            assert d_j1["action_plan"]["intent"] == "correction"
            assert d_j1["action_plan"]["steps"] == [
                {
                    "action": "search_web",
                    "arguments": {"query": "Shape of You", "engine": "youtube"},
                }
            ]
            assert d_j1["working_state"]["last_media_query"] == "Shape of You"

            r_j2 = await client.post(
                "/api/chat",
                headers=headers,
                json={"conversation_id": conv_id, "message": "Wait, open Calculator instead."},
            )
            d_j2 = r_j2.json()
            assert d_j2["action_plan"]["intent"] == "correction"
            assert d_j2["action_plan"]["steps"] == [
                {"action": "open_application", "arguments": {"application": "Calculator"}}
            ]

    asyncio.run(scenario())


def test_scenario_g_mid_conversation_switch_from_gemini_quota_to_local_ai(
    tmp_path: Path,
) -> None:
    """
    Scenario G: Start a conversation on Gemini, hit a 429 quota error on turn 2,
    switch mid-conversation to Local AI, resend turn 2 without duplicating the user
    message in SQLite, and verify full context & distinct per-message diagnostics.
    """
    gemini_mock = RecordingProvider(
        "gemini",
        "gemini-2.5-flash",
        reply_fn=lambda msgs: "[emotion:playful] Nice to meet you, Chela!",
    )
    local_mock = RecordingProvider(
        "local_embedded",
        "Qwen 2.5 1.5B Instruct",
        reply_fn=lambda msgs: "[emotion:happy] Still right here with you, Chela!",
    )

    async def scenario() -> None:
        async with _build_app_with_switchable_providers(
            tmp_path,
            {"gemini": gemini_mock, "local_embedded": local_mock},
        ) as client:
            # Configure Gemini active
            await client.patch(
                "/api/settings",
                json={"provider": {"provider": "gemini", "gemini_model": "gemini-2.5-flash"}},
            )

            # Turn 1 on Gemini succeeds
            r1 = await client.post(
                "/api/chat",
                json={"message": "My name is Chelaka, call me Chela."},
            )
            assert r1.status_code == 200
            d1 = r1.json()
            conv_id = d1["conversation_id"]
            assert d1["diagnostics"]["provider"] == "gemini"
            assert d1["diagnostics"]["model"] == "gemini-2.5-flash"

            # Turn 2 hits Gemini 429 quota error
            gemini_mock.fail_error = LLMProviderError(
                "Gemini quota reached.", error_code="rate_limit", status_code=429
            )
            r2_fail = await client.post(
                "/api/chat",
                json={"conversation_id": conv_id, "message": "What should we build today?"},
            )
            assert r2_fail.status_code == 429
            assert r2_fail.headers.get("X-Aira-Fallback-Local") == "true"

            # User explicitly switches to Local AI and continues the same turn
            await client.patch(
                "/api/settings",
                json={"provider": {"provider": "local_embedded"}},
            )
            r2_local = await client.post(
                "/api/chat",
                headers={"X-Aira-Local-Model": "Qwen 2.5 1.5B Instruct"},
                json={"conversation_id": conv_id, "message": "What should we build today?"},
            )
            assert r2_local.status_code == 200
            d2 = r2_local.json()
            assert d2["diagnostics"]["provider"] == "local_embedded"
            assert d2["diagnostics"]["model"] == "Qwen 2.5 1.5B Instruct"

            # Verify Local AI received full conversation context + nickname AND zero duplicate user turns
            conv_detail = (await client.get(f"/api/conversations/{conv_id}")).json()
            user_msgs = [m["content"] for m in conv_detail["messages"] if m["role"] == "user"]
            assert user_msgs == [
                "My name is Chelaka, call me Chela.",
                "What should we build today?",
            ]
            assistant_msgs = [m for m in conv_detail["messages"] if m["role"] == "assistant"]
            assert assistant_msgs[0]["provider"] == "gemini"
            assert assistant_msgs[1]["provider"] == "local_embedded"
            assert "Chela" in local_mock.calls[-1][0]["content"]

    asyncio.run(scenario())
