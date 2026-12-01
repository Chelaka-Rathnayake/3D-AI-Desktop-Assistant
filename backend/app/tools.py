from __future__ import annotations

import json
import re
from typing import Any

from .schemas import AllowedToolAction, ProposedToolAction

ALLOWED_TOOLS: tuple[AllowedToolAction, ...] = (
    "open_application",
    "open_folder",
    "open_file",
    "search_files",
    "open_url",
    "search_web",
)

_ALLOWED_TOOL_SET: set[str] = set(ALLOWED_TOOLS)

TOOL_SYSTEM_INSTRUCTIONS = """Windows Desktop Actions (Safe Tool-Calling):
- You can perform ONLY these 6 controlled Windows desktop actions when the user clearly asks:
  1. open_application: {"action": "open_application", "arguments": {"application": "<app name, e.g. Calculator, Notepad, Visual Studio Code, Chrome, Edge>"}}
  2. open_folder: {"action": "open_folder", "arguments": {"folder": "<Downloads | Documents | Desktop | Pictures | Music | Videos | approved folder path>"}}
  3. open_file: {"action": "open_file", "arguments": {"path": "<file path inside an approved folder>"}}
  4. search_files: {"action": "search_files", "arguments": {"query": "<filename or keyword>", "directory": "<optional folder name>"}}
  5. open_url: {"action": "open_url", "arguments": {"url": "<https://website.com>"}}
  6. search_web: {"action": "search_web", "arguments": {"query": "<Google search query>"}}
- NEVER generate or attempt to run shell commands, PowerShell, CMD, Python code execution, or destructive file operations (delete/move/overwrite).
- When performing one of these 6 actions:
  1. Write a short, natural in-character reply FIRST (e.g., "[emotion:playful] Opening Chrome. What are we searching for?").
  2. Append ONE structured tool tag at the very end of your reply in this exact format:
     [tool:{"action":"open_application","arguments":{"application":"Chrome"}}]
- Do NOT include a [tool:...] tag for normal conversation, questions, explanations, or unsupported/destructive requests."""

_TOOL_PREFIX_RE = re.compile(r"\[tool\s*:\s*", re.IGNORECASE)
_FENCED_ACTION_RE = re.compile(
    r"```(?:json)?\s*(\{\s*\"action\"\s*:.*?\})\s*```",
    re.IGNORECASE | re.DOTALL,
)

_KNOWN_FOLDER_ALIASES: dict[str, str] = {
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

_NEGATIVE_OR_QUESTION_RE = re.compile(
    r"\b(?:don't|do\s+not|never|stop|cancel|how\s+to|how\s+do\s+i|what\s+is|explain|why\s+does)\b",
    re.IGNORECASE,
)

_GREETING_PREFIX_RE = re.compile(
    r"^(?:(?:hey|hi|yo|ok|okay)\s+)?(?:aira[\s,:-]+)?(?:please\s+)?(?:(?:can|could|would|will)\s+you\s+)?(?:please\s+)?",
    re.IGNORECASE,
)


def validate_tool_payload(payload: Any) -> ProposedToolAction | None:
    """Strictly validates a decoded JSON object against the 6 allowlisted actions."""
    if not isinstance(payload, dict):
        return None
    action = payload.get("action")
    if not isinstance(action, str):
        return None
    action_clean = action.strip()
    if action_clean not in _ALLOWED_TOOL_SET:
        return None

    raw_args = payload.get("arguments", {})
    if not isinstance(raw_args, dict):
        return None

    clean_args: dict[str, Any] = {}
    for key, val in raw_args.items():
        if isinstance(key, str) and isinstance(val, (str, int, float, bool)):
            clean_args[key.strip()] = val.strip() if isinstance(val, str) else val

    # Verify required argument for each allowlisted tool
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

    return ProposedToolAction(
        action=action_clean,  # type: ignore[arg-type]
        arguments=clean_args,
    )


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


def parse_and_strip_tool_tag(text: str) -> tuple[str, ProposedToolAction | None]:
    """
    Extracts and removes a [tool:{...}] tag (or standalone fenced action JSON) from an LLM reply.
    Invalid or disallowed tool actions are still stripped so raw JSON never leaks into chat.
    """
    if not text:
        return "", None

    proposed: ProposedToolAction | None = None
    cleaned = text

    # 1. Scan for [tool:{...}] tags (balanced braces to safely support URLs and nested quotes)
    while True:
        match = _TOOL_PREFIX_RE.search(cleaned)
        if not match:
            break
        brace_start = cleaned.find("{", match.end())
        if brace_start == -1:
            # Strip malformed trailing [tool:...
            cleaned = cleaned[: match.start()].rstrip()
            break

        balanced = _extract_balanced_json_object(cleaned, brace_start)
        if not balanced:
            cleaned = cleaned[: match.start()].rstrip()
            break

        json_str, after_brace = balanced
        end_idx = after_brace
        # Consume optional whitespace and closing ']'
        while end_idx < len(cleaned) and cleaned[end_idx].isspace():
            end_idx += 1
        if end_idx < len(cleaned) and cleaned[end_idx] == "]":
            end_idx += 1

        if proposed is None:
            try:
                decoded = json.loads(json_str)
                proposed = validate_tool_payload(decoded)
            except json.JSONDecodeError:
                proposed = None

        cleaned = (cleaned[: match.start()] + " " + cleaned[end_idx:]).strip()

    # 2. Fallback: fenced JSON block containing {"action": ..., "arguments": ...}
    if proposed is None:
        fenced = _FENCED_ACTION_RE.search(cleaned)
        if fenced:
            try:
                decoded = json.loads(fenced.group(1))
                validated = validate_tool_payload(decoded)
                if validated is not None:
                    proposed = validated
                    cleaned = (cleaned[: fenced.start()] + " " + cleaned[fenced.end() :]).strip()
            except json.JSONDecodeError:
                pass

    # 3. Fallback: entire reply is a raw JSON action object
    if proposed is None and cleaned.startswith("{") and cleaned.endswith("}"):
        try:
            decoded = json.loads(cleaned)
            validated = validate_tool_payload(decoded)
            if validated is not None:
                proposed = validated
                cleaned = ""
        except json.JSONDecodeError:
            pass

    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned).strip()
    return cleaned, proposed


def detect_explicit_tool_intent(user_message: str) -> ProposedToolAction | None:
    """
    Safe deterministic intent parser used ONLY as a fallback when a lightweight local model
    omits the [tool:...] tag on an unambiguous imperative Windows desktop request.
    Never triggers on questions, explanations, negative commands, or destructive phrasing.
    """
    raw = (user_message or "").strip()
    if not raw or len(raw) > 260:
        return None
    if _NEGATIVE_OR_QUESTION_RE.search(raw):
        return None

    normalized = _GREETING_PREFIX_RE.sub("", raw).strip()
    normalized = normalized.rstrip(".!?").strip()
    if not normalized:
        return None

    # 1. Explicit Google / web search
    web_search = re.match(
        r"^(?:(?:search\s+(?:google|the\s+web|online)\s+for)|(?:google\s+search(?:\s+for)?)|(?:google)|(?:look\s+up\s+online))\s+(.+)$",
        normalized,
        re.IGNORECASE,
    )
    if web_search:
        query = web_search.group(1).strip().strip("\"'")
        if query:
            return ProposedToolAction(action="search_web", arguments={"query": query})

    # 2. Explicit file search in approved directories
    file_search = re.match(
        r"^(?:search|find|look)\s+(?:for\s+)?(?:my\s+)?files?\s+(?:named\s+|called\s+|matching\s+|for\s+)?(.+?)(?:\s+in\s+(?:my\s+)?(downloads|documents|desktop|pictures|music|videos|home)(?:\s+folder)?)?$",
        normalized,
        re.IGNORECASE,
    )
    if file_search:
        query = file_search.group(1).strip().strip("\"'")
        directory = file_search.group(2)
        if query:
            args: dict[str, Any] = {"query": query}
            if directory:
                args["directory"] = _KNOWN_FOLDER_ALIASES.get(directory.lower(), directory)
            return ProposedToolAction(action="search_files", arguments=args)

    # 3. Open URL (explicit http/https or clear domain)
    url_match = re.match(
        r"^(?:open|visit|go\s+to|browse(?:\s+to)?)\s+(?:the\s+website\s+|website\s+|url\s+)?((?:https?://\S+)|(?:www\.\S+)|(?:[a-z0-9-]+\.(?:com|org|net|io|dev|edu|gov|ai|co|gg|tv|me)(?:/\S*)?))$",
        normalized,
        re.IGNORECASE,
    )
    if url_match:
        target_url = url_match.group(1).strip().strip("\"'")
        if target_url:
            return ProposedToolAction(action="open_url", arguments={"url": target_url})

    # 4. Open explicit Windows file path (e.g. "open file C:\Users\...\notes.txt")
    file_path_match = re.match(
        r"^(?:open|show|view)\s+(?:the\s+)?(?:file\s+)?([a-zA-Z]:\\[^\n\"']+\.[a-zA-Z0-9]{1,8})$",
        normalized,
        re.IGNORECASE,
    )
    if file_path_match:
        return ProposedToolAction(
            action="open_file",
            arguments={"path": file_path_match.group(1).strip()},
        )

    # 5. Open explicit Windows folder path (e.g. "open folder C:\Users\...\Documents")
    folder_path_match = re.match(
        r"^(?:open|show)\s+(?:the\s+)?(?:folder|directory)\s+([a-zA-Z]:\\[^\n\"']+)$",
        normalized,
        re.IGNORECASE,
    )
    if folder_path_match:
        return ProposedToolAction(
            action="open_folder",
            arguments={"folder": folder_path_match.group(1).strip()},
        )

    # 6. Open known Windows folder by name ("open downloads", "open my documents folder", "open desktop")
    folder_name_match = re.match(
        r"^(?:open|show)\s+(?:the\s+|my\s+)?(downloads?|documents?|my\s+documents|desktop|pictures|photos|music|videos|home)(?:\s+(?:folder|directory))?$",
        normalized,
        re.IGNORECASE,
    )
    if folder_name_match:
        key = folder_name_match.group(1).strip().lower()
        canonical = _KNOWN_FOLDER_ALIASES.get(key)
        if canonical:
            return ProposedToolAction(action="open_folder", arguments={"folder": canonical})

    # 7. Open / launch application ("open calculator", "open vs code", "launch chrome", "start notepad")
    app_match = re.match(
        r"^(?:open|launch|start|run)\s+(?:the\s+)?(?:app\s+|application\s+)?([a-zA-Z0-9][a-zA-Z0-9 .+\-_]{1,50})$",
        normalized,
        re.IGNORECASE,
    )
    if app_match:
        candidate = app_match.group(1).strip()
        lower = candidate.lower()
        # Avoid hijacking generic non-app phrases like "open a conversation" or "open up"
        blocked_targets = {
            "up",
            "it",
            "this",
            "that",
            "a chat",
            "a conversation",
            "a file",
            "a folder",
            "a website",
            "the door",
            "your mind",
        }
        if lower not in blocked_targets and not lower.startswith("a ") and not lower.startswith("an "):
            return ProposedToolAction(
                action="open_application",
                arguments={"application": candidate},
            )

    return None


def extract_tool_call_and_clean_reply(
    raw_reply: str,
    user_message: str,
) -> tuple[str, ProposedToolAction | None]:
    """
    Extracts a validated ProposedToolAction from the LLM reply (stripping raw tool tags),
    or falls back to deterministic intent detection for explicit user desktop commands.
    """
    cleaned, proposed = parse_and_strip_tool_tag(raw_reply)
    if proposed is None:
        proposed = detect_explicit_tool_intent(user_message)
    return cleaned, proposed


def default_action_reply(proposed: ProposedToolAction) -> str:
    """Provides a natural in-character reply if the model emitted only a tool tag."""
    if proposed.action == "open_application":
        app = proposed.arguments.get("application", "that app")
        return f"On it—opening {app} for you."
    if proposed.action == "open_folder":
        folder = proposed.arguments.get("folder", "that folder")
        return f"Opening your {folder} folder now."
    if proposed.action == "open_file":
        return "I've prepared to open that file—let's check permissions first."
    if proposed.action == "search_files":
        query = proposed.arguments.get("query", "")
        return f"Searching your approved folders for \"{query}\" now."
    if proposed.action == "open_url":
        return "Opening that link in your browser now."
    if proposed.action == "search_web":
        query = proposed.arguments.get("query", "")
        return f"Pulling up a Google search for \"{query}\"."
    return "Handling that desktop action for you now."
