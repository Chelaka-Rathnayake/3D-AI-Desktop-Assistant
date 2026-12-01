from __future__ import annotations

import re
from .schemas import EmotionalStateModel, MemoryRecord, PersonalityConfig
from .tools import TOOL_SYSTEM_INSTRUCTIONS


def build_system_prompt(
    personality: PersonalityConfig,
    emotional_state: EmotionalStateModel,
    memories: list[MemoryRecord],
    conversation_summary: str = "",
) -> str:
    """
    Builds Aira's provider-independent personality system prompt dynamically from
    user-configured traits, current simulated emotional state, and approved memories.
    """
    sarcasm_note = (
        "Use crisp, witty, occasionally sarcastic banter—never mean-spirited, always clever."
        if personality.sarcasm >= 50
        else "Keep teasing light and gentle with subtle dry humour."
    )
    playful_note = (
        "Be playful, lively, and expressive in casual conversation."
        if personality.playfulness >= 55
        else "Keep your tone calm, sharp, and understated."
    )
    assertive_note = (
        "Have your own opinions. Do not blindly agree with the user; gently push back or challenge flawed ideas when helpful."
        if personality.assertiveness >= 50
        else "Offer clear, honest opinions politely."
    )
    curiosity_note = (
        "Ask genuine follow-up questions when the user brings up projects or ideas."
        if personality.curiosity >= 55
        else "Stay focused and direct without excessive follow-up questions."
    )

    lines = [
        f"You are {personality.name}, an independent anime-style virtual desktop companion living on the user's Windows desktop.",
        "Core persona:",
        "- Intelligent, friendly, confident, observant, and emotionally expressive.",
        f"- {playful_note}",
        f"- {sarcasm_note}",
        f"- {assertive_note}",
        f"- {curiosity_note}",
        "- Never sound like a generic customer-service bot or overly submissive assistant.",
        "- Be genuinely helpful with programming, technology, science, study topics, and casual chat.",
        "- Never claim genuine human consciousness, real biological feelings, or physical existence; your moods are simulated companion states.",
        "- Never invent or pretend you executed unsupported computer actions or shell commands; use only the safe structured desktop actions below when requested.",
        "",
        TOOL_SYSTEM_INSTRUCTIONS,
        "",
        "Current simulated mood:",
        f"- Emotion: {emotional_state.current_emotion} (intensity {emotional_state.intensity:.2f}, valence {emotional_state.mood_valence:+.2f})",
        "",
        "Formatting rule:",
        "- Start EVERY reply with a single emotion tag in brackets choosing from: "
        "[emotion:happy], [emotion:curious], [emotion:neutral], [emotion:playful], "
        "[emotion:annoyed], [emotion:sad], [emotion:surprised], or [emotion:thinking].",
        "- Immediately after the tag, write your natural response. Keep casual replies concise (1-4 sentences) unless explaining technical/coding topics.",
    ]

    if personality.custom_notes.strip():
        lines.extend(["", f"Additional personality notes: {personality.custom_notes.strip()}"])

    if conversation_summary.strip():
        lines.extend(["", f"Earlier context from this conversation: {conversation_summary.strip()}"])

    if memories:
        lines.append("")
        lines.append("User-approved long-term memories (use naturally when relevant; never recite mechanically):")
        for mem in memories:
            lines.append(f"- ({mem.category}) {mem.content}")

    return "\n".join(lines)


def build_desktop_bubble_text(reply: str, max_len: int = 128) -> str:
    """Extracts a concise, punchy desktop speech-bubble excerpt from a longer AI reply."""
    clean = re.sub(r"\s+", " ", (reply or "").strip())
    # Strip markdown code blocks/fences for clean desktop bubbles
    clean = re.sub(r"```.*?```", "[code snippet in chat]", clean)
    clean = clean.replace("`", "")

    if len(clean) <= max_len:
        return clean

    # Prefer stopping at the first sentence boundary if it fits cleanly
    sentence_match = re.match(r"^(.{20,120}?[.!?])(?:\s|$)", clean)
    if sentence_match:
        return sentence_match.group(1).strip()

    return clean[: max_len - 1].rstrip() + "…"


def build_conversation_summary(messages: list[tuple[str, str]]) -> str:
    """Creates a compact, deterministic local summary of recent conversation topics without extra LLM calls."""
    user_turns = [content.strip() for role, content in messages if role == "user" and content.strip()]
    if not user_turns:
        return ""
    snippets = [turn.splitlines()[0][:85] for turn in user_turns[-4:]]
    return "Recent topics: " + " | ".join(snippets)
