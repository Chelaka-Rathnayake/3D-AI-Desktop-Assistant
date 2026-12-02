from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from .schemas import (
    ActionPlan,
    ConversationWorkingState,
    IntentType,
    ProposedToolAction,
)

# Common websites that users refer to by name ("open youtube", "open github") — NEVER treat as Windows .exe names
KNOWN_WEBSITE_MAP: dict[str, str] = {
    "youtube": "https://www.youtube.com",
    "yt": "https://www.youtube.com",
    "google": "https://www.google.com",
    "github": "https://github.com",
    "gmail": "https://mail.google.com",
    "google mail": "https://mail.google.com",
    "wikipedia": "https://www.wikipedia.org",
    "reddit": "https://www.reddit.com",
    "spotify": "https://open.spotify.com",
    "netflix": "https://www.netflix.com",
    "stackoverflow": "https://stackoverflow.com",
    "stack overflow": "https://stackoverflow.com",
    "chatgpt": "https://chatgpt.com",
    "claude": "https://claude.ai",
    "gemini": "https://gemini.google.com",
    "linkedin": "https://www.linkedin.com",
    "x": "https://x.com",
    "twitter": "https://x.com",
    "twitch": "https://www.twitch.tv",
    "soundcloud": "https://soundcloud.com",
    "laravel docs": "https://laravel.com/docs",
}

KNOWN_FOLDER_ALIASES: dict[str, str] = {
    "downloads": "Downloads",
    "download": "Downloads",
    "documents": "Documents",
    "document": "Documents",
    "my documents": "Documents",
    "desktop": "Desktop",
    "pictures": "Pictures",
    "photos": "Pictures",
    "music": "Music",
    "videos": "Videos",
    "home": "Home",
}

KNOWN_APP_CANONICAL: dict[str, str] = {
    "vs code": "Visual Studio Code",
    "vscode": "Visual Studio Code",
    "visual studio code": "Visual Studio Code",
    "code": "Visual Studio Code",
    "edge": "Microsoft Edge",
    "ms edge": "Microsoft Edge",
    "microsoft edge": "Microsoft Edge",
    "chrome": "Google Chrome",
    "google chrome": "Google Chrome",
    "calc": "Calculator",
    "calculator": "Calculator",
    "notepad": "Notepad",
    "paint": "Paint",
    "mspaint": "Paint",
    "explorer": "File Explorer",
    "file explorer": "File Explorer",
    "firefox": "Firefox",
    "brave": "Brave",
    "discord": "Discord",
    "steam": "Steam",
    "vlc": "VLC",
    "obs": "OBS Studio",
    "word": "Word",
    "excel": "Excel",
    "powerpoint": "PowerPoint",
}

_BROWSER_APP_KEYWORDS = ("edge", "chrome", "firefox", "brave", "opera", "browser")

_NEGATIVE_OR_META_RE = re.compile(
    r"\b(?:don't|do\s+not|never|stop\s+opening|how\s+to|how\s+do\s+i|what\s+is|what\s+are|explain|why\s+does|can\s+you\s+explain|tell\s+me\s+about)\b",
    re.IGNORECASE,
)

_GREETING_PREFIX_RE = re.compile(
    r"^(?:(?:hey|hi|yo|ok|okay|alright|sure)\s+)?(?:aira[\s,:-]+)?(?:please\s+)?(?:(?:can|could|would|will)\s+you\s+)?(?:please\s+)?",
    re.IGNORECASE,
)

_CORRECTION_PREFIX_RE = re.compile(
    r"^(?:actually|no|nope|wait|sorry|never\s*mind|scratch\s+that|i\s+meant|make\s+that|change\s+that\s+to)[\s,:-]+",
    re.IGNORECASE,
)

_MULTI_CLAUSE_SPLIT_RE = re.compile(
    r"(?:,\s*then\s+|\s+and\s+then\s+|\s+then\s+|\s+and\s+(?=(?:open|launch|start|search|find|play|listen|look\s+up|go\s+to|visit|browse|show|google)\b))",
    re.IGNORECASE,
)

_DISALLOWED_APP_CLAUSE_WORDS = re.compile(
    r"\b(?:and|play|search|find|listen|for|about|then|instead|song|music|video|tutorial|tutorials|http|https|www)\b",
    re.IGNORECASE,
)

_NAME_FULL_RE = re.compile(
    r"\b(?:my\s+name\s+is|i\s+am|i'm)\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+){0,2})\b",
)
_NICKNAME_RE = re.compile(
    r"\b(?:(?:please\s+)?call\s+me|you\s+can\s+call\s+me|nickname\s+is|go\s+by|prefer\s+to\s+be\s+called)\s+([A-Za-z][a-zA-Z0-9_-]{1,24})\b",
    re.IGNORECASE,
)

_GENERIC_MEDIA_REQUEST_RE = re.compile(
    r"^(?:i\s+(?:want|would\s+like|'d\s+like)\s+to\s+(?:listen\s+to|hear|play)\s+(?:a\s+song|some\s+music|music|something)|(?:play|put\s+on)\s+(?:a\s+song|some\s+music|music))$",
    re.IGNORECASE,
)

_PRONOUN_REF_RE = re.compile(r"\b(?:it|that|that\s+song|the\s+song|the\s+previous\s+one|that\s+one)\b", re.IGNORECASE)


@dataclass(frozen=True)
class PlanningOutcome:
    plan: ActionPlan
    updated_state: ConversationWorkingState
    is_correction: bool = False
    resolved_from_context: bool = False
    context_note: str = ""


def extract_user_identity_updates(
    user_message: str,
    state: ConversationWorkingState,
) -> ConversationWorkingState:
    """Extracts user's stated name / preferred nickname into working state without overwriting with noise."""
    text = (user_message or "").strip()
    if not text:
        return state

    updates: dict[str, Any] = {}
    full_match = _NAME_FULL_RE.search(text)
    if full_match:
        candidate = full_match.group(1).strip()
        # Exclude common non-name adjectives ("I'm good", "I'm fine", "I'm working")
        blocked = {
            "Good", "Fine", "Okay", "Great", "Ready", "Here", "Back", "Tired",
            "Busy", "Working", "Building", "Studying", "Looking", "Trying",
            "Happy", "Sad", "Sorry", "Sure", "Not", "Just", "Going", "Using",
        }
        first_word = candidate.split()[0]
        if first_word not in blocked:
            updates["user_full_name"] = candidate
            if not state.preferred_user_name:
                updates["preferred_user_name"] = first_word

    nick_match = _NICKNAME_RE.search(text)
    if nick_match:
        nick = nick_match.group(1).strip().rstrip(".,!?")
        if nick and nick.lower() not in {"it", "that", "this", "me", "him", "her", "them", "you"}:
            updates["preferred_user_name"] = nick

    return state.model_copy(update=updates) if updates else state


def is_safe_app_entity(candidate: str) -> bool:
    """
    Prevents interpreting entire natural-language sentences as Windows application names.
    """
    clean = (candidate or "").strip()
    if not clean or len(clean) > 48:
        return False
    lower = clean.lower()
    if lower in KNOWN_WEBSITE_MAP:
        return False
    if lower in KNOWN_FOLDER_ALIASES:
        return False
    if _DISALLOWED_APP_CLAUSE_WORDS.search(clean):
        return False
    words = clean.split()
    if len(words) > 4:
        return False
    blocked_targets = {
        "up", "it", "this", "that", "something", "anything",
        "a chat", "a conversation", "a file", "a folder", "a website",
        "a song", "music", "the door", "your mind", "a tab",
    }
    if lower in blocked_targets or lower.startswith("a ") or lower.startswith("an "):
        return False
    return True


def _clean_clause(raw: str) -> str:
    text = _GREETING_PREFIX_RE.sub("", raw.strip()).strip()
    text = text.rstrip(".!?").strip()
    text = re.sub(r"\s+instead$", "", text, flags=re.IGNORECASE).strip()
    return text.rstrip(".!?").strip()


def _parse_single_clause(
    clause: str,
    state: ConversationWorkingState,
    youtube_context: bool = False,
) -> tuple[IntentType, list[ProposedToolAction], str | None]:
    """
    Parses a single imperative clause into (intent, steps, media_or_search_query).
    Strictly emits ONLY actions from the 6 allowlisted Electron automation handlers.
    """
    norm = _clean_clause(clause)
    if not norm:
        return "conversation", [], None

    # 1. Explicit media play / find / listen intent ("play Perfect by Ed Sheeran", "find relaxing music on YouTube")
    media_play = re.match(
        r"^(?:play|listen\s+to|put\s+on|hear)\s+(?:the\s+song\s+|some\s+)?(.+?)(?:\s+on\s+youtube)?$",
        norm,
        re.IGNORECASE,
    )
    if media_play:
        song_query = media_play.group(1).strip().strip("\"'")
        song_query = re.sub(r"\s+on\s+youtube$", "", song_query, flags=re.IGNORECASE).strip()
        if song_query and song_query.lower() not in {"a song", "song", "music", "some music", "something"}:
            return (
                "play_media",
                [
                    ProposedToolAction(
                        action="search_web",
                        arguments={"query": song_query, "engine": "youtube"},
                    )
                ],
                song_query,
            )

    media_youtube = re.match(
        r"^(?:find|search(?:\s+for)?|look\s+up)\s+(.+?)\s+on\s+youtube$",
        norm,
        re.IGNORECASE,
    )
    if media_youtube:
        q = media_youtube.group(1).strip().strip("\"'")
        if q:
            return (
                "play_media",
                [
                    ProposedToolAction(
                        action="search_web",
                        arguments={"query": q, "engine": "youtube"},
                    )
                ],
                q,
            )

    # 2. Explicit Google / YouTube / web search
    web_search = re.match(
        r"^(?:(?:search\s+(?:google|the\s+web|online)\s+for)|(?:google\s+search(?:\s+for)?)|(?:google)|(?:search\s+for)|(?:search\s+youtube\s+for)|(?:look\s+up(?:\s+online)?))\s+(.+)$",
        norm,
        re.IGNORECASE,
    )
    if web_search:
        query = web_search.group(1).strip().strip("\"'")
        is_yt = youtube_context or bool(re.search(r"\byoutube\b", norm, re.IGNORECASE))
        query = re.sub(r"\s+on\s+(?:youtube|google)$", "", query, flags=re.IGNORECASE).strip()
        if query:
            # Resolve pronoun references like "search for it" using last search/media query
            if _PRONOUN_REF_RE.fullmatch(query) and (state.last_media_query or state.last_search_query):
                query = state.last_media_query or state.last_search_query or query
            engine = "youtube" if is_yt else "google"
            return (
                "play_media" if is_yt else "web_search",
                [
                    ProposedToolAction(
                        action="search_web",
                        arguments={"query": query, "engine": engine},
                    )
                ],
                query,
            )

    # 3. Explicit file search in approved directories
    file_search = re.match(
        r"^(?:search|find|look)\s+(?:for\s+)?(?:my\s+)?files?\s+(?:named\s+|called\s+|matching\s+|for\s+)?(.+?)(?:\s+in\s+(?:my\s+)?(downloads|documents|desktop|pictures|music|videos|home)(?:\s+folder)?)?$",
        norm,
        re.IGNORECASE,
    )
    if file_search:
        query = file_search.group(1).strip().strip("\"'")
        directory = file_search.group(2)
        if query:
            args: dict[str, Any] = {"query": query}
            if directory:
                args["directory"] = KNOWN_FOLDER_ALIASES.get(directory.lower(), directory)
            return "file_folder", [ProposedToolAction(action="search_files", arguments=args)], query

    # 4. Open known website by name ("open YouTube", "go to GitHub")
    site_name_match = re.match(
        r"^(?:open|visit|go\s+to|browse(?:\s+to)?|launch)\s+(?:the\s+)?(?:website\s+)?([a-z0-9 ]{1,30})$",
        norm,
        re.IGNORECASE,
    )
    if site_name_match:
        site_key = site_name_match.group(1).strip().lower()
        if site_key in KNOWN_WEBSITE_MAP:
            return (
                "browser_navigation",
                [
                    ProposedToolAction(
                        action="open_url",
                        arguments={"url": KNOWN_WEBSITE_MAP[site_key]},
                    )
                ],
                site_key,
            )

    # 5. Open explicit URL or domain
    url_match = re.match(
        r"^(?:open|visit|go\s+to|browse(?:\s+to)?)\s+(?:the\s+website\s+|website\s+|url\s+)?((?:https?://\S+)|(?:www\.\S+)|(?:[a-z0-9-]+\.(?:com|org|net|io|dev|edu|gov|ai|co|gg|tv|me)(?:/\S*)?))$",
        norm,
        re.IGNORECASE,
    )
    if url_match:
        target_url = url_match.group(1).strip().strip("\"'")
        if target_url:
            return (
                "browser_navigation",
                [ProposedToolAction(action="open_url", arguments={"url": target_url})],
                target_url,
            )

    # 6. Open explicit Windows file path
    file_path_match = re.match(
        r"^(?:open|show|view)\s+(?:the\s+)?(?:file\s+)?([a-zA-Z]:\\[^\n\"']+\.[a-zA-Z0-9]{1,8})$",
        norm,
        re.IGNORECASE,
    )
    if file_path_match:
        return (
            "file_folder",
            [ProposedToolAction(action="open_file", arguments={"path": file_path_match.group(1).strip()})],
            None,
        )

    # 7. Open explicit Windows folder path
    folder_path_match = re.match(
        r"^(?:open|show)\s+(?:the\s+)?(?:folder|directory)\s+([a-zA-Z]:\\[^\n\"']+)$",
        norm,
        re.IGNORECASE,
    )
    if folder_path_match:
        return (
            "file_folder",
            [ProposedToolAction(action="open_folder", arguments={"folder": folder_path_match.group(1).strip()})],
            None,
        )

    # 8. Open known Windows folder by name
    folder_name_match = re.match(
        r"^(?:open|show)\s+(?:the\s+|my\s+)?(downloads?|documents?|my\s+documents|desktop|pictures|photos|music|videos|home)(?:\s+(?:folder|directory))?$",
        norm,
        re.IGNORECASE,
    )
    if folder_name_match:
        key = folder_name_match.group(1).strip().lower()
        canonical = KNOWN_FOLDER_ALIASES.get(key)
        if canonical:
            return (
                "file_folder",
                [ProposedToolAction(action="open_folder", arguments={"folder": canonical})],
                canonical,
            )

    # 9. Open / launch application (strict entity validation — NEVER accepts multi-clause sentences!)
    app_match = re.match(
        r"^(?:open|launch|start|run)\s+(?:the\s+)?(?:app\s+|application\s+)?([a-zA-Z0-9][a-zA-Z0-9 .+\-_]{1,46})$",
        norm,
        re.IGNORECASE,
    )
    if app_match:
        raw_app = app_match.group(1).strip()
        lower_app = raw_app.lower()
        if lower_app in KNOWN_APP_CANONICAL:
            canonical_app = KNOWN_APP_CANONICAL[lower_app]
            return (
                "open_application",
                [ProposedToolAction(action="open_application", arguments={"application": canonical_app})],
                canonical_app,
            )
        if is_safe_app_entity(raw_app):
            return (
                "open_application",
                [ProposedToolAction(action="open_application", arguments={"application": raw_app})],
                raw_app,
            )

    return "conversation", [], None


def plan_user_turn(
    user_message: str,
    working_state: ConversationWorkingState,
) -> PlanningOutcome:
    """
    Structured intent-planning stage that runs BEFORE / ALONGSIDE LLM generation.
    Handles:
      - User identity / nickname extraction
      - Pending intention resolution (e.g. "I want to listen to a song" -> "Perfect by Ed Sheeran")
      - Follow-up context resolution (e.g. "Open Edge" -> "Search for Laravel tutorials")
      - Corrections ("Actually, open Calculator instead" / "No, I meant Shape of You")
      - Multi-step compound instructions ("Open YouTube and play Perfect by Ed Sheeran")
      - Safe entity extraction (never treating a full sentence as an application name)
    """
    raw = (user_message or "").strip()
    next_state = extract_user_identity_updates(raw, working_state)
    if not raw or len(raw) > 500:
        return PlanningOutcome(
            plan=ActionPlan(intent="conversation", steps=[]),
            updated_state=next_state,
        )

    # Detect user correction prefix ("Actually, ...", "No, I meant ...", "Wait, ... instead")
    is_correction = bool(_CORRECTION_PREFIX_RE.match(raw)) or bool(
        re.search(r"\binstead\b[.!?]*$", raw, re.IGNORECASE)
    )
    stripped_for_plan = _CORRECTION_PREFIX_RE.sub("", raw).strip() if is_correction else raw

    # Never trigger desktop tools on questions/explanations/negations unless answering a pending prompt
    if _NEGATIVE_OR_META_RE.search(stripped_for_plan) and not working_state.pending_intent:
        return PlanningOutcome(
            plan=ActionPlan(intent="conversation", steps=[]),
            updated_state=next_state.model_copy(update={"pending_intent": None, "pending_question": None}),
        )

    cleaned = _clean_clause(stripped_for_plan)

    # Case A: User wants to hear a song/music without naming one -> ask for clarification & store pending_intent
    if _GENERIC_MEDIA_REQUEST_RE.match(cleaned):
        question = "Which song or artist would you like to listen to?"
        updated = next_state.model_copy(
            update={
                "pending_intent": "play_media",
                "pending_question": question,
                "active_topic": "music",
            }
        )
        return PlanningOutcome(
            plan=ActionPlan(
                intent="clarification",
                steps=[],
                needs_clarification=True,
                clarification_question=question,
                summary="Waiting for song or artist name before searching YouTube.",
            ),
            updated_state=updated,
            context_note="User wants to listen to a song but didn't name one yet. Ask concisely which song or artist they want.",
        )

    # Case B: Resolving a pending media request (e.g., prev turn asked "Which song?" -> user replies "Perfect by Ed Sheeran")
    if (
        working_state.pending_intent == "play_media"
        and not _NEGATIVE_OR_META_RE.search(cleaned)
        and len(cleaned.split()) <= 14
        and not cleaned.endswith("?")
    ):
        # Check if user switched to a different explicit command instead of answering the song prompt
        direct_intent, direct_steps, _ = _parse_single_clause(cleaned, next_state)
        if direct_steps:
            updated = next_state.model_copy(
                update={
                    "pending_intent": None,
                    "pending_question": None,
                }
            )
            return PlanningOutcome(
                plan=ActionPlan(
                    intent=direct_intent,
                    steps=direct_steps,
                    summary=f"Resolved request with {len(direct_steps)} step(s).",
                ),
                updated_state=updated,
                is_correction=is_correction,
                resolved_from_context=True,
            )

        # Otherwise treat their reply as the song/artist name!
        song_name = re.sub(r"^(?:play|listen\s+to|find)\s+", "", cleaned, flags=re.IGNORECASE).strip()
        if song_name and song_name.lower() not in {"never mind", "cancel", "nothing", "skip", "no"}:
            steps = [
                ProposedToolAction(
                    action="search_web",
                    arguments={"query": song_name, "engine": "youtube"},
                )
            ]
            updated = next_state.model_copy(
                update={
                    "pending_intent": None,
                    "pending_question": None,
                    "last_media_query": song_name,
                    "active_topic": f"music: {song_name}",
                }
            )
            return PlanningOutcome(
                plan=ActionPlan(
                    intent="play_media",
                    steps=steps,
                    summary=f"Search YouTube for \"{song_name}\"",
                ),
                updated_state=updated,
                is_correction=is_correction,
                resolved_from_context=True,
                context_note=(
                    f"Resolved user's previous song request: searching YouTube in their browser for \"{song_name}\". "
                    "Do NOT claim the song is already playing—tell them you opened YouTube search results for it."
                ),
            )

    # Case C: Correction of a previous media/search request ("No, I meant Shape of You" / "Actually, Ed Sheeran instead")
    if is_correction and not _parse_single_clause(cleaned, next_state)[1]:
        if working_state.last_media_query and len(cleaned.split()) <= 10 and not cleaned.endswith("?"):
            corrected_song = cleaned
            steps = [
                ProposedToolAction(
                    action="search_web",
                    arguments={"query": corrected_song, "engine": "youtube"},
                )
            ]
            updated = next_state.model_copy(
                update={
                    "last_media_query": corrected_song,
                    "active_topic": f"music: {corrected_song}",
                }
            )
            return PlanningOutcome(
                plan=ActionPlan(
                    intent="correction",
                    steps=steps,
                    summary=f"Corrected YouTube search to \"{corrected_song}\"",
                ),
                updated_state=updated,
                is_correction=True,
                resolved_from_context=True,
                context_note=f"User corrected their earlier song request to \"{corrected_song}\". Opening updated YouTube search.",
            )

    # Case D: Multi-step compound instructions (e.g., "Open YouTube and play Perfect by Ed Sheeran",
    #         "Open Notepad and open Calculator", "Open Edge and search for Laravel tutorials")
    clauses = [c.strip() for c in _MULTI_CLAUSE_SPLIT_RE.split(stripped_for_plan) if c.strip()]
    if len(clauses) >= 2:
        steps: list[ProposedToolAction] = []
        clause_intents: list[IntentType] = []
        youtube_mentioned = any(
            re.search(r"\byoutube\b", c, re.IGNORECASE) for c in clauses
        )
        media_query_found: str | None = None
        search_query_found: str | None = None

        for idx, clause in enumerate(clauses):
            c_intent, c_steps, extracted = _parse_single_clause(
                clause,
                next_state,
                youtube_context=youtube_mentioned and idx > 0,
            )
            if c_steps:
                clause_intents.append(c_intent)
                steps.extend(c_steps)
                if c_intent == "play_media" and extracted:
                    media_query_found = extracted
                elif c_intent == "web_search" and extracted:
                    search_query_found = extracted

        if steps:
            if "play_media" in clause_intents:
                final_intent: IntentType = "play_media"
            elif is_correction:
                final_intent = "correction"
            elif len(steps) > 1:
                final_intent = "multi_step"
            else:
                final_intent = clause_intents[0]

            state_patch: dict[str, Any] = {
                "pending_intent": None,
                "pending_question": None,
            }
            if media_query_found:
                state_patch["last_media_query"] = media_query_found
                state_patch["active_topic"] = f"music: {media_query_found}"
            elif search_query_found:
                state_patch["last_search_query"] = search_query_found
                state_patch["active_topic"] = f"search: {search_query_found}"

            updated = next_state.model_copy(update=state_patch)
            context_note = (
                f"Planned {len(steps)} safe desktop step(s) for intent '{final_intent}'."
                + (
                    " Note: browser search results will open—do NOT claim music playback has started."
                    if final_intent == "play_media"
                    else ""
                )
            )
            return PlanningOutcome(
                plan=ActionPlan(
                    intent=final_intent,
                    steps=steps[:5],  # Hard safety cap of 5 steps per turn
                    summary=f"{len(steps[:5])} planned action step(s)",
                ),
                updated_state=updated,
                is_correction=is_correction,
                context_note=context_note,
            )

    # Case E: Single-clause intent parsing + browser follow-up continuity
    single_intent, single_steps, extracted = _parse_single_clause(cleaned, next_state)
    if single_steps:
        browser_was_opened = bool(
            working_state.last_opened_app
            and any(k in working_state.last_opened_app.lower() for k in _BROWSER_APP_KEYWORDS)
        )
        final_intent = "correction" if is_correction else single_intent
        resolved_ctx = False
        note = f"Planned safe desktop action ({single_steps[0].action})."

        if single_intent == "web_search" and browser_was_opened:
            final_intent = "follow_up" if not is_correction else "correction"
            resolved_ctx = True
            note = (
                f"Following up on recently opened browser ({working_state.last_opened_app}): "
                f"searching Google for \"{extracted}\"."
            )
        elif single_intent == "play_media":
            note = (
                f"Opening YouTube search in browser for \"{extracted}\". "
                "Do NOT claim playback already started—tell the user YouTube search results are open."
            )

        state_patch = {"pending_intent": None, "pending_question": None}
        if single_intent == "play_media" and extracted:
            state_patch["last_media_query"] = extracted
            state_patch["active_topic"] = f"music: {extracted}"
        elif single_intent == "web_search" and extracted:
            state_patch["last_search_query"] = extracted
            state_patch["active_topic"] = f"search: {extracted}"

        return PlanningOutcome(
            plan=ActionPlan(
                intent=final_intent,
                steps=single_steps,
                summary=note,
            ),
            updated_state=next_state.model_copy(update=state_patch),
            is_correction=is_correction,
            resolved_from_context=resolved_ctx,
            context_note=note,
        )

    # Case F: Normal conversation (clear stale pending_intent if the user clearly moved to an unrelated question/topic)
    updated = next_state
    if working_state.pending_intent and (raw.endswith("?") or len(raw.split()) >= 8):
        updated = next_state.model_copy(update={"pending_intent": None, "pending_question": None})

    return PlanningOutcome(
        plan=ActionPlan(intent="correction" if is_correction else "conversation", steps=[]),
        updated_state=updated,
        is_correction=is_correction,
    )
