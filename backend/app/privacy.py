from __future__ import annotations

import re
from dataclasses import dataclass

# Patterns for secrets, tokens, passwords, and sensitive credentials that must NEVER be stored in memory
_SENSITIVE_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("password", re.compile(r"\b(password|passwd|pwd|passcode|pin\s*code)\s*(is|:|=|to)\b", re.IGNORECASE)),
    ("secret/api key", re.compile(r"\b(api[_\s-]?key|secret[_\s-]?key|access[_\s-]?token|auth[_\s-]?token|bearer|private[_\s-]?key)\b", re.IGNORECASE)),
    ("OpenAI/Anthropic key", re.compile(r"\bsk-[A-Za-z0-9_-]{16,}\b")),
    ("GitHub token", re.compile(r"\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b")),
    ("Google API key", re.compile(r"\bAIza[0-9A-Za-z_-]{20,}\b")),
    ("JWT token", re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b")),
    ("PEM private key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("payment card number", re.compile(r"\b(?:\d[ -]*?){13,16}\b")),
]


@dataclass(frozen=True)
class PrivacyCheckResult:
    allowed: bool
    reason: str | None = None


def check_memory_privacy(content: str) -> PrivacyCheckResult:
    """Rejects memory entries that look like passwords, API keys, tokens, or payment numbers."""
    text = (content or "").strip()
    if not text:
        return PrivacyCheckResult(allowed=False, reason="Memory content cannot be empty.")
    if len(text) > 500:
        return PrivacyCheckResult(allowed=False, reason="Memory entry must be 500 characters or fewer.")

    for label, pattern in _SENSITIVE_PATTERNS:
        if pattern.search(text):
            return PrivacyCheckResult(
                allowed=False,
                reason=f"Blocked for privacy: detected potential {label}. Sensitive credentials are never saved to memory.",
            )

    return PrivacyCheckResult(allowed=True)


# Lightweight explicit preference/fact extractor for proposing *user-approved* memory suggestions.
# Never saves automatically — only suggests candidates for the user to approve or dismiss.
_MEMORY_CANDIDATE_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("preference", re.compile(r"\b(?:i prefer|i like|i love|my favorite|please call me|call me)\s+([^.!?\n]{3,110})", re.IGNORECASE)),
    ("project", re.compile(r"\b(?:i am working on|i'm working on|my project is|i am building|i'm building)\s+([^.!?\n]{3,120})", re.IGNORECASE)),
    ("fact", re.compile(r"\b(?:remember that|my name is|i am studying|i'm studying|i study|i use)\s+([^.!?\n]{3,120})", re.IGNORECASE)),
]


def detect_memory_candidate(user_message: str) -> tuple[str, str] | None:
    """
    Detects whether a user message contains a clear, safe preference/fact/project worth
    offering as an optional memory suggestion (requiring explicit user approval).
    """
    text = (user_message or "").strip()
    if len(text) < 8 or len(text) > 400:
        return None

    if not check_memory_privacy(text).allowed:
        return None

    for category, pattern in _MEMORY_CANDIDATE_PATTERNS:
        match = pattern.search(text)
        if match:
            snippet = match.group(0).strip().rstrip(".,;:")
            if len(snippet) >= 8 and check_memory_privacy(snippet).allowed:
                return (category, snippet)

    return None
