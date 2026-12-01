from __future__ import annotations

import json
import re
from collections.abc import AsyncIterator, Callable
import inspect

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from .config import BackendConfig, load_backend_config
from .database import AiraDatabase
from .emotions import (
    blend_emotional_state,
    extract_emotion_and_clean_reply,
    map_emotion_to_companion,
)
from .personality import (
    build_conversation_summary,
    build_desktop_bubble_text,
    build_system_prompt,
)
from .privacy import detect_memory_candidate
from .providers.base import LLMMessage, LLMProvider, LLMProviderError
from .providers.registry import create_provider
from .tools import default_action_reply, extract_tool_call_and_clean_reply
from .schemas import (
    AppSettings,
    AppSettingsPatch,
    ChatRequest,
    ChatResponse,
    ConversationCreateRequest,
    ConversationDetail,
    ConversationSummary,
    DesktopReactRequest,
    DesktopReactResponse,
    EmotionalStateModel,
    EmotionalStatePatch,
    HealthResponse,
    MemoryCreateRequest,
    MemoryRecord,
    MemorySettingsPatch,
    MemorySuggestion,
    ProviderHealth,
    ProviderKind,
    ProviderModelsResponse,
    ProviderSettings,
    ProviderTestRequest,
)

ProviderFactory = Callable[..., LLMProvider]
_EXTERNAL_PROVIDERS: set[str] = {"openai", "gemini", "anthropic", "openai_compatible"}
_PREFIX_TAG_PARTIAL_RE = re.compile(r"^\s*\[emotion:[a-zA-Z]*$")
_PREFIX_TAG_COMPLETE_RE = re.compile(r"^\s*\[emotion:\s*([a-zA-Z]+)\s*\]\s*", re.IGNORECASE)


def create_app(
    config: BackendConfig | None = None,
    provider_factory: ProviderFactory | None = None,
) -> FastAPI:
    cfg = config or load_backend_config()
    db = AiraDatabase(cfg.db_path, cfg)
    make_provider = provider_factory or create_provider

    app = FastAPI(
        title="Aira Local AI Brain API",
        version="0.3.0",
        description="Local-only FastAPI backend for Aira's AI brain, personality, emotional state, and SQLite memory.",
    )

    # Restrict CORS strictly to local development origins
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://127.0.0.1:5173",
            "http://localhost:5173",
            "null",
        ],
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Content-Type"],
    )

    def _build_llm_messages(
        conversation_id: str,
        user_text: str,
    ) -> tuple[list[LLMMessage], int, AppSettings, EmotionalStateModel]:
        settings = db.get_settings()
        emotional_state = db.get_emotional_state()
        conv = db.get_conversation(conversation_id)
        conv_summary = conv.summary if conv else ""

        memories = (
            db.retrieve_relevant_memories(user_text, limit=5)
            if settings.memory_enabled
            else []
        )

        system_prompt = build_system_prompt(
            personality=settings.personality,
            emotional_state=emotional_state,
            memories=memories,
            conversation_summary=conv_summary,
        )

        # Keep recent context compact (last 12 turns) for responsive CPU inference on modest laptops
        history = db.get_messages(conversation_id, limit=12)
        llm_messages: list[LLMMessage] = [{"role": "system", "content": system_prompt}]
        for msg in history:
            llm_messages.append({"role": msg.role, "content": msg.content})

        return llm_messages, len(memories), settings, emotional_state

    def _ensure_conversation(conversation_id: str | None) -> str:
        if conversation_id:
            existing = db.get_conversation(conversation_id)
            if existing:
                return existing.id
        created = db.create_conversation()
        return created.id

    def _finalize_reply(
        conversation_id: str,
        user_message: str,
        raw_reply: str,
        memories_used: int,
        memory_enabled: bool,
    ) -> ChatResponse:
        prev_emotion = db.get_emotional_state()
        reply_without_tool, proposed_action = extract_tool_call_and_clean_reply(
            raw_reply=raw_reply,
            user_message=user_message,
        )
        detected_emotion, clean_reply = extract_emotion_and_clean_reply(
            raw_reply=reply_without_tool,
            user_message=user_message,
            fallback_emotion=prev_emotion.current_emotion,
        )
        if not clean_reply:
            if proposed_action is not None:
                clean_reply = default_action_reply(proposed_action)
            else:
                clean_reply = "Hmm, my thoughts buffered for a second there. Try asking me again?"

        next_emotion = blend_emotional_state(prev_emotion, detected_emotion)
        saved_emotion = db.save_emotional_state(next_emotion)

        db.add_message(
            conversation_id=conversation_id,
            role="assistant",
            content=clean_reply,
            emotion=saved_emotion.current_emotion,
        )

        # Refresh compact deterministic conversation summary periodically
        recent = db.get_messages(conversation_id, limit=16)
        if len(recent) >= 4:
            summary = build_conversation_summary([(m.role, m.content) for m in recent])
            if summary:
                db.update_conversation_summary(conversation_id, summary)

        suggestion: MemorySuggestion | None = None
        if memory_enabled:
            candidate = detect_memory_candidate(user_message)
            if candidate:
                cat, snippet = candidate
                suggestion = MemorySuggestion(
                    category=cat,  # type: ignore[arg-type]
                    content=snippet,
                )

        companion_state, companion_expression = map_emotion_to_companion(
            saved_emotion.current_emotion
        )

        return ChatResponse(
            conversation_id=conversation_id,
            reply=clean_reply,
            bubble_text=build_desktop_bubble_text(clean_reply),
            emotion=saved_emotion.current_emotion,
            companion_state=companion_state,
            companion_expression=companion_expression,
            emotional_state=saved_emotion,
            memory_suggestion=suggestion,
            memories_used=memories_used,
            proposed_action=proposed_action,
        )

    def _instantiate_provider(
        settings: ProviderSettings,
        timeout_sec: float,
        api_key: str | None = None,
        provider_override: ProviderKind | None = None,
        model_override: str | None = None,
        base_url_override: str | None = None,
    ) -> LLMProvider:
        # Support both full registry signature and simple 2-arg mock factories in unit tests
        sig = inspect.signature(make_provider)
        if len(sig.parameters) <= 2:
            return make_provider(settings, timeout_sec)
        return make_provider(
            settings,
            timeout_sec=timeout_sec,
            api_key=api_key,
            provider_override=provider_override,
            model_override=model_override,
            base_url_override=base_url_override,
        )

    # --- Health & Provider Status ---
    @app.get("/api/health", response_model=HealthResponse)
    async def get_health(
        x_aira_provider_key: str | None = Header(default=None, alias="X-Aira-Provider-Key"),
    ) -> HealthResponse:
        settings = db.get_settings()
        provider = _instantiate_provider(
            settings.provider,
            cfg.request_timeout_sec,
            api_key=x_aira_provider_key,
        )
        provider_health = await provider.check_health()
        return HealthResponse(
            status="ok",
            provider_health=provider_health,
            emotional_state=db.get_emotional_state(),
            memory_enabled=settings.memory_enabled,
        )

    @app.post("/api/providers/test", response_model=ProviderHealth)
    async def test_provider_connection(
        req: ProviderTestRequest,
        x_aira_provider_key: str | None = Header(default=None, alias="X-Aira-Provider-Key"),
    ) -> ProviderHealth:
        settings = db.get_settings()
        provider = _instantiate_provider(
            settings.provider,
            12.0,
            api_key=x_aira_provider_key,
            provider_override=req.provider,
            model_override=req.model,
            base_url_override=req.base_url,
        )
        return await provider.test_connection()

    @app.post("/api/providers/models", response_model=ProviderModelsResponse)
    async def fetch_provider_models(
        req: ProviderTestRequest,
        x_aira_provider_key: str | None = Header(default=None, alias="X-Aira-Provider-Key"),
    ) -> ProviderModelsResponse:
        settings = db.get_settings()
        provider = _instantiate_provider(
            settings.provider,
            12.0,
            api_key=x_aira_provider_key,
            provider_override=req.provider,
            model_override=req.model,
            base_url_override=req.base_url,
        )
        health = await provider.check_health()
        return ProviderModelsResponse(
            provider=req.provider,
            ok=len(health.available_models) > 0,
            models=health.available_models,
            detail=health.detail,
            error_code=None if health.available_models else health.error_code,
        )

    # --- Settings & Personality ---
    @app.get("/api/settings", response_model=AppSettings)
    def get_settings() -> AppSettings:
        return db.get_settings()

    @app.patch("/api/settings", response_model=AppSettings)
    def patch_settings(patch: AppSettingsPatch) -> AppSettings:
        return db.update_settings(patch)

    # --- Emotional State ---
    @app.get("/api/emotion", response_model=EmotionalStateModel)
    def get_emotion() -> EmotionalStateModel:
        return db.get_emotional_state()

    @app.patch("/api/emotion", response_model=EmotionalStateModel)
    def patch_emotion(patch: EmotionalStatePatch) -> EmotionalStateModel:
        current = db.get_emotional_state()
        target = patch.current_emotion or current.current_emotion
        updated = blend_emotional_state(current, target, blend_alpha=1.0)
        if patch.intensity is not None:
            updated = updated.model_copy(update={"intensity": patch.intensity})
        return db.save_emotional_state(updated)

    # --- Conversations ---
    @app.get("/api/conversations", response_model=list[ConversationSummary])
    def list_conversations() -> list[ConversationSummary]:
        return db.list_conversations()

    @app.post("/api/conversations", response_model=ConversationSummary)
    def create_conversation(req: ConversationCreateRequest) -> ConversationSummary:
        return db.create_conversation(req.title)

    @app.get("/api/conversations/{conversation_id}", response_model=ConversationDetail)
    def get_conversation_detail(conversation_id: str) -> ConversationDetail:
        conv = db.get_conversation(conversation_id)
        if not conv:
            raise HTTPException(status_code=404, detail="Conversation not found.")
        messages = db.get_messages(conversation_id)
        return ConversationDetail(conversation=conv, messages=messages)

    @app.post("/api/conversations/{conversation_id}/clear")
    def clear_conversation(conversation_id: str) -> dict[str, bool]:
        ok = db.clear_conversation(conversation_id)
        if not ok:
            raise HTTPException(status_code=404, detail="Conversation not found.")
        return {"cleared": True}

    @app.delete("/api/conversations/{conversation_id}")
    def delete_conversation(conversation_id: str) -> dict[str, bool]:
        ok = db.delete_conversation(conversation_id)
        if not ok:
            raise HTTPException(status_code=404, detail="Conversation not found.")
        return {"deleted": True}

    # --- Long-Term User-Approved Memories ---
    @app.get("/api/memories", response_model=list[MemoryRecord])
    def list_memories() -> list[MemoryRecord]:
        return db.list_memories()

    @app.post("/api/memories", response_model=MemoryRecord)
    def create_memory(req: MemoryCreateRequest) -> MemoryRecord:
        try:
            return db.add_memory(
                category=req.category,
                content=req.content,
                source_conversation_id=req.source_conversation_id,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.delete("/api/memories/{memory_id}")
    def delete_memory(memory_id: int) -> dict[str, bool]:
        ok = db.delete_memory(memory_id)
        if not ok:
            raise HTTPException(status_code=404, detail="Memory not found.")
        return {"deleted": True}

    @app.delete("/api/memories")
    def clear_memories() -> dict[str, int]:
        deleted = db.clear_memories()
        return {"deleted_count": deleted}

    @app.patch("/api/memories/settings", response_model=AppSettings)
    def update_memory_settings(req: MemorySettingsPatch) -> AppSettings:
        return db.set_memory_enabled(req.memory_enabled)

    # --- Chat (Non-Streaming & SSE Streaming) ---
    @app.post("/api/chat", response_model=ChatResponse)
    async def chat_once(
        req: ChatRequest,
        x_aira_provider_key: str | None = Header(default=None, alias="X-Aira-Provider-Key"),
    ) -> ChatResponse:
        user_text = req.message.strip()
        if not user_text:
            raise HTTPException(status_code=400, detail="Message cannot be empty.")

        conv_id = _ensure_conversation(req.conversation_id)
        db.add_message(conv_id, "user", user_text)

        llm_messages, memories_used, settings, _ = _build_llm_messages(conv_id, user_text)
        provider = _instantiate_provider(
            settings.provider,
            cfg.request_timeout_sec,
            api_key=x_aira_provider_key,
        )

        try:
            raw_reply = await provider.generate(
                messages=llm_messages,
                temperature=settings.provider.temperature,
            )
        except LLMProviderError as exc:
            raise HTTPException(
                status_code=exc.status_code if exc.status_code in (401, 402, 404, 429, 502, 503, 504) else 503,
                detail=str(exc),
                headers={
                    "X-Aira-Error-Code": exc.error_code,
                    "X-Aira-Fallback-Local": "true" if settings.provider.provider in _EXTERNAL_PROVIDERS else "false",
                },
            ) from exc

        return _finalize_reply(
            conversation_id=conv_id,
            user_message=user_text,
            raw_reply=raw_reply,
            memories_used=memories_used,
            memory_enabled=settings.memory_enabled,
        )

    @app.post("/api/chat/stream")
    async def chat_stream(
        req: ChatRequest,
        x_aira_provider_key: str | None = Header(default=None, alias="X-Aira-Provider-Key"),
    ) -> StreamingResponse:
        user_text = req.message.strip()
        if not user_text:
            raise HTTPException(status_code=400, detail="Message cannot be empty.")

        conv_id = _ensure_conversation(req.conversation_id)
        db.add_message(conv_id, "user", user_text)

        llm_messages, memories_used, settings, _ = _build_llm_messages(conv_id, user_text)
        provider = _instantiate_provider(
            settings.provider,
            cfg.request_timeout_sec,
            api_key=x_aira_provider_key,
        )
        can_fallback_local = settings.provider.provider in _EXTERNAL_PROVIDERS

        def _sse(event: str, payload: dict[str, object]) -> str:
            return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"

        async def event_generator() -> AsyncIterator[str]:
            yield _sse("meta", {"conversation_id": conv_id, "memories_used": memories_used})

            raw_parts: list[str] = []
            buffer = ""
            tag_resolved = False
            tail_buffer = ""
            in_tool_tag = False
            tool_marker = "[tool:"

            def _split_tool_stream(chunk: str) -> tuple[str, str, bool]:
                """Splits out any [tool:... suffix so raw tool JSON never streams into chat."""
                if not chunk:
                    return "", "", False
                lower = chunk.lower()
                idx = lower.find(tool_marker)
                if idx != -1:
                    return chunk[:idx], "", True
                # Hold up to len(tool_marker)-1 trailing chars if they match a prefix of '[tool:'
                max_hold = min(len(tool_marker) - 1, len(chunk))
                for hold in range(max_hold, 0, -1):
                    if tool_marker.startswith(lower[-hold:]):
                        return chunk[:-hold], chunk[-hold:], False
                return chunk, "", False

            try:
                async for token in provider.stream(
                    messages=llm_messages,
                    temperature=settings.provider.temperature,
                ):
                    raw_parts.append(token)
                    if in_tool_tag:
                        continue

                    emit_candidate = ""
                    if not tag_resolved:
                        buffer += token
                        match = _PREFIX_TAG_COMPLETE_RE.match(buffer)
                        if match:
                            tag_resolved = True
                            emit_candidate = buffer[match.end():]
                            buffer = ""
                        elif len(buffer) > 26 or (
                            not buffer.lstrip().startswith("[")
                            and not _PREFIX_TAG_PARTIAL_RE.match(buffer)
                        ):
                            tag_resolved = True
                            emit_candidate = buffer
                            buffer = ""
                    else:
                        emit_candidate = token

                    if emit_candidate:
                        safe_out, tail_buffer, found_tool = _split_tool_stream(
                            tail_buffer + emit_candidate
                        )
                        if found_tool:
                            in_tool_tag = True
                        if safe_out:
                            yield _sse("token", {"text": safe_out})

                # Flush any remaining buffered prefix/tail if stream ended cleanly without [tool:
                if not in_tool_tag:
                    remaining = ""
                    if not tag_resolved and buffer:
                        remaining += _PREFIX_TAG_COMPLETE_RE.sub("", buffer)
                    if tail_buffer:
                        remaining += tail_buffer
                    if remaining:
                        safe_out, _, _ = _split_tool_stream(remaining)
                        if safe_out:
                            yield _sse("token", {"text": safe_out})

                result = _finalize_reply(
                    conversation_id=conv_id,
                    user_message=user_text,
                    raw_reply="".join(raw_parts),
                    memories_used=memories_used,
                    memory_enabled=settings.memory_enabled,
                )
                yield _sse("done", result.model_dump())
            except LLMProviderError as exc:
                yield _sse(
                    "error",
                    {
                        "detail": str(exc),
                        "error_code": exc.error_code,
                        "can_fallback_to_local": can_fallback_local,
                    },
                )
            except Exception as exc:
                yield _sse(
                    "error",
                    {
                        "detail": f"Unexpected streaming error: {type(exc).__name__}",
                        "error_code": "unknown",
                        "can_fallback_to_local": can_fallback_local,
                    },
                )

        return StreamingResponse(
            event_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    # --- Lightweight Desktop Click Reaction ---
    @app.post("/api/react", response_model=DesktopReactResponse)
    async def desktop_react(
        req: DesktopReactRequest,
        x_aira_provider_key: str | None = Header(default=None, alias="X-Aira-Provider-Key"),
    ) -> DesktopReactResponse:
        settings = db.get_settings()
        prev_emotion = db.get_emotional_state()
        provider = _instantiate_provider(
            settings.provider,
            10.0,
            api_key=x_aira_provider_key,
        )

        trigger_prompt = {
            "click": "The user just clicked on you on their desktop. Reply with ONE short witty sentence (under 18 words).",
            "rapid_poke": (
                f"The user has poked you {req.click_count} times in a row on their desktop! "
                "Reply with ONE short, playfully annoyed or sarcastic sentence (under 18 words)."
            ),
            "greeting": "You just appeared on the user's desktop. Say ONE short lively greeting (under 18 words).",
            "return_from_hide": "The user just brought you back from the system tray. Say ONE short playful remark (under 16 words).",
        }[req.trigger]

        system_prompt = build_system_prompt(
            personality=settings.personality,
            emotional_state=prev_emotion,
            memories=[],
        )

        try:
            raw = await provider.generate(
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": trigger_prompt},
                ],
                temperature=min(1.0, settings.provider.temperature + 0.1),
            )
            detected, cleaned = extract_emotion_and_clean_reply(
                raw,
                trigger_prompt,
                "annoyed" if req.trigger == "rapid_poke" else "playful",
            )
            next_emotion = blend_emotional_state(prev_emotion, detected, blend_alpha=0.4)
            saved = db.save_emotional_state(next_emotion)
            comp_state, comp_expr = map_emotion_to_companion(saved.current_emotion)
            return DesktopReactResponse(
                text=build_desktop_bubble_text(cleaned, max_len=115),
                emotion=saved.current_emotion,
                companion_state=comp_state,
                companion_expression=comp_expr,
                from_ai=True,
            )
        except LLMProviderError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    return app


app = create_app()
