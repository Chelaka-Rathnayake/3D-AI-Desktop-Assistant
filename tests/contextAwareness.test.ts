import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AntiAnnoyanceController,
  computeEffectiveCooldownMs,
  isWithinQuietHours,
} from '../electron/context/antiAnnoyance';
import { classifyWindowsProcess } from '../electron/context/appClassifier';
import {
  ContextAwarenessEngine,
  createDefaultContextSettings,
} from '../electron/context/contextEngine';
import { ContextAwarenessManager } from '../electron/context/contextManager';
import type { ForegroundDetector } from '../electron/context/windowsForeground';

describe('Phase 6: Situational Awareness & Anti-Annoyance Engine', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aira-ctx-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('defaults to strictly opt-in disabled awareness and emits nothing while disabled or paused', () => {
    const defaults = createDefaultContextSettings();
    expect(defaults.enabled).toBe(false);
    expect(defaults.allowExternalAiForProactive).toBe(false);

    const engine = new ContextAwarenessEngine();
    const disabledRes = engine.processSnapshot(
      { processName: 'Code', isFullscreen: false, idleSeconds: 0, nowMs: 1_000_000 },
      defaults,
    );
    expect(disabledRes.events).toHaveLength(0);
    expect(disabledRes.proactiveCandidate).toBeNull();
    expect(disabledRes.presenceReaction).toBeNull();

    const pausedSettings = { ...defaults, enabled: true, paused: true };
    const pausedRes = engine.processSnapshot(
      { processName: 'Code', isFullscreen: false, idleSeconds: 400, nowMs: 1_005_000 },
      pausedSettings,
    );
    expect(pausedRes.events).toHaveLength(0);
    expect(pausedRes.proactiveCandidate).toBeNull();
  });

  it('classifies Windows process metadata cleanly without window titles or sensitive inference', () => {
    expect(classifyWindowsProcess('Code.exe')).toEqual({
      processName: 'Code',
      displayName: 'VS Code',
      category: 'coding',
    });
    expect(classifyWindowsProcess('msedge')).toEqual({
      processName: 'msedge',
      displayName: 'Microsoft Edge',
      category: 'browser',
    });
    expect(classifyWindowsProcess('VALORANT-Win64-Shipping')).toEqual({
      processName: 'VALORANT-Win64-Shipping',
      displayName: 'Valorant',
      category: 'game',
    });
    expect(classifyWindowsProcess('zoom')).toEqual({
      processName: 'zoom',
      displayName: 'Zoom',
      category: 'meeting',
    });
    expect(classifyWindowsProcess('electron')).toEqual({
      processName: 'electron',
      displayName: 'Aira',
      category: 'self',
    });
  });

  it('detects foreground app changes, games, browsers, coding sessions, idle states, and user return', () => {
    const engine = new ContextAwarenessEngine();
    const settings = {
      ...createDefaultContextSettings(),
      enabled: true,
      briefIdleSeconds: 120,
      awayIdleSeconds: 600,
      longCodingBreakMinutes: 45,
      proactiveFrequency: 'high' as const,
      minCooldownMinutes: 4,
    };

    const t0 = new Date(2026, 5, 1, 14, 0, 0).getTime();

    // 1. VS Code launches -> APP_CHANGED + CODING_APP_ACTIVE + proactive triggered
    const r1 = engine.processSnapshot(
      { processName: 'Code', isFullscreen: false, idleSeconds: 0, nowMs: t0 },
      settings,
    );
    expect(r1.events.map((e) => e.type)).toEqual(['APP_CHANGED', 'CODING_APP_ACTIVE']);
    expect(r1.proactiveCandidate?.type).toBe('CODING_APP_ACTIVE');
    expect(r1.presenceReaction?.companionState).toBe('CONFUSED');

    // 2. Continuous coding for 46 minutes -> LONG_CODING_SESSION
    const t46m = t0 + 46 * 60_000;
    const r2 = engine.processSnapshot(
      { processName: 'Code', isFullscreen: false, idleSeconds: 5, nowMs: t46m },
      settings,
    );
    expect(r2.events.map((e) => e.type)).toEqual(['LONG_CODING_SESSION']);
    expect(r2.proactiveCandidate?.type).toBe('LONG_CODING_SESSION');

    // 3. User goes briefly idle -> away -> returns
    const rIdleBrief = engine.processSnapshot(
      { processName: 'Code', isFullscreen: false, idleSeconds: 180, nowMs: t46m + 180_000 },
      settings,
    );
    expect(rIdleBrief.events[0].type).toBe('USER_IDLE');
    expect(rIdleBrief.events[0].idleState).toBe('briefly_idle');

    const rIdleAway = engine.processSnapshot(
      { processName: 'Code', isFullscreen: false, idleSeconds: 700, nowMs: t46m + 700_000 },
      settings,
    );
    expect(rIdleAway.events[0].type).toBe('USER_IDLE');
    expect(rIdleAway.events[0].idleState).toBe('away');
    expect(rIdleAway.presenceReaction?.companionState).toBe('SLEEPING');

    const rReturn = engine.processSnapshot(
      { processName: 'Code', isFullscreen: false, idleSeconds: 0, nowMs: t46m + 720_000 },
      settings,
    );
    expect(rReturn.events[0].type).toBe('USER_RETURNED');
    expect(rReturn.proactiveCandidate?.type).toBe('USER_RETURNED');
    expect(rReturn.presenceReaction?.companionState).toBe('SURPRISED');

    // 4. Game launches after cooldown -> GAME_DETECTED
    const tLater = t46m + 720_000 + 10 * 60_000;
    const rGame = engine.processSnapshot(
      { processName: 'steam', isFullscreen: false, idleSeconds: 0, nowMs: tLater },
      settings,
    );
    expect(rGame.events.map((e) => e.type)).toContain('GAME_DETECTED');
    expect(rGame.proactiveCandidate?.type).toBe('GAME_DETECTED');
  });

  it('enforces quiet hours, fullscreen suppression, meeting suppression, Do Not Disturb, cooldowns, and adaptive backoff', () => {
    const base = {
      ...createDefaultContextSettings(),
      enabled: true,
      proactiveFrequency: 'high' as const,
      minCooldownMinutes: 4,
    };

    // Quiet hours: overnight (22:00 - 08:00)
    const overnight = { ...base, quietHoursEnabled: true, quietHoursStart: '22:00', quietHoursEnd: '08:00' };
    expect(isWithinQuietHours(overnight, new Date(2026, 5, 1, 23, 30))).toBe(true);
    expect(isWithinQuietHours(overnight, new Date(2026, 5, 1, 6, 15))).toBe(true);
    expect(isWithinQuietHours(overnight, new Date(2026, 5, 1, 14, 0))).toBe(false);

    // Quiet hours: daytime (13:00 - 15:00)
    const daytime = { ...base, quietHoursEnabled: true, quietHoursStart: '13:00', quietHoursEnd: '15:00' };
    expect(isWithinQuietHours(daytime, new Date(2026, 5, 1, 14, 0))).toBe(true);
    expect(isWithinQuietHours(daytime, new Date(2026, 5, 1, 16, 0))).toBe(false);

    const ctrl = new AntiAnnoyanceController();
    const afternoon = new Date(2026, 5, 1, 14, 0).getTime();

    // Fullscreen suppression
    expect(
      ctrl.evaluate({
        eventType: 'GAME_DETECTED',
        appCategory: 'game',
        isFullscreen: true,
        settings: base,
        nowMs: afternoon,
      }).allowed,
    ).toBe(false);

    // Meeting suppression
    expect(
      ctrl.evaluate({
        eventType: 'USER_RETURNED',
        appCategory: 'meeting',
        isFullscreen: false,
        settings: base,
        nowMs: afternoon,
      }).allowed,
    ).toBe(false);

    // Do Not Disturb
    expect(
      ctrl.evaluate({
        eventType: 'CODING_APP_ACTIVE',
        appCategory: 'coding',
        isFullscreen: false,
        settings: { ...base, doNotDisturb: true },
        nowMs: afternoon,
      }).allowed,
    ).toBe(false);

    // Disabled proactive messages
    expect(
      ctrl.evaluate({
        eventType: 'CODING_APP_ACTIVE',
        appCategory: 'coding',
        isFullscreen: false,
        settings: { ...base, proactiveMessagesEnabled: false },
        nowMs: afternoon,
      }).allowed,
    ).toBe(false);

    // Cooldown throttling + adaptive backoff when user dismisses proactive bubbles
    expect(
      ctrl.evaluate({
        eventType: 'CODING_APP_ACTIVE',
        appCategory: 'coding',
        isFullscreen: false,
        settings: base,
        nowMs: afternoon,
      }).allowed,
    ).toBe(true);
    ctrl.markProactiveSent('CODING_APP_ACTIVE', afternoon);

    // 2 minutes later -> blocked by 4-minute cooldown
    expect(
      ctrl.evaluate({
        eventType: 'GAME_DETECTED',
        appCategory: 'game',
        isFullscreen: false,
        settings: base,
        nowMs: afternoon + 2 * 60_000,
      }).allowed,
    ).toBe(false);

    // User dismisses -> cooldown increases (4 min * 1.5 = 6 min), so 5 minutes later is still blocked
    ctrl.recordUserDismissedOrIgnored();
    expect(computeEffectiveCooldownMs(base, ctrl.getDismissedStreak())).toBe(6 * 60_000);
    expect(
      ctrl.evaluate({
        eventType: 'GAME_DETECTED',
        appCategory: 'game',
        isFullscreen: false,
        settings: base,
        nowMs: afternoon + 5 * 60_000,
      }).allowed,
    ).toBe(false);
    expect(
      ctrl.evaluate({
        eventType: 'GAME_DETECTED',
        appCategory: 'game',
        isFullscreen: false,
        settings: base,
        nowMs: afternoon + 7 * 60_000,
      }).allowed,
    ).toBe(true);
  });

  it('persists separate context settings, clears history cleanly, and stops detector when paused', async () => {
    const fakeDetector: ForegroundDetector = {
      start: vi.fn(async () => true),
      poll: vi.fn(async () => ({ processName: 'msedge', isFullscreen: false })),
      stop: vi.fn(),
    };

    const manager = new ContextAwarenessManager({
      dataDir: tmpDir,
      detector: fakeDetector,
      getIdleSeconds: () => 0,
      pollIntervalMs: 60_000,
    });

    try {
      expect(manager.getOverview().monitoringActive).toBe(false);
      manager.saveSettings({ enabled: true, paused: false });
      await manager.tick(new Date(2026, 5, 1, 14, 0).getTime());

      const ov = manager.getOverview();
      expect(ov.monitoringActive).toBe(true);
      expect(ov.currentApp?.displayName).toBe('Microsoft Edge');
      expect(ov.recentEvents.length).toBeGreaterThan(0);

      // Clear history works immediately
      const cleared = manager.clearHistory();
      expect(cleared.recentEvents).toHaveLength(0);

      // Pausing stops foreground detector immediately
      const paused = manager.saveSettings({ paused: true });
      expect(paused.monitoringActive).toBe(false);
      expect(fakeDetector.stop).toHaveBeenCalled();
    } finally {
      manager.shutdown();
    }
  });
});
