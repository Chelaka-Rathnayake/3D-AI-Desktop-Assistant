from __future__ import annotations

import re
from .schemas import EmotionalStateModel, EmotionName

VALID_EMOTIONS: set[str] = {
    "happy",
    "curious",
    "neutral",
    "playful",
    "annoyed",
    "sad",
    "surprised",
    "thinking",
}

# Target (valence, energy) vectors for smooth emotional inertia
_EMOTION_VECTORS: dict[EmotionName, tuple[float, float]] = {
    "happy": (0.80, 0.72),
    "playful": (0.65, 0.78),
    "curious": (0.35, 0.68),
    "neutral": (0.10, 0.45),
    "thinking": (0.05, 0.50),
    "surprised": (0.20, 0.88),
    "annoyed": (-0.65, 0.70),
    "sad": (-0.75, 0.25),
}

# Maps backend emotional states cleanly onto Aira's Phase 2 VRM CompanionState & CompanionExpression
EMOTION_TO_COMPANION_MAP: dict[EmotionName, tuple[str, str]] = {
    "happy": ("HAPPY", "happy"),
    "curious": ("CONFUSED", "thinking"),
    "neutral": ("IDLE", "neutral"),
    "playful": ("HAPPY", "smug"),
    "annoyed": ("ANGRY", "annoyed"),
    "sad": ("SAD", "sad"),
    "surprised": ("SURPRISED", "surprised"),
    "thinking": ("THINKING", "thinking"),
}

_EMOTION_TAG_RE = re.compile(r"^\s*\[emotion:\s*([a-zA-Z]+)\s*\]\s*", re.IGNORECASE)


def map_emotion_to_companion(emotion: EmotionName) -> tuple[str, str]:
    """Returns (companion_state, companion_expression) for the Phase 2 VRM avatar."""
    return EMOTION_TO_COMPANION_MAP.get(emotion, ("IDLE", "neutral"))


def extract_emotion_and_clean_reply(
    raw_reply: str,
    user_message: str,
    fallback_emotion: EmotionName,
) -> tuple[EmotionName, str]:
    """
    Extracts an optional `[emotion:<name>]` prefix emitted by the LLM and falls back
    to lightweight keyword heuristics when small local models omit the tag.
    """
    text = (raw_reply or "").strip()
    match = _EMOTION_TAG_RE.match(text)
    if match:
        candidate = match.group(1).lower()
        cleaned = text[match.end():].strip()
        if candidate in VALID_EMOTIONS:
            return (candidate, cleaned or text)  # type: ignore[return-value]
        return (fallback_emotion, cleaned or text)

    inferred = infer_emotion_heuristic(text, user_message, fallback_emotion)
    return (inferred, text)


def infer_emotion_heuristic(
    reply_text: str,
    user_message: str,
    current_emotion: EmotionName,
) -> EmotionName:
    combined = f"{user_message} {reply_text}".lower()

    if any(word in combined for word in ("whoa", "seriously?!", "no way", "wait what", "unexpected")):
        return "surprised"
    if any(word in combined for word in ("sorry to hear", "rough day", "that sucks", "hang in there", "unfortunate")):
        return "sad"
    if any(word in combined for word in ("stop poking", "annoying", "seriously?", "rude", "patience", "knock it off")):
        return "annoyed"
    if any(word in reply_text.lower() for word in ("haha", "hehe", "tease", "suspicious", "bold of you", "sure, human")):
        return "playful"
    if "?" in reply_text and any(word in reply_text.lower() for word in ("wonder", "curious", "what are you", "why", "how come", "tell me")):
        return "curious"
    if any(word in reply_text.lower() for word in ("awesome", "nice!", "great", "glad", "love that", "congrats")):
        return "happy"

    # Keep gentle continuity instead of jumping randomly
    if current_emotion in ("happy", "playful", "curious"):
        return current_emotion
    return "neutral"


def blend_emotional_state(
    previous: EmotionalStateModel,
    target_emotion: EmotionName,
    blend_alpha: float = 0.55,
) -> EmotionalStateModel:
    """
    Updates persistent emotional state smoothly using valence/energy inertia so Aira's
    mood transitions feel natural rather than snapping randomly on every message.
    """
    target_valence, target_energy = _EMOTION_VECTORS.get(target_emotion, (0.1, 0.45))

    next_valence = round(
        max(-1.0, min(1.0, previous.mood_valence * (1.0 - blend_alpha) + target_valence * blend_alpha)),
        3,
    )
    next_energy = round(
        max(0.0, min(1.0, previous.mood_energy * (1.0 - blend_alpha) + target_energy * blend_alpha)),
        3,
    )

    # Resist sudden flip from very positive to sad/annoyed in a single mild turn
    resolved_emotion: EmotionName = target_emotion
    if target_emotion == "neutral" and previous.mood_valence >= 0.45:
        resolved_emotion = "playful" if previous.mood_energy > 0.6 else "happy"

    intensity = round(
        max(0.2, min(1.0, 0.35 + abs(next_valence) * 0.45 + abs(next_energy - 0.45) * 0.35)),
        3,
    )

    return EmotionalStateModel(
        current_emotion=resolved_emotion,
        intensity=intensity,
        mood_valence=next_valence,
        mood_energy=next_energy,
        updated_at=previous.updated_at,
    )
