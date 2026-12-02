import crypto from 'node:crypto';
import { AntiAnnoyanceController } from './antiAnnoyance';
import { classifyWindowsProcess } from './appClassifier';
import { isWithinQuietHours } from './antiAnnoyance';
import type {
  ContextAwarenessSettings,
  ContextEventRecord,
  ContextEventType,
  ContextOverview,
  ContextPresenceReaction,
  ContextSnapshotInput,
  DetectedAppInfo,
  IdleState,
} from './types';

const MAX_HISTORY_EVENTS = 50;
const MIN_REACTION_INTERVAL_MS = 12_000;

export function createDefaultContextSettings(): ContextAwarenessSettings {
  return {
    enabled: false, // Mandatory privacy rule: strictly opt-in by default
    paused: false,
    foregroundAppDetection: true,
    idleDetection: true,
    proactiveMessagesEnabled: true,
    briefIdleSeconds: 180, // 3 minutes
    awayIdleSeconds: 600, // 10 minutes
    longCodingBreakMinutes: 50,
    proactiveFrequency: 'medium',
    minCooldownMinutes: 10,
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '08:00',
    doNotDisturb: false,
    suppressInFullscreen: true,
    suppressInMeetings: true,
    allowExternalAiForProactive: false, // Never silently send desktop context to external cloud APIs
  };
}

export interface ContextTickResult {
  events: ContextEventRecord[];
  proactiveCandidate: ContextEventRecord | null;
  presenceReaction: ContextPresenceReaction | null;
}

/**
 * Pure, provider-independent Context Awareness Engine.
 * Processes lightweight OS metadata snapshots into structured contextual events,
 * anti-annoyance proactive gating, and throttled VRM presence reactions.
 */
export class ContextAwarenessEngine {
  private readonly antiAnnoyance = new AntiAnnoyanceController();

  private currentApp: DetectedAppInfo | null = null;
  private activeAppStartedMs = 0;
  private codingSessionStartedMs: number | null = null;
  private longCodingNotifiedForSession = false;

  private idleState: IdleState = 'active';
  private idleStartedMs: number | null = null;
  private lastIdleSeconds = 0;
  private lastFullscreen = false;
  private lastReactionAtMs = 0;

  private recentEvents: ContextEventRecord[] = [];

  getAntiAnnoyance(): AntiAnnoyanceController {
    return this.antiAnnoyance;
  }

  clearHistory(): void {
    this.recentEvents = [];
  }

  resetRuntimeState(): void {
    this.currentApp = null;
    this.activeAppStartedMs = 0;
    this.codingSessionStartedMs = null;
    this.longCodingNotifiedForSession = false;
    this.idleState = 'active';
    this.idleStartedMs = null;
    this.lastIdleSeconds = 0;
    this.lastFullscreen = false;
  }

  getOverview(settings: ContextAwarenessSettings, nowMs: number = Date.now()): ContextOverview {
    const monitoringActive = settings.enabled && !settings.paused;
    const currentApp =
      monitoringActive && settings.foregroundAppDetection && this.currentApp
        ? {
            ...this.currentApp,
            durationSeconds: Math.max(
              0,
              Math.floor((nowMs - this.activeAppStartedMs) / 1000),
            ),
          }
        : null;

    return {
      settings,
      monitoringActive,
      currentApp,
      idleState: monitoringActive && settings.idleDetection ? this.idleState : 'active',
      idleSeconds: monitoringActive && settings.idleDetection ? this.lastIdleSeconds : 0,
      isFullscreen: monitoringActive ? this.lastFullscreen : false,
      inQuietHours: isWithinQuietHours(settings, new Date(nowMs)),
      nextProactiveAllowedAt: this.antiAnnoyance.getNextAllowedAtIso(settings),
      dismissedStreak: this.antiAnnoyance.getDismissedStreak(),
      recentEvents: [...this.recentEvents],
    };
  }

  private pushEvent(event: ContextEventRecord): void {
    this.recentEvents = [event, ...this.recentEvents].slice(0, MAX_HISTORY_EVENTS);
  }

  private makeEvent(
    type: ContextEventType,
    summary: string,
    nowMs: number,
    extra: Partial<ContextEventRecord> = {},
  ): ContextEventRecord {
    return {
      id: `ctx_${crypto.randomBytes(5).toString('hex')}`,
      type,
      timestamp: new Date(nowMs).toISOString(),
      summary,
      proactiveTriggered: false,
      ...extra,
    };
  }

  private mapReactionForEvent(
    event: ContextEventRecord,
    nowMs: number,
  ): ContextPresenceReaction | null {
    if (nowMs - this.lastReactionAtMs < MIN_REACTION_INTERVAL_MS) {
      return null;
    }

    switch (event.type) {
      case 'USER_RETURNED':
        this.lastReactionAtMs = nowMs;
        return {
          companionState: (event.durationSeconds ?? 0) >= 600 ? 'SURPRISED' : 'HAPPY',
          companionExpression: (event.durationSeconds ?? 0) >= 600 ? 'surprised' : 'happy',
          reason: 'USER_RETURNED',
        };
      case 'USER_IDLE':
        this.lastReactionAtMs = nowMs;
        return {
          companionState: event.idleState === 'away' ? 'SLEEPING' : 'IDLE',
          companionExpression: event.idleState === 'away' ? 'sleeping' : 'neutral',
          reason: 'USER_IDLE',
        };
      case 'GAME_DETECTED':
        this.lastReactionAtMs = nowMs;
        return {
          companionState: 'REACTING',
          companionExpression: 'smug',
          reason: 'GAME_DETECTED',
        };
      case 'CODING_APP_ACTIVE':
      case 'APP_CHANGED':
        this.lastReactionAtMs = nowMs;
        return {
          companionState: 'CONFUSED',
          companionExpression: 'thinking',
          reason: event.type,
        };
      case 'LONG_CODING_SESSION':
        this.lastReactionAtMs = nowMs;
        return {
          companionState: 'HAPPY',
          companionExpression: 'happy',
          reason: 'LONG_CODING_SESSION',
        };
      default:
        return null;
    }
  }

  /**
   * Evaluates one lightweight observation snapshot.
   * When awareness is disabled or paused, emits nothing and performs no state tracking.
   */
  processSnapshot(
    input: ContextSnapshotInput,
    settings: ContextAwarenessSettings,
    isChatActive: boolean = false,
  ): ContextTickResult {
    if (!settings.enabled || settings.paused) {
      return { events: [], proactiveCandidate: null, presenceReaction: null };
    }

    const { nowMs } = input;
    const emitted: ContextEventRecord[] = [];
    let proactiveCandidate: ContextEventRecord | null = null;
    let presenceReaction: ContextPresenceReaction | null = null;

    // 1. Idle & Return Detection
    if (settings.idleDetection) {
      const idleSec = Math.max(0, Math.floor(input.idleSeconds));
      this.lastIdleSeconds = idleSec;

      const briefThreshold = Math.max(15, settings.briefIdleSeconds);
      const awayThreshold = Math.max(briefThreshold + 30, settings.awayIdleSeconds);

      let nextIdleState: IdleState = 'active';
      if (idleSec >= awayThreshold) {
        nextIdleState = 'away';
      } else if (idleSec >= briefThreshold) {
        nextIdleState = 'briefly_idle';
      }

      if (nextIdleState !== this.idleState) {
        if (nextIdleState === 'active' && this.idleState !== 'active') {
          const awayDurationSec =
            this.idleStartedMs !== null
              ? Math.max(briefThreshold, Math.floor((nowMs - this.idleStartedMs) / 1000))
              : briefThreshold;
          this.idleState = 'active';
          this.idleStartedMs = null;

          const ev = this.makeEvent(
            'USER_RETURNED',
            `User returned after ${Math.max(1, Math.round(awayDurationSec / 60))} min idle.`,
            nowMs,
            { idleState: 'active', durationSeconds: awayDurationSec },
          );
          emitted.push(ev);
        } else {
          if (this.idleState === 'active') {
            this.idleStartedMs = nowMs - idleSec * 1000;
          }
          this.idleState = nextIdleState;
          // Reset continuous coding timer while away
          if (nextIdleState === 'away') {
            this.codingSessionStartedMs = null;
            this.longCodingNotifiedForSession = false;
          }
          const ev = this.makeEvent(
            'USER_IDLE',
            nextIdleState === 'away'
              ? `User away (${Math.round(idleSec / 60)} min inactive).`
              : `User briefly idle (${idleSec}s inactive).`,
            nowMs,
            { idleState: nextIdleState, durationSeconds: idleSec },
          );
          emitted.push(ev);
        }
      }
    }

    // 2. Foreground Application Detection (metadata only — process name & fullscreen flag)
    if (settings.foregroundAppDetection && input.processName) {
      const classified = classifyWindowsProcess(input.processName);
      const isFullscreen = Boolean(input.isFullscreen);

      // Ignore Aira's own Electron window so interacting with Aira doesn't spam APP_CHANGED
      if (classified.category !== 'self' && classified.processName) {
        const prevProc = this.currentApp?.processName.toLowerCase() ?? '';
        const nextProc = classified.processName.toLowerCase();

        if (nextProc !== prevProc) {
          this.activeAppStartedMs = nowMs;
          this.currentApp = {
            processName: classified.processName,
            displayName: classified.displayName,
            category: classified.category,
            isFullscreen,
            sinceIso: new Date(nowMs).toISOString(),
            durationSeconds: 0,
          };

          if (classified.category !== 'system') {
            emitted.push(
              this.makeEvent(
                'APP_CHANGED',
                `Switched to ${classified.displayName} (${classified.category}).`,
                nowMs,
                {
                  appName: classified.displayName,
                  appCategory: classified.category,
                },
              ),
            );
          }

          if (classified.category === 'coding') {
            if (this.codingSessionStartedMs === null) {
              this.codingSessionStartedMs = nowMs;
              this.longCodingNotifiedForSession = false;
            }
            emitted.push(
              this.makeEvent(
                'CODING_APP_ACTIVE',
                `Coding in ${classified.displayName}.`,
                nowMs,
                {
                  appName: classified.displayName,
                  appCategory: 'coding',
                },
              ),
            );
          } else if (classified.category === 'game') {
            this.codingSessionStartedMs = null;
            this.longCodingNotifiedForSession = false;
            emitted.push(
              this.makeEvent(
                'GAME_DETECTED',
                `Detected game: ${classified.displayName}.`,
                nowMs,
                {
                  appName: classified.displayName,
                  appCategory: 'game',
                },
              ),
            );
          } else if (classified.category === 'browser') {
            emitted.push(
              this.makeEvent(
                'BROWSER_ACTIVE',
                `Browsing with ${classified.displayName}.`,
                nowMs,
                {
                  appName: classified.displayName,
                  appCategory: 'browser',
                },
              ),
            );
          } else if (classified.category === 'meeting') {
            emitted.push(
              this.makeEvent(
                'MEETING_ACTIVE',
                `Meeting app active: ${classified.displayName}.`,
                nowMs,
                {
                  appName: classified.displayName,
                  appCategory: 'meeting',
                },
              ),
            );
          }
        } else if (this.currentApp) {
          this.currentApp = {
            ...this.currentApp,
            isFullscreen,
            durationSeconds: Math.max(0, Math.floor((nowMs - this.activeAppStartedMs) / 1000)),
          };

          // Check long continuous coding session -> gentle break reminder
          if (
            this.currentApp.category === 'coding' &&
            this.idleState === 'active' &&
            this.codingSessionStartedMs !== null &&
            !this.longCodingNotifiedForSession
          ) {
            const codingMinutes = (nowMs - this.codingSessionStartedMs) / 60_000;
            if (codingMinutes >= Math.max(15, settings.longCodingBreakMinutes)) {
              this.longCodingNotifiedForSession = true;
              emitted.push(
                this.makeEvent(
                  'LONG_CODING_SESSION',
                  `Continuous coding session (${Math.round(codingMinutes)} min in ${this.currentApp.displayName}).`,
                  nowMs,
                  {
                    appName: this.currentApp.displayName,
                    appCategory: 'coding',
                    durationSeconds: Math.round(codingMinutes * 60),
                  },
                ),
              );
            }
          }
        }

        if (isFullscreen && !this.lastFullscreen) {
          emitted.push(
            this.makeEvent(
              'FULLSCREEN_APP_ACTIVE',
              `Fullscreen app active (${classified.displayName}) — proactive messages suppressed.`,
              nowMs,
              {
                appName: classified.displayName,
                appCategory: classified.category,
              },
            ),
          );
        }
        this.lastFullscreen = isFullscreen;
      }
    }

    // 3. Evaluate Anti-Annoyance Gate & Passive VRM Reactions for emitted events
    for (const ev of emitted) {
      if (!proactiveCandidate) {
        const decision = this.antiAnnoyance.evaluate({
          eventType: ev.type,
          appCategory: ev.appCategory ?? this.currentApp?.category,
          isFullscreen: this.lastFullscreen,
          settings,
          nowMs,
          isChatActive,
        });
        if (decision.allowed) {
          ev.proactiveTriggered = true;
          this.antiAnnoyance.markProactiveSent(ev.type, nowMs);
          proactiveCandidate = ev;
        } else {
          ev.suppressedReason = decision.reason;
        }
      }

      if (!presenceReaction && !this.lastFullscreen) {
        presenceReaction = this.mapReactionForEvent(ev, nowMs);
      }

      this.pushEvent(ev);
    }

    return {
      events: emitted,
      proactiveCandidate,
      presenceReaction,
    };
  }
}
