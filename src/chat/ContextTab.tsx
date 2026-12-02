import React, { useState } from 'react';
import type {
  ContextAwarenessSettingsPatch,
  ContextOverview,
  ProactiveFrequency,
} from '../types/ai';

interface ContextTabProps {
  overview: ContextOverview | null;
  onUpdateSettings: (patch: ContextAwarenessSettingsPatch) => Promise<void>;
  onClearHistory: () => Promise<void>;
  onPollNow: () => Promise<void>;
  onSavePreferenceToMemory: (summaryText: string) => Promise<void>;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

export const ContextTab: React.FC<ContextTabProps> = ({
  overview,
  onUpdateSettings,
  onClearHistory,
  onPollNow,
  onSavePreferenceToMemory,
}) => {
  const [notice, setNotice] = useState<string | null>(null);

  if (!overview) {
    return (
      <section className="panel-scroll">
        <div className="card">
          <h2 className="card__title">Context Awareness</h2>
          <p className="card__desc">
            Loading desktop context settings... (Requires Electron desktop mode.)
          </p>
        </div>
      </section>
    );
  }

  const { settings, monitoringActive, currentApp, idleState, idleSeconds, isFullscreen, inQuietHours, recentEvents, dismissedStreak } =
    overview;

  const statusText = !settings.enabled
    ? 'Disabled (Opt-In)'
    : settings.paused
      ? 'Paused'
      : settings.doNotDisturb
        ? 'Active · Do Not Disturb'
        : inQuietHours
          ? 'Active · Quiet Hours'
          : isFullscreen && settings.suppressInFullscreen
            ? 'Active · Fullscreen Suppressed'
            : 'Awareness Active';

  const statusClass = !settings.enabled
    ? 'status-dot--err'
    : settings.paused || settings.doNotDisturb || inQuietHours
      ? 'status-dot--warn'
      : 'status-dot--ok';

  return (
    <section className="panel-scroll">
      {/* Live Status + Opt-in Master Control */}
      <div className={`card ${monitoringActive ? 'card--highlight' : ''}`}>
        <div className="card__row">
          <div className="context-status-head">
            <span className={`status-dot ${statusClass}`} />
            <div>
              <h2 className="card__title">Situational Awareness ({statusText})</h2>
              <p className="card__desc">
                Opt-in local desktop presence. Uses process metadata &amp; OS idle timer only—never
                captures window titles, keystrokes, screenshots, clipboard, or browser contents.
              </p>
            </div>
          </div>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) =>
                void onUpdateSettings({ enabled: e.target.checked, paused: false })
              }
            />
            <span>{settings.enabled ? 'Enabled' : 'Off'}</span>
          </label>
        </div>

        <div className="inline-actions">
          {settings.enabled && (
            <button
              type="button"
              className={`chat-btn ${settings.paused ? 'chat-btn--primary' : 'chat-btn--danger'}`}
              onClick={() => void onUpdateSettings({ paused: !settings.paused })}
            >
              {settings.paused ? 'Resume Monitoring' : 'Pause Monitoring'}
            </button>
          )}
          <button
            type="button"
            className={`chat-btn ${settings.doNotDisturb ? 'chat-btn--danger-solid' : ''}`}
            disabled={!settings.enabled}
            onClick={() => void onUpdateSettings({ doNotDisturb: !settings.doNotDisturb })}
          >
            {settings.doNotDisturb ? 'DND: ON' : 'Do Not Disturb'}
          </button>
          <button
            type="button"
            className="chat-btn"
            disabled={!monitoringActive}
            onClick={() => void onPollNow()}
          >
            Refresh Now
          </button>
        </div>

        {notice && <div className="chat-inline-ok">{notice}</div>}
      </div>

      {/* Live Detected Snapshot */}
      <div className="card">
        <h3 className="card__subtitle">Live Local Context (Metadata Only)</h3>
        <div className="hw-grid">
          <div className="hw-stat">
            <span className="hw-stat__label">Active App &amp; Category</span>
            <span className="hw-stat__val">
              {monitoringActive && settings.foregroundAppDetection
                ? currentApp
                  ? `${currentApp.displayName} (${currentApp.category}) · ${formatDuration(currentApp.durationSeconds)}`
                  : 'Waiting for desktop focus...'
                : 'Off / Paused'}
            </span>
          </div>
          <div className="hw-stat">
            <span className="hw-stat__label">Idle Status</span>
            <span className="hw-stat__val">
              {monitoringActive && settings.idleDetection
                ? `${idleState.replace('_', ' ')} (${formatDuration(idleSeconds)})`
                : 'Off / Paused'}
            </span>
          </div>
          <div className="hw-stat">
            <span className="hw-stat__label">Fullscreen</span>
            <span className="hw-stat__val">{isFullscreen ? 'Yes (Suppressed)' : 'No'}</span>
          </div>
          <div className="hw-stat">
            <span className="hw-stat__label">Quiet / Adaptive</span>
            <span className="hw-stat__val">
              {inQuietHours
                ? 'In Quiet Hours'
                : dismissedStreak > 0
                  ? `Backoff x${Math.min(3, 1 + dismissedStreak * 0.5).toFixed(1)}`
                  : 'Normal'}
            </span>
          </div>
        </div>
      </div>

      {/* Detection & Anti-Annoyance Controls */}
      <div className="card">
        <h3 className="card__subtitle">Sensors &amp; Anti-Annoyance Controls</h3>

        <div className="capability-list">
          <label className="context-toggle-row">
            <span>Foreground application detection (process name only)</span>
            <input
              type="checkbox"
              checked={settings.foregroundAppDetection}
              disabled={!settings.enabled}
              onChange={(e) => void onUpdateSettings({ foregroundAppDetection: e.target.checked })}
            />
          </label>
          <label className="context-toggle-row">
            <span>User idle &amp; return detection (OS idle seconds only)</span>
            <input
              type="checkbox"
              checked={settings.idleDetection}
              disabled={!settings.enabled}
              onChange={(e) => void onUpdateSettings({ idleDetection: e.target.checked })}
            />
          </label>
          <label className="context-toggle-row">
            <span>Proactive companion messages (unsolicited speech bubbles)</span>
            <input
              type="checkbox"
              checked={settings.proactiveMessagesEnabled}
              disabled={!settings.enabled}
              onChange={(e) =>
                void onUpdateSettings({ proactiveMessagesEnabled: e.target.checked })
              }
            />
          </label>
          <label className="context-toggle-row">
            <span>Automatically suppress during fullscreen apps &amp; games</span>
            <input
              type="checkbox"
              checked={settings.suppressInFullscreen}
              disabled={!settings.enabled}
              onChange={(e) => void onUpdateSettings({ suppressInFullscreen: e.target.checked })}
            />
          </label>
          <label className="context-toggle-row">
            <span>Automatically suppress during meetings (Zoom, Teams, Webex)</span>
            <input
              type="checkbox"
              checked={settings.suppressInMeetings}
              disabled={!settings.enabled}
              onChange={(e) => void onUpdateSettings({ suppressInMeetings: e.target.checked })}
            />
          </label>
          <label className="context-toggle-row">
            <span>Allow external cloud AI for proactive lines (keep off for privacy)</span>
            <input
              type="checkbox"
              checked={settings.allowExternalAiForProactive}
              disabled={!settings.enabled}
              onChange={(e) =>
                void onUpdateSettings({ allowExternalAiForProactive: e.target.checked })
              }
            />
          </label>
        </div>

        <div className="hw-grid" style={{ marginTop: 6 }}>
          <div className="field-group">
            <label className="field-label" htmlFor="ctx-freq">
              Interaction Frequency
            </label>
            <select
              id="ctx-freq"
              className="chat-select"
              value={settings.proactiveFrequency}
              disabled={!settings.enabled}
              onChange={(e) =>
                void onUpdateSettings({
                  proactiveFrequency: e.target.value as ProactiveFrequency,
                })
              }
            >
              <option value="low">Low (20+ min)</option>
              <option value="medium">Medium (10+ min)</option>
              <option value="high">High (4+ min)</option>
            </select>
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="ctx-cooldown">
              Min Cooldown (min)
            </label>
            <input
              id="ctx-cooldown"
              type="number"
              min={1}
              max={180}
              className="chat-input"
              value={settings.minCooldownMinutes}
              disabled={!settings.enabled}
              onChange={(e) =>
                void onUpdateSettings({ minCooldownMinutes: Number(e.target.value) || 10 })
              }
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="ctx-brief-idle">
              Brief Idle (sec)
            </label>
            <input
              id="ctx-brief-idle"
              type="number"
              min={15}
              max={3600}
              className="chat-input"
              value={settings.briefIdleSeconds}
              disabled={!settings.enabled}
              onChange={(e) =>
                void onUpdateSettings({ briefIdleSeconds: Number(e.target.value) || 180 })
              }
            />
          </div>

          <div className="field-group">
            <label className="field-label" htmlFor="ctx-away-idle">
              Away Idle (min)
            </label>
            <input
              id="ctx-away-idle"
              type="number"
              min={1}
              max={120}
              className="chat-input"
              value={Math.max(1, Math.round(settings.awayIdleSeconds / 60))}
              disabled={!settings.enabled}
              onChange={(e) =>
                void onUpdateSettings({
                  awayIdleSeconds: Math.max(60, (Number(e.target.value) || 10) * 60),
                })
              }
            />
          </div>
        </div>

        {/* Quiet Hours */}
        <div className="context-quiet-box">
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={settings.quietHoursEnabled}
              disabled={!settings.enabled}
              onChange={(e) => void onUpdateSettings({ quietHoursEnabled: e.target.checked })}
            />
            <span>Quiet Hours (No unsolicited messages)</span>
          </label>
          <div className="inline-actions" style={{ marginTop: 6 }}>
            <input
              type="time"
              className="chat-input"
              value={settings.quietHoursStart}
              disabled={!settings.enabled || !settings.quietHoursEnabled}
              onChange={(e) => void onUpdateSettings({ quietHoursStart: e.target.value })}
              aria-label="Quiet hours start"
            />
            <span style={{ alignSelf: 'center', fontSize: 11, color: 'var(--chat-muted)' }}>to</span>
            <input
              type="time"
              className="chat-input"
              value={settings.quietHoursEnd}
              disabled={!settings.enabled || !settings.quietHoursEnabled}
              onChange={(e) => void onUpdateSettings({ quietHoursEnd: e.target.value })}
              aria-label="Quiet hours end"
            />
          </div>
        </div>

        <div className="inline-actions">
          <button
            type="button"
            className="chat-btn"
            onClick={async () => {
              const pref = settings.quietHoursEnabled
                ? `I prefer ${settings.proactiveFrequency} proactive companion frequency with quiet hours from ${settings.quietHoursStart} to ${settings.quietHoursEnd}.`
                : `I prefer ${settings.proactiveFrequency} proactive companion interaction frequency.`;
              await onSavePreferenceToMemory(pref);
              setNotice('Saved your approved interaction preference to Long-Term Memory.');
            }}
          >
            Save Preference to Memory (Opt-In)
          </button>
        </div>
      </div>

      {/* Recent Contextual Events */}
      <div className="card">
        <div className="card__row">
          <h3 className="card__subtitle">Recent Contextual Events ({recentEvents.length})</h3>
          {recentEvents.length > 0 && (
            <button
              type="button"
              className="chat-btn chat-btn--danger"
              onClick={() => void onClearHistory()}
            >
              Clear History
            </button>
          )}
        </div>

        {recentEvents.length === 0 ? (
          <p className="card__desc">
            No contextual events recorded. Events stay strictly in local memory and are never
            uploaded or used to trigger desktop automation.
          </p>
        ) : (
          <ul className="memory-list action-log">
            {recentEvents.slice(0, 30).map((ev) => (
              <li key={ev.id} className="action-log__item">
                <div className="action-log__top">
                  <span
                    className={`action-status ${
                      ev.proactiveTriggered ? 'action-status--executed' : 'action-status--cancelled'
                    }`}
                  >
                    {ev.type}
                  </span>
                  <span className="action-log__summary">{ev.summary}</span>
                  <span className="action-log__time">
                    {new Date(ev.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                {ev.suppressedReason && (
                  <div className="action-log__detail">Quiet: {ev.suppressedReason}</div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Privacy Guarantee Box */}
      <div className="transparency-box">
        <strong>Privacy &amp; Security Guarantees:</strong>
        <ul>
          <li>Strictly opt-in and stored locally—zero cloud uploads or model training.</li>
          <li>Never captures window titles, keystrokes, screenshots, clipboard, browser contents, or microphone audio.</li>
          <li>Context Awareness is completely separate from Desktop Automation and never launches apps or opens files on its own.</li>
        </ul>
      </div>
    </section>
  );
};
