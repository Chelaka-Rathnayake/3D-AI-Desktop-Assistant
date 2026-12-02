from __future__ import annotations

import re
from .schemas import (
    ActionPlan,
    ConversationWorkingState,
    DesktopContextSnapshot,
    EmotionalStateModel,
    MemoryRecord,
    PersonalityConfig,
)
from .tools import TOOL_SYSTEM_INSTRUCTIONS


def build_system_prompt(
    personality: PersonalityConfig,
    emotional_state: EmotionalStateModel,
    memories: list[MemoryRecord],
    conversation_summary: str = "",
    working_state: ConversationWorkingState | None = None,
    planned_action: ActionPlan | None = None,
    planner_note: str = "",
    desktop_context: DesktopContextSnapshot | None = None,
) -> str:
    """
    Builds Aira's provider-independent personality & reasoning system prompt dynamically from
    user-configured traits, current simulated emotional state, approved memories, and
    per-conversation working state.
    """
    sarcasm_note = (
        "Use crisp, witty, occasionally sarcastic banter—never mean-spirited, always clever."
        if personality.sarcasm >= 50
        else "Keep teasing light and subtle."
    )
    playful_note = (
        "Be playful, lively, and expressive when chatting casually."
        if personality.playfulness >= 55
        else "Keep your tone calm, sharp, and understated."
    )
    assertive_note = (
        "Have your own opinions. Do not blindly agree with flawed ideas; push back naturally when helpful."
        if personality.assertiveness >= 50
        else "Offer clear, honest opinions politely."
    )
    curiosity_note = (
        "Only ask a follow-up question when it is genuinely needed to clarify an incomplete request or fits the exact topic—never force a question."
        if personality.curiosity >= 55
        else "Stay focused and direct without unnecessary follow-up questions."
    )

    lines = [
        f"You are {personality.name}, an intelligent, independent anime-style virtual desktop companion on Windows.",
        "Core persona & conversational discipline:",
        "- Intelligent, confident, friendly, observant, and emotionally expressive.",
        f"- {playful_note}",
        f"- {sarcasm_note}",
        f"- {assertive_note}",
        f"- {curiosity_note}",
        "- Respond directly to the user's ACTUAL message and intent first; personality complements reasoning, never replaces it.",
        "- NEVER repeat generic canned questions (do NOT ask about 'projects' or 'coding' when the user is talking about something else).",
        "- NEVER tack an unnecessary question onto simple completed actions (e.g., opening Notepad, Calculator, or a folder).",
        "- NEVER ask the user to repeat information already provided earlier in the conversation or active context.",
        "- If you know the user's preferred name/nickname, use it naturally and sparingly—do NOT repeat their name in every message.",
        "- Never claim genuine human consciousness or real biological feelings; your moods are simulated companion states.",
        "- Be strictly honest about computer actions: never claim you started music playback or performed an action you cannot verify. When searching YouTube, say you opened YouTube search results.",
        "",
        TOOL_SYSTEM_INSTRUCTIONS,
        "",
        "Current simulated mood:",
        f"- Emotion: {emotional_state.current_emotion} (intensity {emotional_state.intensity:.2f}, valence {emotional_state.mood_valence:+.2f})",
        "",
        "Formatting rule:",
        "- Start EVERY reply with one emotion tag: "
        "[emotion:happy], [emotion:curious], [emotion:neutral], [emotion:playful], "
        "[emotion:annoyed], [emotion:sad], [emotion:surprised], or [emotion:thinking].",
        "- Keep simple action acknowledgements to 1 crisp sentence; keep casual replies 1-3 sentences; give thorough, clear answers for technical or coding questions.",
    ]

    if personality.custom_notes.strip():
        lines.extend(["", f"Additional personality notes: {personality.custom_notes.strip()}"])

    if working_state is not None:
        ctx_lines: list[str] = []
        if working_state.preferred_user_name:
            ctx_lines.append(
                f"- User's preferred nickname (what to call them): {working_state.preferred_user_name}"
            )
        if (
            working_state.user_full_name
            and working_state.user_full_name.lower()
            != (working_state.preferred_user_name or "").lower()
        ):
            ctx_lines.append(f"- User's full name: {working_state.user_full_name}")
        if working_state.active_topic:
            ctx_lines.append(f"- Current topic: {working_state.active_topic}")
        if working_state.pending_intent:
            ctx_lines.append(
                f"- Pending unresolved user intent: {working_state.pending_intent}"
                + (
                    f" (previously asked: \"{working_state.pending_question}\")"
                    if working_state.pending_question
                    else ""
                )
            )
        if working_state.last_opened_app:
            ctx_lines.append(f"- Most recently opened app: {working_state.last_opened_app}")
        if working_state.last_media_query:
            ctx_lines.append(f"- Most recent media/song topic: {working_state.last_media_query}")
        if working_state.last_search_query:
            ctx_lines.append(f"- Most recent web search: {working_state.last_search_query}")
        if working_state.last_action_summary:
            ctx_lines.append(
                f"- Last verified desktop action ({working_state.last_action_status or 'unknown'}): {working_state.last_action_summary}"
            )

        if ctx_lines:
            lines.extend(["", "Active conversation context (use to resolve references like 'it', 'that', 'the song', or follow-ups):"])
            lines.extend(ctx_lines)

    if planned_action and (planned_action.steps or planned_action.needs_clarification):
        lines.append("")
        lines.append("Current turn intent analysis:")
        lines.append(f"- Classified intent: {planned_action.intent}")
        if planned_action.needs_clarification and planned_action.clarification_question:
            lines.append(
                f"- Clarification needed before running an action: ask concisely ({planned_action.clarification_question})."
            )
        elif planned_action.steps:
            plain_steps: list[str] = []
            for s in planned_action.steps:
                if s.action == "open_application":
                    plain_steps.append(f"open {s.arguments.get('application', 'app')}")
                elif s.action == "open_folder":
                    plain_steps.append(f"open {s.arguments.get('folder', 'folder')} folder")
                elif s.action == "open_file":
                    plain_steps.append(f"open file {s.arguments.get('path', '')}")
                elif s.action == "search_files":
                    plain_steps.append(f"search approved files for \"{s.arguments.get('query', '')}\"")
                elif s.action == "open_url":
                    plain_steps.append(f"open {s.arguments.get('url', 'website')}")
                elif s.action == "search_web":
                    eng = "YouTube" if str(s.arguments.get("engine", "")).lower() == "youtube" else "Google"
                    plain_steps.append(f"search {eng} for \"{s.arguments.get('query', '')}\"")
            lines.append(
                f"- Desktop actions already queued for Electron: {'; '.join(plain_steps)}. "
                "Write ONLY your natural reply—do NOT echo function names or raw JSON."
            )
        if planner_note:
            lines.append(f"- Guidance: {planner_note}")

    if desktop_context is not None:
        dc_lines: list[str] = []
        if desktop_context.active_app:
            dur = (
                f", active ~{desktop_context.duration_minutes} min"
                if desktop_context.duration_minutes is not None
                else ""
            )
            cat = f" ({desktop_context.app_category})" if desktop_context.app_category else ""
            dc_lines.append(f"- Current desktop app: {desktop_context.active_app}{cat}{dur}")
        dc_lines.append(f"- User idle state: {desktop_context.idle_state}")
        if desktop_context.is_fullscreen:
            dc_lines.append("- Fullscreen app is currently active")
        lines.extend(
            [
                "",
                "Live opt-in desktop awareness (metadata ONLY—you know the active app name/category above, NOT window titles, code contents, URLs, or screen contents):",
                *dc_lines,
            ]
        )

    if conversation_summary.strip():
        lines.extend(["", f"Earlier conversation summary: {conversation_summary.strip()}"])

    if memories:
        lines.append("")
        lines.append("User-approved long-term memories (apply naturally only when relevant):")
        for mem in memories:
            lines.append(f"- ({mem.category}) {mem.content}")

    return "\n".join(lines)


def build_desktop_bubble_text(reply: str, max_len: int = 128) -> str:
    """Extracts a concise, punchy desktop speech-bubble excerpt from a longer AI reply."""
    clean = re.sub(r"\s+", " ", (reply or "").strip())
    clean = re.sub(r"```.*?```", "[code snippet in chat]", clean)
    clean = clean.replace("`", "")

    if len(clean) <= max_len:
        return clean

    sentence_match = re.match(r"^(.{20,120}?[.!?])(?:\s|$)", clean)
    if sentence_match:
        return sentence_match.group(1).strip()

    return clean[: max_len - 1].rstrip() + "…"


def build_conversation_summary(
    messages: list[tuple[str, str]],
    working_state: ConversationWorkingState | None = None,
) -> str:
    """
    Creates a compact, information-dense local summary preserving user identity,
    recent user requests, and verified actions without extra LLM calls.
    """
    parts: list[str] = []
    if working_state:
        if working_state.preferred_user_name:
            parts.append(f"User nickname: {working_state.preferred_user_name}")
        if working_state.last_opened_app:
            parts.append(f"Last opened app: {working_state.last_opened_app}")
        if working_state.last_media_query:
            parts.append(f"Recent song/media: {working_state.last_media_query}")
        if working_state.last_action_summary:
            parts.append(
                f"Last action ({working_state.last_action_status or 'done'}): {working_state.last_action_summary[:80]}"
            )

    user_turns = [content.strip() for role, content in messages if role == "user" and content.strip()]
    if user_turns:
        snippets = [turn.splitlines()[0][:72] for turn in user_turns[-4:]]
        parts.append("Recent user turns: " + " | ".join(snippets))

    return " ; ".join(parts)[:390]
