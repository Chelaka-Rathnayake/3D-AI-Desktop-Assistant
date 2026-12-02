from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from pathlib import Path

import httpx

from app.config import BackendConfig
from app.main import create_app
from app.providers.base import LLMMessage, LLMProvider
from app.schemas import ProviderHealth
from app.tools import (
    detect_explicit_tool_intent,
    extract_tool_call_and_clean_reply,
    parse_and_strip_tool_tag,
)


class ToolMockProvider(LLMProvider):
    def __init__(self, reply: str) -> None:
        self.reply = reply
        self.last_messages: list[LLMMessage] = []

    async def check_health(self) -> ProviderHealth:
        return ProviderHealth(
            ok=True,
            provider="local_embedded",
            model="mock",
            detail="ok",
            available_models=["mock"],
        )

    async def generate(self, messages: list[LLMMessage], temperature: float = 0.75) -> str:
        self.last_messages = messages
        return self.reply

    async def stream(
        self, messages: list[LLMMessage], temperature: float = 0.75
    ) -> AsyncIterator[str]:
        self.last_messages = messages
        # Emit intentionally awkward 5-char chunks to test [tool: boundary buffering
        for i in range(0, len(self.reply), 5):
            yield self.reply[i : i + 5]


def _make_client(tmp_path: Path, reply: str) -> httpx.AsyncClient:
    cfg = BackendConfig(db_path=tmp_path / "tools_test.db")
    provider = ToolMockProvider(reply=reply)
    app = create_app(config=cfg, provider_factory=lambda _s, _t: provider)
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


def test_parse_valid_tool_tags_and_strip_from_reply() -> None:
    raw = (
        '[emotion:playful] Opening Chrome. What are we searching for? '
        '[tool:{"action":"open_application","arguments":{"application":"Chrome"}}]'
    )
    cleaned, proposed = parse_and_strip_tool_tag(raw)
    assert proposed is not None
    assert proposed.action == "open_application"
    assert proposed.arguments == {"application": "Chrome"}
    assert "[tool:" not in cleaned
    assert "Opening Chrome. What are we searching for?" in cleaned


def test_reject_disallowed_shell_or_destructive_actions() -> None:
    for forbidden in ("run_shell", "powershell", "cmd", "delete_file", "execute_python"):
        raw = f'[emotion:neutral] Let me try that. [tool:{{"action":"{forbidden}","arguments":{{"command":"whoami"}}}}]'
        cleaned, proposed = parse_and_strip_tool_tag(raw)
        assert proposed is None
        assert "[tool:" not in cleaned
        assert "whoami" not in cleaned


def test_deterministic_fallback_handles_explicit_commands_and_ignores_questions() -> None:
    a1 = detect_explicit_tool_intent("Aira, open VS Code.")
    assert a1 is not None and a1.action == "open_application"
    assert a1.arguments["application"] == "Visual Studio Code"

    a2 = detect_explicit_tool_intent("open my downloads folder")
    assert a2 is not None and a2.action == "open_folder"
    assert a2.arguments["folder"] == "Downloads"

    a3 = detect_explicit_tool_intent("search google for python fastapi")
    assert a3 is not None and a3.action == "search_web"
    assert a3.arguments["query"] == "python fastapi"

    a4 = detect_explicit_tool_intent("open https://github.com/pixiv/three-vrm")
    assert a4 is not None and a4.action == "open_url"
    assert a4.arguments["url"] == "https://github.com/pixiv/three-vrm"

    a5 = detect_explicit_tool_intent("search files for resume in documents")
    assert a5 is not None and a5.action == "search_files"
    assert a5.arguments["query"] == "resume"
    assert a5.arguments["directory"] == "Documents"

    # Must NOT false-trigger on questions, explanations, or negations
    assert detect_explicit_tool_intent("How do I open a file in Python?") is None
    assert detect_explicit_tool_intent("Do not open Calculator") is None
    assert detect_explicit_tool_intent("What is Google Chrome?") is None
    assert detect_explicit_tool_intent("Hey Aira, how are you today?") is None


def test_extract_fallback_when_small_model_omits_tool_tag() -> None:
    clean, proposed = extract_tool_call_and_clean_reply(
        "[emotion:happy] Sure thing, opening Calculator!",
        "open calculator",
    )
    assert proposed is not None
    assert proposed.action == "open_application"
    assert proposed.arguments["application"].lower() == "calculator"
    assert "Sure thing" in clean


def test_chat_and_stream_return_proposed_action_without_leaking_tool_json(
    tmp_path: Path,
) -> None:
    async def scenario() -> None:
        reply = (
            '[emotion:playful] Opening VS Code—time to write some clean TypeScript! '
            '[tool:{"action":"open_application","arguments":{"application":"Visual Studio Code"}}]'
        )
        async with _make_client(tmp_path, reply) as client:
            # 1. Non-streaming /api/chat
            res = await client.post("/api/chat", json={"message": "Aira, open VS Code."})
            assert res.status_code == 200
            data = res.json()
            assert "[tool:" not in data["reply"]
            assert data["proposed_action"] == {
                "action": "open_application",
                "arguments": {"application": "Visual Studio Code"},
            }

            # 2. Streaming /api/chat/stream
            async with client.stream(
                "POST",
                "/api/chat/stream",
                json={"conversation_id": data["conversation_id"], "message": "Open VS Code"},
            ) as stream_res:
                assert stream_res.status_code == 200
                body = (await stream_res.aread()).decode("utf-8")

            tokens: list[str] = []
            done_payload: dict | None = None
            current_event = ""
            for line in body.splitlines():
                if line.startswith("event:"):
                    current_event = line.split(":", 1)[1].strip()
                elif line.startswith("data:"):
                    payload = json.loads(line.split(":", 1)[1].strip())
                    if current_event == "token":
                        tokens.append(payload["text"])
                    elif current_event == "done":
                        done_payload = payload

            streamed_text = "".join(tokens)
            assert "Opening VS Code" in streamed_text
            assert "[tool:" not in streamed_text
            assert '"open_application"' not in streamed_text
            assert done_payload is not None
            assert done_payload["proposed_action"] == {
                "action": "open_application",
                "arguments": {"application": "Visual Studio Code"},
            }

    asyncio.run(scenario())
