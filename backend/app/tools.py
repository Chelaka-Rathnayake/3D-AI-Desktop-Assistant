from __future__ import annotations

import json
import re
from typing import Any

from .planner import KNOWN_WEBSITE_MAP, is_safe_app_entity, plan_user_turn
from .schemas import (
    ActionPlan,
    AllowedToolAction,
    ConversationWorkingState,
    IntentType,
    ProposedToolAction,
)

ALLOWED_TOOLS: tuple[AllowedToolAction, ...] = (
    "open_application",
    "open_folder",
    "open_file",
    "search_files",
    "open_url",
    "search_web",
)

_ALLOWED_TOOL_SET: set[str] = set(ALLOWED_TOOLS)
_ALLOWED_INTENT_SET: set[str] = {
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
}

TOOL_SYSTEM_INSTRUCTIONS = """Windows Desktop Actions (Safe Structured Tool-Calling):
- You can propose ONLY these 6 safe Windows actions when the user clearly wants a desktop/browser action:
  1. open_application: {"action": "open_application", "arguments": {"application": "<clean app name ONLY, e.g. Calculator, Notepad, Visual Studio Code, Google Chrome, Microsoft Edge>"}}
  2. open_folder: {"action": "open_folder", "arguments": {"folder": "<Downloads | Documents | Desktop | Pictures | Music | Videos | approved folder path>"}}
  3. open_file: {"action": "open_file", "arguments": {"path": "<file path inside an approved folder>"}}
  4. search_files: {"action": "search_files", "arguments": {"query": "<filename or keyword>", "directory": "<optional folder name>"}}
  5. open_url: {"action": "open_url", "arguments": {"url": "<https://website.com>"}}
  6. search_web: {"action": "search_web", "arguments": {"query": "<search query>", "engine": "<google | youtube>"}}
- NEVER pass a full sentence or website name (like "YouTube") to open_application. Use open_url or search_web instead.
- NEVER generate or attempt shell commands, PowerShell, CMD, Python code execution, or destructive file operations.
- NEVER claim music or video playback already started—only say you opened YouTube/browser search results.
- For a single action, append at the end of your reply:
  [tool:{"action":"open_application","arguments":{"application":"Notepad"}}]
- For a multi-step sequence (max 5 steps), append at the end of your reply:
  [plan:{"intent":"play_media","steps":[{"action":"open_url","arguments":{"url":"https://www.youtube.com"}},{"action":"search_web","arguments":{"query":"Perfect Ed Sheeran official music video","engine":"youtube"}}]}]
- Do NOT emit [tool:...] or [plan:...] for ordinary conversation, questions, explanations, or unsupported requests."""

_TAG_PREFIX_RE = re.compile(r"\[(tool|plan)\s*:\s*", re.IGNORECASE)
_PSEUDO_FUNC_TAG_RE = re.compile(
    r"\[(?:open_application|open_folder|open_file|search_files|open_url|search_web)\s*\([^\]]*\)\]",
    re.IGNORECASE,
)
_FENCED_JSON_RE = re.compile(
    r"```(?:json)?\s*(\{\s*\"(?:action|intent|steps)\"\s*:.*?\})\s*```",
    re.IGNORECASE | re.DOTALL,
)


def validate_tool_payload(payload: Any) -> ProposedToolAction | None:
    """Strictly validates a decoded JSON object against the 6 allowlisted actions and safe entity rules."""
    if not isinstance(payload, dict):
        return None
    action = payload.get("action")
    if not isinstance(action, str):
        return None
    action_clean = action.strip()
    if action_clean not in _ALLOWED_TOOL_SET:
        return None

    # Support shorthand keys directly on step dict (e.g. {"action": "open_url", "url": "..."})
    raw_args = payload.get("arguments")
    if not isinstance(raw_args, dict):
        raw_args = {k: v for k, v in payload.items() if k != "action"}

    clean_args: dict[str, Any] = {}
    for key, val in raw_args.items():
        if isinstance(key, str) and isinstance(val, (str, int, float, bool)):
            clean_args[key.strip()] = val.strip() if isinstance(val, str) else val

    required_key = {
        "open_application": "application",
        "open_folder": "folder",
        "open_file": "path",
        "search_files": "query",
        "open_url": "url",
        "search_web": "query",
    }[action_clean]

    req_val = clean_args.get(required_key)
    if not isinstance(req_val, str) or not req_val.strip():
        return None

    # Guard against LLM passing a known website or whole sentence into open_application
    if action_clean == "open_application":
        lower_app = req_val.lower()
        if lower_app in KNOWN_WEBSITE_MAP:
            return ProposedToolAction(
                action="open_url",
                arguments={"url": KNOWN_WEBSITE_MAP[lower_app]},
            )
        if not is_safe_app_entity(req_val):
            return None

    if action_clean == "search_web":
        engine = str(clean_args.get("engine", "google")).lower().strip()
        clean_args["engine"] = "youtube" if engine == "youtube" else "google"

    return ProposedToolAction(
        action=action_clean,  # type: ignore[arg-type]
        arguments=clean_args,
    )


def validate_plan_payload(payload: Any) -> ActionPlan | None:
    """Validates a structured multi-step plan payload against the 6 allowlisted actions."""
    if not isinstance(payload, dict):
        return None
    raw_steps = payload.get("steps")
    if not isinstance(raw_steps, list):
        single = validate_tool_payload(payload)
        if single is not None:
            return ActionPlan(intent=_infer_intent_from_steps([single]), steps=[single])
        return None

    validated_steps: list[ProposedToolAction] = []
    for item in raw_steps[:5]:
        step = validate_tool_payload(item)
        if step is not None:
            validated_steps.append(step)

    if not validated_steps:
        return None

    raw_intent = str(payload.get("intent", "")).strip().lower()
    intent: IntentType = (
        raw_intent  # type: ignore[assignment]
        if raw_intent in _ALLOWED_INTENT_SET
        else _infer_intent_from_steps(validated_steps)
    )
    return ActionPlan(
        intent=intent,
        steps=validated_steps,
        summary=str(payload.get("summary", "")).strip()[:200],
    )


def _infer_intent_from_steps(steps: list[ProposedToolAction]) -> IntentType:
    if not steps:
        return "conversation"
    if len(steps) > 1:
        if any(
            s.action == "search_web" and s.arguments.get("engine") == "youtube"
            for s in steps
        ):
            return "play_media"
        return "multi_step"
    first = steps[0]
    if first.action == "open_application":
        return "open_application"
    if first.action in ("open_folder", "open_file", "search_files"):
        return "file_folder"
    if first.action == "open_url":
        return "browser_navigation"
    if first.action == "search_web":
        return "play_media" if first.arguments.get("engine") == "youtube" else "web_search"
    return "conversation"


def _extract_balanced_json_object(text: str, start_idx: int) -> tuple[str, int] | None:
    """Finds a balanced JSON object starting at text[start_idx] == '{'."""
    if start_idx >= len(text) or text[start_idx] != "{":
        return None

    depth = 0
    in_string = False
    escaped = False

    for idx in range(start_idx, len(text)):
        ch = text[idx]
        if in_string:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
        else:
            if ch == '"':
                in_string = True
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    return text[start_idx : idx + 1], idx + 1

    return None


def parse_and_strip_tool_or_plan(text: str) -> tuple[str, ActionPlan | None]:
    """
    Extracts and removes [tool:{...}] or [plan:{...}] tags (or standalone fenced action JSON)
    from an LLM reply. Disallowed or malformed tags are stripped so raw JSON never leaks into chat.
    """
    if not text:
        return "", None

    extracted_plan: ActionPlan | None = None
    cleaned = text

    while True:
        match = _TAG_PREFIX_RE.search(cleaned)
        if not match:
            break
        brace_start = cleaned.find("{", match.end())
        if brace_start == -1:
            cleaned = cleaned[: match.start()].rstrip()
            break

        balanced = _extract_balanced_json_object(cleaned, brace_start)
        if not balanced:
            cleaned = cleaned[: match.start()].rstrip()
            break

        json_str, after_brace = balanced
        end_idx = after_brace
        while end_idx < len(cleaned) and cleaned[end_idx].isspace():
            end_idx += 1
        if end_idx < len(cleaned) and cleaned[end_idx] == "]":
            end_idx += 1

        if extracted_plan is None:
            try:
                decoded = json.loads(json_str)
                extracted_plan = validate_plan_payload(decoded)
            except json.JSONDecodeError:
                extracted_plan = None

        cleaned = (cleaned[: match.start()] + " " + cleaned[end_idx:]).strip()

    if extracted_plan is None:
        fenced = _FENCED_JSON_RE.search(cleaned)
        if fenced:
            try:
                decoded = json.loads(fenced.group(1))
                validated = validate_plan_payload(decoded)
                if validated is not None:
                    extracted_plan = validated
                    cleaned = (cleaned[: fenced.start()] + " " + cleaned[fenced.end() :]).strip()
            except json.JSONDecodeError:
                pass

    if extracted_plan is None and cleaned.startswith("{") and cleaned.endswith("}"):
        try:
            decoded = json.loads(cleaned)
            validated = validate_plan_payload(decoded)
            if validated is not None:
                extracted_plan = validated
                cleaned = ""
        except json.JSONDecodeError:
            pass

    cleaned = _PSEUDO_FUNC_TAG_RE.sub("", cleaned)
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned).strip()
    return cleaned, extracted_plan


# Backwards-compatible aliases used by existing Phase 5 tests
def parse_and_strip_tool_tag(text: str) -> tuple[str, ProposedToolAction | None]:
    cleaned, plan = parse_and_strip_tool_or_plan(text)
    first = plan.steps[0] if plan and plan.steps else None
    return cleaned, first


def detect_explicit_tool_intent(user_message: str) -> ProposedToolAction | None:
    outcome = plan_user_turn(user_message, ConversationWorkingState())
    return outcome.plan.steps[0] if outcome.plan.steps else None


def extract_tool_call_and_clean_reply(
    raw_reply: str,
    user_message: str,
) -> tuple[str, ProposedToolAction | None]:
    cleaned, plan = parse_and_strip_tool_or_plan(raw_reply)
    if plan and plan.steps:
        return cleaned, plan.steps[0]
    fallback = detect_explicit_tool_intent(user_message)
    return cleaned, fallback


def default_action_reply(proposed: ProposedToolAction) -> str:
    """Provides a concise, honest in-character reply if the model emitted only a tool/plan tag."""
    if proposed.action == "open_application":
        app = proposed.arguments.get("application", "that app")
        return f"Opening {app}."
    if proposed.action == "open_folder":
        folder = proposed.arguments.get("folder", "that folder")
        return f"Opening your {folder} folder."
    if proposed.action == "open_file":
        return "Ready to open that file once you approve."
    if proposed.action == "search_files":
        query = proposed.arguments.get("query", "")
        return f"Searching your approved folders for \"{query}\"."
    if proposed.action == "open_url":
        return "Opening that page in your browser."
    if proposed.action == "search_web":
        query = proposed.arguments.get("query", "")
        engine = str(proposed.arguments.get("engine", "google")).lower()
        if engine == "youtube":
            return f"Opening YouTube search results for \"{query}\"."
        return f"Searching Google for \"{query}\"."
    return "Running that desktop action now."


def default_plan_reply(plan: ActionPlan) -> str:
    if plan.needs_clarification and plan.clarification_question:
        return plan.clarification_question
    if not plan.steps:
        return ""
    if len(plan.steps) == 1:
        return default_action_reply(plan.steps[0])
    if plan.intent == "play_media":
        query_step = next((s for s in plan.steps if s.action == "search_web"), None)
        q = query_step.arguments.get("query", "that track") if query_step else "that track"
        return f"Opening YouTube and searching for \"{q}\" in your browser."
    return f"Running {len(plan.steps)} desktop steps in order now."
