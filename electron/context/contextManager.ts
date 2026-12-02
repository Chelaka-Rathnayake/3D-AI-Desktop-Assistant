import fs from 'node:fs';
import path from 'node:path';
import { ContextAwarenessEngine, createDefaultContextSettings } from './contextEngine';
import type {
  ContextAwarenessSettings,
  ContextAwarenessSettingsPatch,
  ContextEventRecord,
  ContextOverview,
  ContextPresenceReaction,
  ProactiveFrequency,
} from './types';
import { type ForegroundDetector, WindowsForegroundDetector } from './windowsForeground';

const SETTINGS_FILE = 'context-awareness-settings.json';
const POLL_INTERVAL_MS = 2000;

const VALID_FREQUENCIES: readonly ProactiveFrequency[] = ['low', 'medium', 'high'] as const;

export interface ContextManagerOptions {
  dataDir: string;
  detector?: ForegroundDetector;
  getIdleSeconds: () => number;
  isChatActive?: () => boolean;
  onOverviewChanged?: (overview: ContextOverview) => void;
  onPresenceReaction?: (reaction: ContextPresenceReaction) => void;
  onProactiveCandidate?: (event: ContextEventRecord, settings: ContextAwarenessSettings) => void;
  pollIntervalMs?: number;
}

/**
 * Manages persisted opt-in Context Awareness settings (strictly separate from Desktop Automation),
 * lightweight polling lifecycle, Windows foreground process metadata detection, and idle tracking.
 */
export class ContextAwarenessManager {
  private readonly dataDir: string;
  private readonly detector: ForegroundDetector;
  private readonly getIdleSeconds: () => number;
  private readonly isChatActive: () => boolean;
  private readonly onOverviewChanged?: (overview: ContextOverview) => void;
  private readonly onPresenceReaction?: (reaction: ContextPresenceReaction) => void;
  private readonly onProactiveCandidate?: (
    event: ContextEventRecord,
    settings: ContextAwarenessSettings,
  ) => void;
  private readonly pollIntervalMs: number;

  private readonly engine = new ContextAwarenessEngine();
  private pollTimer: NodeJS.Timeout | null = null;
  private pollingInFlight = false;

  constructor(options: ContextManagerOptions) {
    this.dataDir = options.dataDir;
    this.detector = options.detector ?? new WindowsForegroundDetector();
    this.getIdleSeconds = options.getIdleSeconds;
    this.isChatActive = options.isChatActive ?? (() => false);
    this.onOverviewChanged = options.onOverviewChanged;
    this.onPresenceReaction = options.onPresenceReaction;
    this.onProactiveCandidate = options.onProactiveCandidate;
    this.pollIntervalMs = options.pollIntervalMs ?? POLL_INTERVAL_MS;
  }

  private getSettingsPath(): string {
    return path.join(this.dataDir, SETTINGS_FILE);
  }

  loadSettings(): ContextAwarenessSettings {
    const defaults = createDefaultContextSettings();
    const filePath = this.getSettingsPath();
    if (!fs.existsSync(filePath)) {
      return defaults;
    }

    try {
      const parsed = JSON.parse(
        fs.readFileSync(filePath, 'utf-8'),
      ) as Partial<ContextAwarenessSettings>;

      return {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : defaults.enabled,
        paused: typeof parsed.paused === 'boolean' ? parsed.paused : defaults.paused,
        foregroundAppDetection:
          typeof parsed.foregroundAppDetection === 'boolean'
            ? parsed.foregroundAppDetection
            : defaults.foregroundAppDetection,
        idleDetection:
          typeof parsed.idleDetection === 'boolean'
            ? parsed.idleDetection
            : defaults.idleDetection,
        proactiveMessagesEnabled:
          typeof parsed.proactiveMessagesEnabled === 'boolean'
            ? parsed.proactiveMessagesEnabled
            : defaults.proactiveMessagesEnabled,
        briefIdleSeconds: Number.isFinite(parsed.briefIdleSeconds)
          ? Math.max(15, Math.min(3600, Math.round(Number(parsed.briefIdleSeconds))))
          : defaults.briefIdleSeconds,
        awayIdleSeconds: Number.isFinite(parsed.awayIdleSeconds)
          ? Math.max(60, Math.min(7200, Math.round(Number(parsed.awayIdleSeconds))))
          : defaults.awayIdleSeconds,
        longCodingBreakMinutes: Number.isFinite(parsed.longCodingBreakMinutes)
          ? Math.max(15, Math.min(240, Math.round(Number(parsed.longCodingBreakMinutes))))
          : defaults.longCodingBreakMinutes,
        proactiveFrequency:
          typeof parsed.proactiveFrequency === 'string' &&
          (VALID_FREQUENCIES as readonly string[]).includes(parsed.proactiveFrequency)
            ? (parsed.proactiveFrequency as ProactiveFrequency)
            : defaults.proactiveFrequency,
        minCooldownMinutes: Number.isFinite(parsed.minCooldownMinutes)
          ? Math.max(1, Math.min(180, Math.round(Number(parsed.minCooldownMinutes))))
          : defaults.minCooldownMinutes,
        quietHoursEnabled:
          typeof parsed.quietHoursEnabled === 'boolean'
            ? parsed.quietHoursEnabled
            : defaults.quietHoursEnabled,
        quietHoursStart:
          typeof parsed.quietHoursStart === 'string' && /^\d{1,2}:\d{2}$/.test(parsed.quietHoursStart)
            ? parsed.quietHoursStart
            : defaults.quietHoursStart,
        quietHoursEnd:
          typeof parsed.quietHoursEnd === 'string' && /^\d{1,2}:\d{2}$/.test(parsed.quietHoursEnd)
            ? parsed.quietHoursEnd
            : defaults.quietHoursEnd,
        doNotDisturb:
          typeof parsed.doNotDisturb === 'boolean' ? parsed.doNotDisturb : defaults.doNotDisturb,
        suppressInFullscreen:
          typeof parsed.suppressInFullscreen === 'boolean'
            ? parsed.suppressInFullscreen
            : defaults.suppressInFullscreen,
        suppressInMeetings:
          typeof parsed.suppressInMeetings === 'boolean'
            ? parsed.suppressInMeetings
            : defaults.suppressInMeetings,
        allowExternalAiForProactive:
          typeof parsed.allowExternalAiForProactive === 'boolean'
            ? parsed.allowExternalAiForProactive
            : defaults.allowExternalAiForProactive,
      };
    } catch {
      return defaults;
    }
  }

  saveSettings(patch: ContextAwarenessSettingsPatch): ContextOverview {
    const current = this.loadSettings();
    const merged: ContextAwarenessSettings = {
      ...current,
      ...patch,
    };

    // Enforce safe bounds
    merged.briefIdleSeconds = Math.max(15, Math.min(3600, Math.round(merged.briefIdleSeconds)));
    merged.awayIdleSeconds = Math.max(
      merged.briefIdleSeconds + 30,
      Math.min(7200, Math.round(merged.awayIdleSeconds)),
    );
    merged.longCodingBreakMinutes = Math.max(
      15,
      Math.min(240, Math.round(merged.longCodingBreakMinutes)),
    );
    merged.minCooldownMinutes = Math.max(1, Math.min(180, Math.round(merged.minCooldownMinutes)));

    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(this.getSettingsPath(), JSON.stringify(merged, null, 2), 'utf-8');

    this.syncPollingLifecycle(merged);
    const overview = this.getOverview();
    this.onOverviewChanged?.(overview);
    return overview;
  }

  startIfOptedIn(): void {
    const settings = this.loadSettings();
    this.syncPollingLifecycle(settings);
  }

  private syncPollingLifecycle(settings: ContextAwarenessSettings): void {
    const shouldRun = settings.enabled && !settings.paused;

    if (!shouldRun) {
      this.stopPolling();
      this.engine.resetRuntimeState();
      return;
    }

    if (!settings.foregroundAppDetection) {
      this.detector.stop();
    }

    if (!this.pollTimer) {
      void this.tick();
      this.pollTimer = setInterval(() => {
        void this.tick();
      }, this.pollIntervalMs);
    }
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.detector.stop();
  }

  async tick(nowMs: number = Date.now()): Promise<ContextOverview> {
    const settings = this.loadSettings();
    if (!settings.enabled || settings.paused) {
      return this.getOverview(nowMs);
    }
    if (this.pollingInFlight) {
      return this.getOverview(nowMs);
    }

    this.pollingInFlight = true;
    try {
      let processName: string | null = null;
      let isFullscreen = false;

      if (settings.foregroundAppDetection) {
        const sample = await this.detector.poll();
        if (sample) {
          processName = sample.processName;
          isFullscreen = sample.isFullscreen;
        }
      }

      const idleSeconds = settings.idleDetection ? Math.max(0, this.getIdleSeconds()) : 0;

      const result = this.engine.processSnapshot(
        {
          processName,
          isFullscreen,
          idleSeconds,
          nowMs,
        },
        settings,
        this.isChatActive(),
      );

      if (result.presenceReaction) {
        this.onPresenceReaction?.(result.presenceReaction);
      }
      if (result.proactiveCandidate) {
        this.onProactiveCandidate?.(result.proactiveCandidate, settings);
      }

      const overview = this.getOverview(nowMs);
      if (result.events.length > 0 || result.presenceReaction || result.proactiveCandidate) {
        this.onOverviewChanged?.(overview);
      }
      return overview;
    } finally {
      this.pollingInFlight = false;
    }
  }

  getOverview(nowMs: number = Date.now()): ContextOverview {
    return this.engine.getOverview(this.loadSettings(), nowMs);
  }

  clearHistory(): ContextOverview {
    this.engine.clearHistory();
    const overview = this.getOverview();
    this.onOverviewChanged?.(overview);
    return overview;
  }

  recordUserEngaged(): void {
    this.engine.getAntiAnnoyance().recordUserEngaged();
  }

  recordProactiveDismissed(): ContextOverview {
    this.engine.getAntiAnnoyance().recordUserDismissedOrIgnored();
    const overview = this.getOverview();
    this.onOverviewChanged?.(overview);
    return overview;
  }

  shutdown(): void {
    this.stopPolling();
  }
}
