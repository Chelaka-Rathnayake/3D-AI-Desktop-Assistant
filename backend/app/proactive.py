from __future__ import annotations

from collections import deque
import random

from .schemas import EmotionName, PersonalityConfig, ProactiveEventType

_RECENT_PROACTIVE_LINES: deque[str] = deque(maxlen=8)


def build_proactive_prompt(
    event_type: ProactiveEventType,
    app_name: str | None,
    duration_minutes: int | None,
    recent_lines: list[str],
) -> str:
    app_label = (app_name or "your app").strip()[:40]
    mins = max(1, duration_minutes or 1)

    scenario = {
        "CODING_APP_ACTIVE": f"The user just switched to their code editor ({app_label}). Write ONE short, natural companion remark (under 15 words).",
        "LONG_CODING_SESSION": f"The user has been coding in {app_label} for about {mins} minutes straight. Gently suggest taking a quick break or stretching in ONE short friendly sentence (under 16 words).",
        "GAME_DETECTED": f"The user just opened a game ({app_label}). Say ONE short playful 'have fun' line (under 14 words) without nagging.",
        "USER_RETURNED": f"The user just returned to their desktop after being away for about {mins} minute(s). Give ONE warm, natural 'welcome back' line (under 14 words).",
        "BROWSER_ACTIVE": f"The user just switched to their browser ({app_label}). Say ONE very brief, casual companion remark (under 13 words) without assuming what they're browsing.",
    }[event_type]

    avoid_note = ""
    if recent_lines:
        avoid_note = " Avoid repeating any of these recent lines: " + " | ".join(recent_lines[-4:])

    return scenario + avoid_note


def fallback_proactive_line(
    event_type: ProactiveEventType,
    personality: PersonalityConfig,
    app_name: str | None = None,
    duration_minutes: int | None = None,
) -> tuple[str, EmotionName]:
    """
    Personality-weighted, non-repeating contextual companion lines used when the local LLM
    is stopped or when external cloud AI is disabled for background context events.
    """
    app = (app_name or "").strip()[:36]
    mins = max(1, duration_minutes or 45)
    playful = personality.playfulness >= 55
    witty = personality.sarcasm >= 50

    pools: dict[ProactiveEventType, tuple[list[str], EmotionName]] = {
        "CODING_APP_ACTIVE": (
            [
                f"Back in {app or 'your editor'}? Good luck hunting those bugs." if witty else f"Back in {app or 'your editor'}—ready to build something cool.",
                f"{app or 'Code editor'} is open. Don't forget to commit often!",
                f"Coding mode activated in {app or 'your editor'}. I'll be right here if you get stuck.",
                "Fresh coding session—let's keep the bugs to a minimum today." if playful else f"Looks like it's {app or 'coding'} time.",
            ],
            "curious",
        ),
        "LONG_CODING_SESSION": (
            [
                f"You've been coding for ~{mins} minutes—maybe grab some water and stretch?",
                "Quick reminder from your desktop: blink, stretch your shoulders, and take a 2-minute breather.",
                f"Solid {mins}-minute coding streak! A short break might actually help your focus.",
                "Your eyes deserve a quick break from the screen—I'll guard the desktop while you stretch.",
            ],
            "happy",
        ),
        "GAME_DETECTED": (
            [
                f"Gaming time{f' in {app}' if app else ''}? Have fun!",
                f"Ooh, {app or 'game time'}! Good luck—I'll stay out of your way.",
                "Time to unwind! Have a great session and win a round for me." if playful else "Have fun gaming!",
                f"Launching {app or 'a game'}? Enjoy the break!",
            ],
            "playful",
        ),
        "USER_RETURNED": (
            [
                "Welcome back!",
                "Hey, welcome back to the desktop!",
                "Look who's back! Everything's right where you left it." if playful else "Welcome back—hope you had a good break.",
                "Back in action! Let me know if you need anything.",
            ],
            "happy",
        ),
        "BROWSER_ACTIVE": (
            [
                "Browsing time—holler if you need me to look something up.",
                "Exploring the web? I'll just hang out here on your desktop.",
                "Taking a browse? I'll keep an eye on the desktop for you.",
            ],
            "curious",
        ),
    }

    candidates, emotion = pools[event_type]
    fresh = [line for line in candidates if line not in _RECENT_PROACTIVE_LINES]
    chosen = random.choice(fresh if fresh else candidates)
    _RECENT_PROACTIVE_LINES.append(chosen)
    return chosen, emotion


def record_proactive_line(line: str) -> None:
    clean = (line or "").strip()
    if clean:
        _RECENT_PROACTIVE_LINES.append(clean)


def get_recent_proactive_lines() -> list[str]:
    return list(_RECENT_PROACTIVE_LINES)
