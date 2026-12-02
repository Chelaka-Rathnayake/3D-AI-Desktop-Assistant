from __future__ import annotations

import json
import re
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .config import BackendConfig, get_external_api_key
from .privacy import check_memory_privacy
from .schemas import (
    AppSettings,
    AppSettingsPatch,
    ChatMessageModel,
    ConversationSummary,
    ConversationWorkingState,
    EmotionalStateModel,
    EmotionName,
    IntentType,
    MemoryCategory,
    MemoryRecord,
    PersonalityConfig,
    ProviderKind,
    ProviderSettings,
)

_STOPWORDS = {
    "the", "and", "for", "that", "this", "with", "you", "your", "are", "was",
    "have", "from", "what", "when", "where", "about", "into", "just", "like",
    "can", "will", "would", "could", "should", "they", "them", "been", "being",
    "there", "here", "some", "more", "very", "also", "then", "than", "only",
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _tokenize(text: str) -> set[str]:
    words = re.findall(r"[a-zA-Z0-9_+#.-]{3,}", text.lower())
    return {w for w in words if w not in _STOPWORDS}


class AiraDatabase:
    """Thread-safe lightweight SQLite storage for conversations, approved memories, settings, and mood."""

    def __init__(self, db_path: Path, config: BackendConfig) -> None:
        self.db_path = db_path
        self.config = config
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS conversations (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    summary TEXT NOT NULL DEFAULT '',
                    working_state_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    conversation_id TEXT NOT NULL,
                    role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
                    content TEXT NOT NULL,
                    emotion TEXT,
                    provider TEXT,
                    model TEXT,
                    intent TEXT,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_messages_conv_id
                    ON messages(conversation_id, id);

                CREATE TABLE IF NOT EXISTS memories (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    category TEXT NOT NULL CHECK(category IN ('preference', 'fact', 'project', 'summary')),
                    content TEXT NOT NULL,
                    source_conversation_id TEXT,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS app_settings (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS emotional_state (
                    id INTEGER PRIMARY KEY CHECK(id = 1),
                    current_emotion TEXT NOT NULL,
                    intensity REAL NOT NULL,
                    mood_valence REAL NOT NULL,
                    mood_energy REAL NOT NULL,
                    updated_at TEXT NOT NULL
                );
                """
            )

            # Safe idempotent schema migrations for existing user SQLite databases
            conv_cols = {
                row["name"] for row in conn.execute("PRAGMA table_info(conversations)").fetchall()
            }
            if "working_state_json" not in conv_cols:
                conn.execute(
                    "ALTER TABLE conversations ADD COLUMN working_state_json TEXT NOT NULL DEFAULT '{}'"
                )

            msg_cols = {
                row["name"] for row in conn.execute("PRAGMA table_info(messages)").fetchall()
            }
            if "provider" not in msg_cols:
                conn.execute("ALTER TABLE messages ADD COLUMN provider TEXT")
            if "model" not in msg_cols:
                conn.execute("ALTER TABLE messages ADD COLUMN model TEXT")
            if "intent" not in msg_cols:
                conn.execute("ALTER TABLE messages ADD COLUMN intent TEXT")

            now = utc_now_iso()
            conn.execute(
                """
                INSERT OR IGNORE INTO emotional_state
                    (id, current_emotion, intensity, mood_valence, mood_energy, updated_at)
                VALUES (1, 'neutral', 0.35, 0.15, 0.50, ?)
                """,
                (now,),
            )

    # --- Settings ---
    def _get_setting_json(self, key: str) -> Any | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT value_json FROM app_settings WHERE key = ?",
                (key,),
            ).fetchone()
            if not row:
                return None
            try:
                return json.loads(row["value_json"])
            except json.JSONDecodeError:
                return None

    def _set_setting_json(self, key: str, value: Any) -> None:
        now = utc_now_iso()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO app_settings (key, value_json, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET
                    value_json = excluded.value_json,
                    updated_at = excluded.updated_at
                """,
                (key, json.dumps(value), now),
            )

    def get_settings(self) -> AppSettings:
        provider_raw = self._get_setting_json("provider")
        personality_raw = self._get_setting_json("personality")
        memory_enabled_raw = self._get_setting_json("memory_enabled")

        default_provider = ProviderSettings(
            provider="local_embedded",
            embedded_llama_url=self.config.default_embedded_llama_url,
            ollama_base_url=self.config.default_ollama_url,
            ollama_model=self.config.default_ollama_model,
            external_base_url=self.config.default_external_base_url,
            external_model=self.config.default_external_model,
        )

        provider = (
            ProviderSettings.model_validate(provider_raw)
            if isinstance(provider_raw, dict)
            else default_provider
        )
        personality = (
            PersonalityConfig.model_validate(personality_raw)
            if isinstance(personality_raw, dict)
            else PersonalityConfig()
        )
        memory_enabled = (
            bool(memory_enabled_raw)
            if isinstance(memory_enabled_raw, bool)
            else True
        )

        return AppSettings(
            provider=provider,
            personality=personality,
            memory_enabled=memory_enabled,
            external_api_key_configured=bool(get_external_api_key()),
        )

    def update_settings(self, patch: AppSettingsPatch) -> AppSettings:
        if patch.provider is not None:
            self._set_setting_json("provider", patch.provider.model_dump())
        if patch.personality is not None:
            self._set_setting_json("personality", patch.personality.model_dump())
        if patch.memory_enabled is not None:
            self._set_setting_json("memory_enabled", bool(patch.memory_enabled))
        return self.get_settings()

    def set_memory_enabled(self, enabled: bool) -> AppSettings:
        self._set_setting_json("memory_enabled", bool(enabled))
        return self.get_settings()

    # --- Emotional State ---
    def get_emotional_state(self) -> EmotionalStateModel:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM emotional_state WHERE id = 1").fetchone()
            if not row:
                return EmotionalStateModel(updated_at=utc_now_iso())
            return EmotionalStateModel(
                current_emotion=row["current_emotion"],
                intensity=float(row["intensity"]),
                mood_valence=float(row["mood_valence"]),
                mood_energy=float(row["mood_energy"]),
                updated_at=row["updated_at"],
            )

    def save_emotional_state(self, state: EmotionalStateModel) -> EmotionalStateModel:
        now = utc_now_iso()
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE emotional_state
                SET current_emotion = ?, intensity = ?, mood_valence = ?, mood_energy = ?, updated_at = ?
                WHERE id = 1
                """,
                (
                    state.current_emotion,
                    state.intensity,
                    state.mood_valence,
                    state.mood_energy,
                    now,
                ),
            )
        return state.model_copy(update={"updated_at": now})

    # --- Conversations & Messages ---
    def create_conversation(self, title: str = "New Conversation") -> ConversationSummary:
        conv_id = f"conv_{uuid.uuid4().hex[:10]}"
        now = utc_now_iso()
        clean_title = (title or "New Conversation").strip()[:120] or "New Conversation"

        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO conversations (id, title, summary, created_at, updated_at)
                VALUES (?, ?, '', ?, ?)
                """,
                (conv_id, clean_title, now, now),
            )

        return ConversationSummary(
            id=conv_id,
            title=clean_title,
            summary="",
            message_count=0,
            created_at=now,
            updated_at=now,
        )

    def list_conversations(self, limit: int = 40) -> list[ConversationSummary]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT c.id, c.title, c.summary, c.created_at, c.updated_at,
                       COUNT(m.id) AS message_count
                FROM conversations c
                LEFT JOIN messages m ON m.conversation_id = c.id
                GROUP BY c.id
                ORDER BY c.updated_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()

        return [
            ConversationSummary(
                id=r["id"],
                title=r["title"],
                summary=r["summary"],
                message_count=int(r["message_count"]),
                created_at=r["created_at"],
                updated_at=r["updated_at"],
            )
            for r in rows
        ]

    def get_conversation(self, conversation_id: str) -> ConversationSummary | None:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT c.id, c.title, c.summary, c.created_at, c.updated_at,
                       COUNT(m.id) AS message_count
                FROM conversations c
                LEFT JOIN messages m ON m.conversation_id = c.id
                WHERE c.id = ?
                GROUP BY c.id
                """,
                (conversation_id,),
            ).fetchone()

        if not row:
            return None

        return ConversationSummary(
            id=row["id"],
            title=row["title"],
            summary=row["summary"],
            message_count=int(row["message_count"]),
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    def get_messages(self, conversation_id: str, limit: int = 80) -> list[ChatMessageModel]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, conversation_id, role, content, emotion, provider, model, intent, created_at
                FROM (
                    SELECT id, conversation_id, role, content, emotion, provider, model, intent, created_at
                    FROM messages
                    WHERE conversation_id = ?
                    ORDER BY id DESC
                    LIMIT ?
                )
                ORDER BY id ASC
                """,
                (conversation_id, limit),
            ).fetchall()

        return [
            ChatMessageModel(
                id=int(r["id"]),
                conversation_id=r["conversation_id"],
                role=r["role"],
                content=r["content"],
                emotion=r["emotion"],
                provider=r["provider"],
                model=r["model"],
                intent=r["intent"],
                created_at=r["created_at"],
            )
            for r in rows
        ]

    def get_working_state(self, conversation_id: str) -> ConversationWorkingState:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT working_state_json FROM conversations WHERE id = ?",
                (conversation_id,),
            ).fetchone()
        if not row or not row["working_state_json"]:
            return ConversationWorkingState()
        try:
            raw = json.loads(row["working_state_json"])
            return ConversationWorkingState.model_validate(raw) if isinstance(raw, dict) else ConversationWorkingState()
        except Exception:
            return ConversationWorkingState()

    def save_working_state(
        self,
        conversation_id: str,
        state: ConversationWorkingState,
    ) -> ConversationWorkingState:
        now = utc_now_iso()
        with self._connect() as conn:
            conn.execute(
                "UPDATE conversations SET working_state_json = ?, updated_at = ? WHERE id = ?",
                (json.dumps(state.model_dump()), now, conversation_id),
            )
        return state

    def add_message(
        self,
        conversation_id: str,
        role: str,
        content: str,
        emotion: EmotionName | None = None,
        provider: ProviderKind | None = None,
        model: str | None = None,
        intent: IntentType | None = None,
    ) -> ChatMessageModel:
        now = utc_now_iso()
        with self._connect() as conn:
            # Prevent duplicate consecutive identical user turns when retrying after a failed cloud quota error
            if role == "user":
                last_row = conn.execute(
                    """
                    SELECT id, conversation_id, role, content, emotion, provider, model, intent, created_at
                    FROM messages
                    WHERE conversation_id = ?
                    ORDER BY id DESC
                    LIMIT 1
                    """,
                    (conversation_id,),
                ).fetchone()
                if (
                    last_row
                    and last_row["role"] == "user"
                    and str(last_row["content"]).strip() == content.strip()
                ):
                    return ChatMessageModel(
                        id=int(last_row["id"]),
                        conversation_id=last_row["conversation_id"],
                        role="user",
                        content=last_row["content"],
                        emotion=last_row["emotion"],
                        provider=last_row["provider"],
                        model=last_row["model"],
                        intent=last_row["intent"],
                        created_at=last_row["created_at"],
                    )

            cur = conn.execute(
                """
                INSERT INTO messages (conversation_id, role, content, emotion, provider, model, intent, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (conversation_id, role, content, emotion, provider, model, intent, now),
            )
            msg_id = int(cur.lastrowid or 0)

            # Auto-name untitled conversations from the user's first message
            if role == "user":
                conv = conn.execute(
                    "SELECT title FROM conversations WHERE id = ?",
                    (conversation_id,),
                ).fetchone()
                if conv and conv["title"] == "New Conversation":
                    auto_title = content.strip().splitlines()[0][:54]
                    if len(content.strip()) > 54:
                        auto_title += "..."
                    conn.execute(
                        "UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?",
                        (auto_title or "New Conversation", now, conversation_id),
                    )
                else:
                    conn.execute(
                        "UPDATE conversations SET updated_at = ? WHERE id = ?",
                        (now, conversation_id),
                    )
            else:
                conn.execute(
                    "UPDATE conversations SET updated_at = ? WHERE id = ?",
                    (now, conversation_id),
                )

        return ChatMessageModel(
            id=msg_id,
            conversation_id=conversation_id,
            role=role,  # type: ignore[arg-type]
            content=content,
            emotion=emotion,
            provider=provider,
            model=model,
            intent=intent,
            created_at=now,
        )

    def update_conversation_summary(self, conversation_id: str, summary: str) -> None:
        now = utc_now_iso()
        clean = summary.strip()[:400]
        with self._connect() as conn:
            conn.execute(
                "UPDATE conversations SET summary = ?, updated_at = ? WHERE id = ?",
                (clean, now, conversation_id),
            )

    def clear_conversation(self, conversation_id: str) -> bool:
        now = utc_now_iso()
        with self._connect() as conn:
            cur = conn.execute(
                "SELECT id FROM conversations WHERE id = ?",
                (conversation_id,),
            ).fetchone()
            if not cur:
                return False
            conn.execute("DELETE FROM messages WHERE conversation_id = ?", (conversation_id,))
            conn.execute(
                "UPDATE conversations SET summary = '', working_state_json = '{}', updated_at = ? WHERE id = ?",
                (now, conversation_id),
            )
            return True

    def delete_conversation(self, conversation_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))
            return cur.rowcount > 0

    # --- Long-Term Approved Memories ---
    def add_memory(
        self,
        category: MemoryCategory,
        content: str,
        source_conversation_id: str | None = None,
    ) -> MemoryRecord:
        check = check_memory_privacy(content)
        if not check.allowed:
            raise ValueError(check.reason or "Memory rejected by privacy filter.")

        clean_content = content.strip()
        now = utc_now_iso()

        with self._connect() as conn:
            # Avoid exact duplicate memories
            existing = conn.execute(
                "SELECT id, category, content, source_conversation_id, created_at FROM memories WHERE LOWER(content) = LOWER(?)",
                (clean_content,),
            ).fetchone()
            if existing:
                return MemoryRecord(
                    id=int(existing["id"]),
                    category=existing["category"],
                    content=existing["content"],
                    source_conversation_id=existing["source_conversation_id"],
                    created_at=existing["created_at"],
                )

            cur = conn.execute(
                """
                INSERT INTO memories (category, content, source_conversation_id, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (category, clean_content, source_conversation_id, now),
            )
            mem_id = int(cur.lastrowid or 0)

        return MemoryRecord(
            id=mem_id,
            category=category,
            content=clean_content,
            source_conversation_id=source_conversation_id,
            created_at=now,
        )

    def list_memories(self) -> list[MemoryRecord]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, category, content, source_conversation_id, created_at
                FROM memories
                ORDER BY id DESC
                """
            ).fetchall()

        return [
            MemoryRecord(
                id=int(r["id"]),
                category=r["category"],
                content=r["content"],
                source_conversation_id=r["source_conversation_id"],
                created_at=r["created_at"],
            )
            for r in rows
        ]

    def delete_memory(self, memory_id: int) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
            return cur.rowcount > 0

    def clear_memories(self) -> int:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM memories")
            return cur.rowcount

    def retrieve_relevant_memories(self, query: str, limit: int = 6) -> list[MemoryRecord]:
        """
        Lightweight keyword-overlap + category + recency scoring over user-approved memories.
        Keeps context compact for fast local CPU inference on modest hardware.
        """
        all_memories = self.list_memories()
        if not all_memories:
            return []

        query_tokens = _tokenize(query)
        scored: list[tuple[float, MemoryRecord]] = []
        identity_re = re.compile(
            r"\b(?:my name is|call me|nickname|prefer to be called|i am called)\b",
            re.IGNORECASE,
        )

        total = len(all_memories)
        for idx, mem in enumerate(all_memories):
            mem_tokens = _tokenize(mem.content)
            overlap = len(query_tokens & mem_tokens)
            recency_bonus = (total - idx) / max(1, total) * 0.35
            category_bonus = 0.25 if mem.category in ("preference", "project") else 0.1
            identity_bonus = 3.0 if identity_re.search(mem.content) else 0.0
            score = overlap * 2.0 + recency_bonus + category_bonus + identity_bonus
            scored.append((score, mem))

        scored.sort(key=lambda pair: pair[0], reverse=True)
        return [mem for _, mem in scored[:limit]]
