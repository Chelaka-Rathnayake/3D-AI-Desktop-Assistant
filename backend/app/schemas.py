from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field

AllowedToolAction = Literal[
    "open_application",
    "open_folder",
    "open_file",
    "search_files",
    "open_url",
    "search_web",
]

IntentType = Literal[
    "conversation",
    "open_application",
    "file_folder",
    "browser_navigation",
    "web_search",
    "play_media",
    "multi_step",
    "follow_up",
    "clarification",
    "correction",
]


class ProposedToolAction(BaseModel):
    action: AllowedToolAction
    arguments: dict[str, Any] = Field(default_factory=dict)


class ActionPlan(BaseModel):
    intent: IntentType = "conversation"
    steps: list[ProposedToolAction] = Field(default_factory=list)
    needs_clarification: bool = False
    clarification_question: str | None = None
    summary: str = ""


class ConversationWorkingState(BaseModel):
    preferred_user_name: str | None = None
    user_full_name: str | None = None
    pending_intent: str | None = None
    pending_question: str | None = None
    last_opened_app: str | None = None
    last_opened_url: str | None = None
    last_media_query: str | None = None
    last_search_query: str | None = None
    last_action_summary: str | None = None
    last_action_status: str | None = None
    active_topic: str | None = None


class ResponseDiagnostics(BaseModel):
    provider: ProviderKind
    model: str
    intent: IntentType = "conversation"
    context_messages_used: int = 0
    memories_used: int = 0
    latency_ms: int = 0
    plan_steps: int = 0
    planner_source: Literal["llm", "planner", "hybrid", "none"] = "none"


class ActionFeedbackStep(BaseModel):
    action: AllowedToolAction
    arguments: dict[str, Any] = Field(default_factory=dict)
    status: Literal["executed", "pending_confirmation", "denied", "cancelled", "failed"]
    detail: str = ""
    launched_name: str | None = None
    opened_target: str | None = None
    search_hit_count: int | None = None


class ActionFeedbackRequest(BaseModel):
    intent: IntentType = "conversation"
    steps: list[ActionFeedbackStep] = Field(default_factory=list)


class ActionFeedbackResponse(BaseModel):
    ok: bool = True
    working_state: ConversationWorkingState
    summary_note: str = ""

EmotionName = Literal[
    "happy",
    "curious",
    "neutral",
    "playful",
    "annoyed",
    "sad",
    "surprised",
    "thinking",
]

MemoryCategory = Literal["preference", "fact", "project", "summary"]
ProviderKind = Literal[
    "local_embedded",
    "openai",
    "gemini",
    "anthropic",
    "openai_compatible",
    "ollama",
]


class PersonalityConfig(BaseModel):
    name: str = Field(default="Aira", min_length=1, max_length=40)
    playfulness: int = Field(default=75, ge=0, le=100)
    sarcasm: int = Field(default=45, ge=0, le=100)
    warmth: int = Field(default=70, ge=0, le=100)
    curiosity: int = Field(default=80, ge=0, le=100)
    assertiveness: int = Field(default=65, ge=0, le=100)
    custom_notes: str = Field(default="", max_length=500)


class ProviderSettings(BaseModel):
    provider: ProviderKind = "local_embedded"
    embedded_llama_url: str = Field(default="http://127.0.0.1:8766/v1", min_length=1, max_length=300)
    openai_model: str = Field(default="gpt-4o-mini", min_length=1, max_length=120)
    gemini_model: str = Field(default="gemini-2.5-flash", min_length=1, max_length=120)
    anthropic_model: str = Field(default="claude-haiku-4-5", min_length=1, max_length=120)
    ollama_base_url: str = Field(default="http://127.0.0.1:11434", min_length=1, max_length=300)
    ollama_model: str = Field(default="qwen2.5:1.5b", min_length=1, max_length=120)
    external_base_url: str = Field(default="http://127.0.0.1:1234/v1", min_length=1, max_length=300)
    external_model: str = Field(default="local-model", min_length=1, max_length=120)
    temperature: float = Field(default=0.75, ge=0.0, le=1.5)


class AppSettings(BaseModel):
    provider: ProviderSettings = Field(default_factory=ProviderSettings)
    personality: PersonalityConfig = Field(default_factory=PersonalityConfig)
    memory_enabled: bool = True
    external_api_key_configured: bool = False


class AppSettingsPatch(BaseModel):
    provider: ProviderSettings | None = None
    personality: PersonalityConfig | None = None
    memory_enabled: bool | None = None


class EmotionalStateModel(BaseModel):
    current_emotion: EmotionName = "neutral"
    intensity: float = Field(default=0.35, ge=0.0, le=1.0)
    mood_valence: float = Field(default=0.15, ge=-1.0, le=1.0)
    mood_energy: float = Field(default=0.5, ge=0.0, le=1.0)
    updated_at: str = ""


class EmotionalStatePatch(BaseModel):
    current_emotion: EmotionName | None = None
    intensity: float | None = Field(default=None, ge=0.0, le=1.0)


class ConversationCreateRequest(BaseModel):
    title: str = Field(default="New Conversation", min_length=1, max_length=120)


class ConversationSummary(BaseModel):
    id: str
    title: str
    summary: str
    message_count: int
    created_at: str
    updated_at: str


class ChatMessageModel(BaseModel):
    id: int
    conversation_id: str
    role: Literal["user", "assistant"]
    content: str
    emotion: EmotionName | None = None
    provider: ProviderKind | None = None
    model: str | None = None
    intent: IntentType | None = None
    created_at: str


class ConversationDetail(BaseModel):
    conversation: ConversationSummary
    messages: list[ChatMessageModel]
    working_state: ConversationWorkingState = Field(default_factory=ConversationWorkingState)


class MemoryCreateRequest(BaseModel):
    category: MemoryCategory = "fact"
    content: str = Field(min_length=1, max_length=500)
    source_conversation_id: str | None = None


class MemoryRecord(BaseModel):
    id: int
    category: MemoryCategory
    content: str
    source_conversation_id: str | None = None
    created_at: str


class MemorySettingsPatch(BaseModel):
    memory_enabled: bool


class MemorySuggestion(BaseModel):
    category: MemoryCategory
    content: str


class DesktopContextSnapshot(BaseModel):
    active_app: str | None = Field(default=None, max_length=60)
    app_category: str | None = Field(default=None, max_length=24)
    duration_minutes: int | None = Field(default=None, ge=0, le=1440)
    idle_state: Literal["active", "briefly_idle", "away"] = "active"
    is_fullscreen: bool = False


class ChatRequest(BaseModel):
    conversation_id: str | None = None
    message: str = Field(min_length=1, max_length=4000)
    desktop_context: DesktopContextSnapshot | None = None


class ChatResponse(BaseModel):
    conversation_id: str
    reply: str
    bubble_text: str
    emotion: EmotionName
    companion_state: str
    companion_expression: str
    emotional_state: EmotionalStateModel
    memory_suggestion: MemorySuggestion | None = None
    memories_used: int = 0
    proposed_action: ProposedToolAction | None = None
    action_plan: ActionPlan | None = None
    diagnostics: ResponseDiagnostics | None = None
    working_state: ConversationWorkingState | None = None


class DesktopReactRequest(BaseModel):
    trigger: Literal["click", "rapid_poke", "greeting", "return_from_hide"] = "click"
    click_count: int = Field(default=1, ge=1, le=50)


class DesktopReactResponse(BaseModel):
    text: str
    emotion: EmotionName
    companion_state: str
    companion_expression: str
    from_ai: bool


ProactiveEventType = Literal[
    "CODING_APP_ACTIVE",
    "LONG_CODING_SESSION",
    "GAME_DETECTED",
    "USER_RETURNED",
    "BROWSER_ACTIVE",
]


class ProactiveContextRequest(BaseModel):
    event_type: ProactiveEventType
    app_name: str | None = Field(default=None, max_length=40)
    app_category: str | None = Field(default=None, max_length=24)
    duration_minutes: int | None = Field(default=None, ge=0, le=1440)
    allow_external_ai: bool = False


class ProactiveContextResponse(BaseModel):
    text: str
    emotion: EmotionName
    companion_state: str
    companion_expression: str
    from_ai: bool
    provider: ProviderKind | Literal["personality_local"] = "personality_local"


class ProviderHealth(BaseModel):
    ok: bool
    provider: ProviderKind
    model: str
    detail: str
    available_models: list[str] = Field(default_factory=list)
    error_code: str | None = None


class ProviderTestRequest(BaseModel):
    provider: ProviderKind
    model: str | None = Field(default=None, max_length=120)
    base_url: str | None = Field(default=None, max_length=300)


class ProviderModelsResponse(BaseModel):
    provider: ProviderKind
    ok: bool
    models: list[str] = Field(default_factory=list)
    detail: str = ""
    error_code: str | None = None


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    provider_health: ProviderHealth
    emotional_state: EmotionalStateModel
    memory_enabled: bool
