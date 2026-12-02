import React, { useMemo, useState } from 'react';
import type {
  ActionLogStatus,
  AutomationActionType,
  AutomationExecutionResult,
  AutomationOverview,
  AutomationPermissionsPatch,
  AutomationToolRequest,
} from '../types/ai';

interface AutomationTabProps {
  overview: AutomationOverview | null;
  onRefresh: (refreshApps?: boolean) => Promise<void>;
  onUpdatePermissions: (patch: AutomationPermissionsPatch) => Promise<void>;
  onExecuteAction: (request: AutomationToolRequest) => Promise<AutomationExecutionResult | null>;
  onConfirmPending: (pendingId: string) => Promise<AutomationExecutionResult | null>;
  onCancelPending: (pendingId: string) => Promise<void>;
  onStopAll: () => Promise<void>;
  onClearLog: () => Promise<void>;
  onPickCustomApp: () => Promise<void>;
  onRemoveCustomApp: (appId: string) => Promise<void>;
  onPickApprovedDir: () => Promise<void>;
  onRemoveApprovedDir: (dirPath: string) => Promise<void>;
}

const CAPABILITY_META: Array<{
  id: AutomationActionType;
  label: string;
  desc: string;
}> = [
  {
    id: 'open_application',
    label: 'Open Applications',
    desc: 'Launch discovered Windows apps (Calculator, Notepad, VS Code, Chrome, Edge) & custom apps.',
  },
  {
    id: 'open_folder',
    label: 'Open Folders',
    desc: 'Open Downloads, Documents, Desktop, or any approved folder in File Explorer.',
  },
  {
    id: 'open_file',
    label: 'Open Files',
    desc: 'Open non-executable files inside approved folders with their default app.',
  },
  {
    id: 'search_files',
    label: 'Search Files',
    desc: 'Search filenames inside your approved directories (read-only, never modifies files).',
  },
  {
    id: 'open_url',
    label: 'Open Websites',
    desc: 'Open validated http/https URLs in your default browser (blocks dangerous protocols).',
  },
  {
    id: 'search_web',
    label: 'Search Google',
    desc: 'Open a Google search query in your default browser.',
  },
];

function statusLabel(status: ActionLogStatus): string {
  switch (status) {
    case 'executed':
      return 'Executed';
    case 'pending_confirmation':
      return 'Awaiting Approval';
    case 'denied':
      return 'Denied';
    case 'cancelled':
      return 'Cancelled';
    case 'failed':
      return 'Failed';
  }
}

export const AutomationTab: React.FC<AutomationTabProps> = ({
  overview,
  onRefresh,
  onUpdatePermissions,
  onExecuteAction,
  onConfirmPending,
  onCancelPending,
  onStopAll,
  onClearLog,
  onPickCustomApp,
  onRemoveCustomApp,
  onPickApprovedDir,
  onRemoveApprovedDir,
}) => {
  const [appSearch, setAppSearch] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  const filteredApps = useMemo(() => {
    const list = overview?.discoveredApps ?? [];
    const q = appSearch.trim().toLowerCase();
    if (!q) return list.slice(0, 24);
    return list
      .filter(
        (app) =>
          app.name.toLowerCase().includes(q) ||
          app.aliases.some((alias) => alias.toLowerCase().includes(q)),
      )
      .slice(0, 30);
  }, [appSearch, overview?.discoveredApps]);

  if (!overview) {
    return (
      <section className="panel-scroll">
        <div className="card">
          <h2 className="card__title">Automation Permissions</h2>
          <p className="card__desc">
            Loading Windows desktop automation settings... (Requires Electron desktop mode.)
          </p>
          <button
            type="button"
            className="chat-btn chat-btn--primary"
            onClick={() => void onRefresh(true)}
          >
            Retry
          </button>
        </div>
      </section>
    );
  }

  const { permissions, pendingConfirmations, actionLog, discoveredApps } = overview;

  const handleQuickLaunch = async (appName: string) => {
    setBusy(true);
    setNotice(null);
    const res = await onExecuteAction({
      action: 'open_application',
      arguments: { application: appName },
    });
    setBusy(false);
    if (res) {
      setNotice(res.detail);
    }
  };

  const handleEmergencyStop = async () => {
    setBusy(true);
    await onStopAll();
    setBusy(false);
    setNotice('Emergency Stop triggered: active searches aborted and pending actions cancelled.');
  };

  return (
    <section className="panel-scroll">
      {/* Master Control + Emergency Stop */}
      <div className={`card ${permissions.enabled ? 'card--highlight' : ''}`}>
        <div className="card__row">
          <div>
            <h2 className="card__title">Safe Windows Desktop Automation</h2>
            <p className="card__desc">
              Aira uses a strict 6-action allowlist. She can never run arbitrary PowerShell, CMD,
              or Python commands, and never deletes or overwrites files.
            </p>
          </div>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={permissions.enabled}
              onChange={(e) => void onUpdatePermissions({ enabled: e.target.checked })}
            />
            <span>{permissions.enabled ? 'Enabled' : 'Disabled'}</span>
          </label>
        </div>

        <div className="inline-actions">
          <button
            type="button"
            className="chat-btn chat-btn--danger-solid"
            disabled={busy}
            onClick={() => void handleEmergencyStop()}
            title="Immediately abort ongoing searches and cancel all pending action confirmations"
          >
            Emergency Stop
          </button>
          <button
            type="button"
            className="chat-btn"
            disabled={busy}
            onClick={() => void onRefresh(true)}
          >
            Rescan Installed Apps
          </button>
        </div>

        {notice && <div className="chat-inline-ok">{notice}</div>}
      </div>

      {/* Pending Confirmations Review Queue */}
      {pendingConfirmations.length > 0 && (
        <div className="card card--warn">
          <h3 className="card__subtitle">
            Pending Confirmations ({pendingConfirmations.length})
          </h3>
          <ul className="memory-list">
            {pendingConfirmations.map((pending) => (
              <li key={pending.id} className="action-pending-item">
                <div>
                  <div className="action-pending-item__title">{pending.summary}</div>
                  <div className="card__desc">{pending.reason}</div>
                </div>
                <div className="inline-actions">
                  <button
                    type="button"
                    className="chat-btn chat-btn--primary"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      const res = await onConfirmPending(pending.id);
                      setBusy(false);
                      if (res) setNotice(res.detail);
                    }}
                  >
                    Approve &amp; Run
                  </button>
                  <button
                    type="button"
                    className="chat-btn chat-btn--danger"
                    disabled={busy}
                    onClick={() => void onCancelPending(pending.id)}
                  >
                    Cancel
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Per-Capability Allow / Confirmation Matrix */}
      <div className="card">
        <h3 className="card__subtitle">Capability Permissions</h3>
        <p className="card__desc">
          Control what Aira is allowed to do and which actions require your explicit approval
          first. Sensitive files (like <code>.env</code> or databases) always require confirmation.
        </p>
        <div className="capability-list">
          {CAPABILITY_META.map((cap) => (
            <div key={cap.id} className="capability-row">
              <div className="capability-row__info">
                <div className="capability-row__title">{cap.label}</div>
                <div className="capability-row__desc">{cap.desc}</div>
              </div>
              <div className="capability-row__controls">
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    checked={permissions.capabilities[cap.id]}
                    disabled={!permissions.enabled}
                    onChange={(e) =>
                      void onUpdatePermissions({
                        capabilities: { [cap.id]: e.target.checked },
                      })
                    }
                  />
                  <span>Allow</span>
                </label>
                <label className="toggle-label" title="Ask for confirmation before running">
                  <input
                    type="checkbox"
                    checked={permissions.requireConfirmationFor[cap.id]}
                    disabled={!permissions.enabled || !permissions.capabilities[cap.id]}
                    onChange={(e) =>
                      void onUpdatePermissions({
                        requireConfirmationFor: { [cap.id]: e.target.checked },
                      })
                    }
                  />
                  <span>Confirm</span>
                </label>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Approved Directories */}
      <div className="card">
        <div className="card__row">
          <div>
            <h3 className="card__subtitle">
              Approved Directories ({permissions.approvedDirectories.length})
            </h3>
            <p className="card__desc">
              File opening and searching are strictly restricted to these folders.
            </p>
          </div>
          <button
            type="button"
            className="chat-btn chat-btn--primary"
            onClick={() => void onPickApprovedDir()}
          >
            + Add Folder
          </button>
        </div>

        {permissions.approvedDirectories.length === 0 ? (
          <p className="card__desc">
            No approved directories configured. Add a folder to enable file search and opening.
          </p>
        ) : (
          <ul className="memory-list">
            {permissions.approvedDirectories.map((dirPath) => (
              <li key={dirPath} className="memory-item">
                <span className="path-text" title={dirPath}>
                  {dirPath}
                </span>
                <button
                  type="button"
                  className="chat-btn chat-btn--danger"
                  onClick={() => void onRemoveApprovedDir(dirPath)}
                  title="Remove approved folder"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Discovered & Custom Applications */}
      <div className="card">
        <div className="card__row">
          <div>
            <h3 className="card__subtitle">
              Recognized Applications ({discoveredApps.length})
            </h3>
            <p className="card__desc">
              Discovered dynamically on your Windows PC. Add any custom <code>.exe</code> or{' '}
              <code>.lnk</code> below.
            </p>
          </div>
          <button
            type="button"
            className="chat-btn chat-btn--primary"
            onClick={() => void onPickCustomApp()}
          >
            + Add App
          </button>
        </div>

        <input
          type="text"
          className="chat-input"
          placeholder="Filter installed apps (e.g., Calculator, Notepad, VS Code, Chrome)..."
          value={appSearch}
          onChange={(e) => setAppSearch(e.target.value)}
        />

        <ul className="memory-list app-list">
          {filteredApps.map((app) => (
            <li key={app.id} className="memory-item">
              <div className="app-item__info">
                <div className="app-item__name">
                  <strong>{app.name}</strong>
                  <span className="memory-tag">{app.source.replace('_', ' ')}</span>
                </div>
                <span className="path-text" title={app.targetPath}>
                  {app.targetPath}
                </span>
              </div>
              <div className="inline-actions">
                <button
                  type="button"
                  className="chat-btn"
                  disabled={busy || !permissions.enabled || !permissions.capabilities.open_application}
                  onClick={() => void handleQuickLaunch(app.name)}
                >
                  Open
                </button>
                {app.source === 'custom' && (
                  <button
                    type="button"
                    className="chat-btn chat-btn--danger"
                    onClick={() => void onRemoveCustomApp(app.id)}
                    title="Remove custom application"
                  >
                    ✕
                  </button>
                )}
              </div>
            </li>
          ))}
          {filteredApps.length === 0 && (
            <li className="card__desc">No matching applications found.</li>
          )}
        </ul>
      </div>

      {/* Action Log */}
      <div className="card">
        <div className="card__row">
          <h3 className="card__subtitle">Action Log ({actionLog.length})</h3>
          {actionLog.length > 0 && (
            <button
              type="button"
              className="chat-btn chat-btn--danger"
              onClick={() => void onClearLog()}
            >
              Clear Log
            </button>
          )}
        </div>

        {actionLog.length === 0 ? (
          <p className="card__desc">
            No desktop actions recorded yet. Try asking Aira in Chat: &ldquo;Open Calculator&rdquo;
            or &ldquo;Open my Downloads folder.&rdquo;
          </p>
        ) : (
          <ul className="memory-list action-log">
            {actionLog.slice(0, 35).map((entry) => (
              <li key={entry.id} className="action-log__item">
                <div className="action-log__top">
                  <span className={`action-status action-status--${entry.status}`}>
                    {statusLabel(entry.status)}
                  </span>
                  <span className="action-log__summary">{entry.summary}</span>
                  <span className="action-log__time">
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                <div className="action-log__detail">{entry.detail}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};
