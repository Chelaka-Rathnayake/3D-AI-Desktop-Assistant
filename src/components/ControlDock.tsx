import React from 'react';

interface ControlDockProps {
  isWalking: boolean;
  alwaysOnTop: boolean;
  settingsOpen: boolean;
  visible: boolean;
  shortcutLabel: string;
  onToggleWalk: () => void;
  onOpenChat: () => void;
  onToggleSettings: () => void;
  onToggleAlwaysOnTop: () => void;
  onHide: () => void;
  onExit: () => void;
  onInteractiveEnter: () => void;
  onInteractiveLeave: () => void;
}

export const ControlDock: React.FC<ControlDockProps> = ({
  isWalking,
  alwaysOnTop,
  settingsOpen,
  visible,
  shortcutLabel,
  onToggleWalk,
  onOpenChat,
  onToggleSettings,
  onToggleAlwaysOnTop,
  onHide,
  onExit,
  onInteractiveEnter,
  onInteractiveLeave,
}) => {
  return (
    <div
      className={`control-dock ${visible ? 'control-dock--visible' : ''}`}
      onMouseEnter={onInteractiveEnter}
      onMouseLeave={onInteractiveLeave}
      role="toolbar"
      aria-label="Companion controls"
    >
      <button
        type="button"
        className={`dock-btn dock-btn--primary ${isWalking ? 'dock-btn--active' : ''}`}
        onClick={onToggleWalk}
        title={isWalking ? 'Stop walking' : 'Start walking across desktop'}
      >
        <span className="dock-btn__icon" aria-hidden="true">
          {isWalking ? '■' : '▶'}
        </span>
        <span>{isWalking ? 'Stop' : 'Walk'}</span>
      </button>

      <button
        type="button"
        className="dock-btn dock-btn--accent"
        onClick={onOpenChat}
        title="Open AI Chat, Memory & Personality window"
      >
        <span aria-hidden="true">💬</span>
      </button>

      <button
        type="button"
        className={`dock-btn ${settingsOpen ? 'dock-btn--active' : ''}`}
        onClick={onToggleSettings}
        title="Character & 3D VRM settings"
        aria-expanded={settingsOpen}
      >
        <span aria-hidden="true">⚙</span>
      </button>

      <button
        type="button"
        className={`dock-btn ${alwaysOnTop ? 'dock-btn--accent' : ''}`}
        onClick={onToggleAlwaysOnTop}
        title={alwaysOnTop ? 'Pinned on top (click to unpin)' : 'Pin above other windows'}
        aria-pressed={alwaysOnTop}
      >
        <span aria-hidden="true">📌</span>
      </button>

      <button
        type="button"
        className="dock-btn"
        onClick={onHide}
        title={`Hide to system tray (${shortcutLabel} to restore)`}
      >
        <span aria-hidden="true">—</span>
      </button>

      <button
        type="button"
        className="dock-btn dock-btn--danger"
        onClick={onExit}
        title="Exit companion"
      >
        <span aria-hidden="true">✕</span>
      </button>
    </div>
  );
};
