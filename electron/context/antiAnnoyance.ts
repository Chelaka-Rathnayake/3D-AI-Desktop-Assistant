import type {
  AppCategory,
  ContextAwarenessSettings,
  ContextEventType,
  ProactiveFrequency,
} from './types';

export interface ProactiveDecision {
  allowed: boolean;
  reason: string;
}

const FREQUENCY_BASE_MINUTES: Record<ProactiveFrequency, number> = {
  low: 20,
  medium: 10,
  high: 4,
};

/**
 * Parses HH:MM (24-hour) into minutes since midnight [0..1439].
 */
export function parseTimeToMinutes(hhmm: string, fallbackMinutes: number): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!match) return fallbackMinutes;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) {
    return fallbackMinutes;
  }
  return hours * 60 + mins;
}

/**
 * Checks whether `now` falls inside configured quiet hours (supports overnight windows like 22:00-08:00).
 */
export function isWithinQuietHours(
  settings: Pick<
    ContextAwarenessSettings,
    'quietHoursEnabled' | 'quietHoursStart' | 'quietHoursEnd'
  >,
  now: Date = new Date(),
): boolean {
  if (!settings.quietHoursEnabled) return false;
  const start = parseTimeToMinutes(settings.quietHoursStart, 22 * 60);
  const end = parseTimeToMinutes(settings.quietHoursEnd, 8 * 60);
  if (start === end) return false;

  const current = now.getHours() * 60 + now.getMinutes();
  if (start < end) {
    // Daytime range (e.g. 13:00 to 15:00)
    return current >= start && current < end;
  }
  // Overnight range (e.g. 22:00 to 08:00)
  return current >= start || current < end;
}

/**
 * Computes effective cooldown respecting user's explicit minimum, frequency preset,
 * and adaptive backoff when the user dismisses/ignores proactive messages.
 */
export function computeEffectiveCooldownMs(
  settings: Pick<ContextAwarenessSettings, 'proactiveFrequency' | 'minCooldownMinutes'>,
  dismissedStreak: number,
): number {
  const freqMinutes = FREQUENCY_BASE_MINUTES[settings.proactiveFrequency] ?? 10;
  const baseMinutes = Math.max(settings.minCooldownMinutes, freqMinutes);
  // Adaptive backoff: each consecutive dismissal lengthens cooldown by +50%, capped at 3x
  const multiplier = Math.min(3, 1 + Math.max(0, dismissedStreak) * 0.5);
  return Math.round(baseMinutes * multiplier * 60_000);
}

export class AntiAnnoyanceController {
  private lastProactiveAtMs: number | null = null;
  private lastEventTypeAtMs = new Map<ContextEventType, number>();
  private dismissedStreak = 0;

  getDismissedStreak(): number {
    return this.dismissedStreak;
  }

  getNextAllowedAtIso(
    settings: Pick<ContextAwarenessSettings, 'proactiveFrequency' | 'minCooldownMinutes'>,
  ): string | null {
    if (this.lastProactiveAtMs === null) return null;
    const cooldownMs = computeEffectiveCooldownMs(settings, this.dismissedStreak);
    return new Date(this.lastProactiveAtMs + cooldownMs).toISOString();
  }

  recordUserDismissedOrIgnored(): void {
    this.dismissedStreak = Math.min(6, this.dismissedStreak + 1);
  }

  recordUserEngaged(): void {
    this.dismissedStreak = 0;
  }

  reset(): void {
    this.lastProactiveAtMs = null;
    this.lastEventTypeAtMs.clear();
    this.dismissedStreak = 0;
  }

  evaluate(params: {
    eventType: ContextEventType;
    appCategory?: AppCategory;
    isFullscreen: boolean;
    settings: ContextAwarenessSettings;
    nowMs: number;
    isChatActive?: boolean;
  }): ProactiveDecision {
    const { eventType, appCategory, isFullscreen, settings, nowMs, isChatActive } = params;

    if (!settings.enabled) {
      return { allowed: false, reason: 'Context awareness is disabled.' };
    }
    if (settings.paused) {
      return { allowed: false, reason: 'Context awareness is paused.' };
    }
    if (!settings.proactiveMessagesEnabled) {
      return { allowed: false, reason: 'Proactive messages are disabled.' };
    }
    if (settings.doNotDisturb) {
      return { allowed: false, reason: 'Do Not Disturb mode is active.' };
    }
    if (isChatActive) {
      return { allowed: false, reason: 'User is actively chatting.' };
    }
    if (settings.suppressInFullscreen && isFullscreen) {
      return { allowed: false, reason: 'Suppressed during fullscreen application.' };
    }
    if (settings.suppressInMeetings && appCategory === 'meeting') {
      return { allowed: false, reason: 'Suppressed during meeting application.' };
    }
    if (isWithinQuietHours(settings, new Date(nowMs))) {
      return { allowed: false, reason: 'Suppressed during Quiet Hours.' };
    }

    // Only proactive-eligible events should speak aloud
    const speakable: Set<ContextEventType> = new Set([
      'USER_RETURNED',
      'CODING_APP_ACTIVE',
      'LONG_CODING_SESSION',
      'GAME_DETECTED',
      'BROWSER_ACTIVE',
    ]);
    if (!speakable.has(eventType)) {
      return { allowed: false, reason: `Event ${eventType} is silent by design.` };
    }

    // Global minimum cooldown
    const cooldownMs = computeEffectiveCooldownMs(settings, this.dismissedStreak);
    if (this.lastProactiveAtMs !== null && nowMs - this.lastProactiveAtMs < cooldownMs) {
      const remainingSec = Math.ceil((cooldownMs - (nowMs - this.lastProactiveAtMs)) / 1000);
      return {
        allowed: false,
        reason: `Global proactive cooldown active (${remainingSec}s remaining).`,
      };
    }

    // Per-event-type cooldown (at least 1.5x global cooldown so she doesn't repeat the same trigger)
    const lastSame = this.lastEventTypeAtMs.get(eventType);
    const sameTypeCooldownMs = Math.round(cooldownMs * 1.5);
    if (lastSame !== undefined && nowMs - lastSame < sameTypeCooldownMs) {
      return {
        allowed: false,
        reason: `Same event '${eventType}' recently triggered a proactive message.`,
      };
    }

    return { allowed: true, reason: 'Approved for proactive companion interaction.' };
  }

  markProactiveSent(eventType: ContextEventType, nowMs: number): void {
    this.lastProactiveAtMs = nowMs;
    this.lastEventTypeAtMs.set(eventType, nowMs);
  }
}
