import React from 'react';
import type {
  CharacterSettings,
  CompanionState,
  RenderQuality,
  VrmRuntimeInfo,
} from '../types/companion';
import { QUALITY_PRESETS } from '../vrm/qualityPresets';

interface CharacterSettingsPanelProps {
  settings: CharacterSettings;
  currentState: CompanionState;
  vrmInfo: VrmRuntimeInfo | null;
  isLoadingVrm: boolean;
  errorMessage: string | null;
  webglUnavailable: boolean;
  onClose: () => void;
  onImportVrm: () => void;
  onSelectCharacter: (characterId: string) => void;
  onReloadCharacter: () => void;
  onUseFallback: () => void;
  onRemoveCharacter: (characterId: string) => void;
  onScaleChange: (scale: number) => void;
  onQualityChange: (quality: RenderQuality) => void;
  onPreviewState: (state: CompanionState) => void;
  onInteractiveEnter: () => void;
  onInteractiveLeave: () => void;
}

const PREVIEW_STATES: readonly { id: CompanionState; label: string }[] = [
  { id: 'IDLE', label: 'Idle' },
  { id: 'WALKING', label: 'Walk' },
  { id: 'THINKING', label: 'Think' },
  { id: 'TALKING', label: 'Talk' },
  { id: 'LISTENING', label: 'Listen' },
  { id: 'HAPPY', label: 'Happy' },
  { id: 'SAD', label: 'Sad' },
  { id: 'ANGRY', label: 'Angry' },
  { id: 'CONFUSED', label: 'Confused' },
  { id: 'SURPRISED', label: 'Surprised' },
  { id: 'SLEEPING', label: 'Sleep' },
];

const QUALITY_OPTIONS: readonly RenderQuality[] = ['low', 'balanced', 'high'];

export const CharacterSettingsPanel: React.FC<CharacterSettingsPanelProps> = ({
  settings,
  currentState,
  vrmInfo,
  isLoadingVrm,
  errorMessage,
  webglUnavailable,
  onClose,
  onImportVrm,
  onSelectCharacter,
  onReloadCharacter,
  onUseFallback,
  onRemoveCharacter,
  onScaleChange,
  onQualityChange,
  onPreviewState,
  onInteractiveEnter,
  onInteractiveLeave,
}) => {
  const activeChar = settings.characters.find((c) => c.id === settings.activeCharacterId) ?? null;
  const activeQuality = QUALITY_PRESETS[settings.renderQuality];

  return (
    <section
      className="settings-panel"
      onMouseEnter={onInteractiveEnter}
      onMouseLeave={onInteractiveLeave}
      aria-label="Character and 3D settings"
    >
      <header className="settings-panel__header">
        <div>
          <h2 className="settings-panel__title">Character &amp; 3D</h2>
          <span className="settings-panel__subtitle">
            {settings.avatarMode === 'vrm' && activeChar
              ? `3D VRM · ${activeChar.name}`
              : '2D Fallback Avatar'}
          </span>
        </div>
        <button
          type="button"
          className="settings-icon-btn"
          onClick={onClose}
          title="Close settings"
          aria-label="Close character settings"
        >
          ✕
        </button>
      </header>

      <div className="settings-panel__body">
        {webglUnavailable && (
          <div className="settings-alert settings-alert--warn">
            WebGL is unavailable on this GPU session. Using lightweight 2D fallback avatar.
          </div>
        )}

        {errorMessage && (
          <div className="settings-alert settings-alert--error">{errorMessage}</div>
        )}

        {settings.characters.length === 0 && (
          <div className="settings-alert settings-alert--info">
            No VRM model imported yet. Click <strong>Import .vrm</strong> to load any VRoid Studio
            or free VRM 0.x / 1.0 character, or keep using the lightweight 2D fallback.
          </div>
        )}

        {/* Import & Fallback actions */}
        <div className="settings-row settings-row--actions">
          <button
            type="button"
            className="settings-btn settings-btn--primary"
            onClick={onImportVrm}
            disabled={isLoadingVrm}
          >
            {isLoadingVrm ? 'Loading...' : '+ Import .vrm'}
          </button>

          <button
            type="button"
            className={`settings-btn ${settings.avatarMode === 'fallback' ? 'settings-btn--active' : ''}`}
            onClick={onUseFallback}
            title="Switch to lightweight 2D SVG fallback avatar"
          >
            2D Fallback
          </button>
        </div>

        {/* Active VRM selector */}
        {settings.characters.length > 0 && (
          <div className="settings-group">
            <label className="settings-label" htmlFor="vrm-character-select">
              Active VRM Model
            </label>
            <div className="settings-row">
              <select
                id="vrm-character-select"
                className="settings-select"
                value={settings.avatarMode === 'vrm' && settings.activeCharacterId ? settings.activeCharacterId : ''}
                onChange={(e) => {
                  if (e.target.value) {
                    onSelectCharacter(e.target.value);
                  }
                }}
              >
                {settings.avatarMode === 'fallback' && (
                  <option value="">(2D Fallback Active)</option>
                )}
                {settings.characters.map((char) => (
                  <option key={char.id} value={char.id}>
                    {char.name} ({(char.sizeBytes / (1024 * 1024)).toFixed(1)} MB)
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="settings-btn"
                onClick={onReloadCharacter}
                disabled={settings.avatarMode !== 'vrm' || !activeChar || isLoadingVrm}
                title="Reload active VRM model"
              >
                ↻
              </button>

              {activeChar && (
                <button
                  type="button"
                  className="settings-btn settings-btn--danger"
                  onClick={() => onRemoveCharacter(activeChar.id)}
                  title={`Remove ${activeChar.name}`}
                >
                  🗑
                </button>
              )}
            </div>

            {settings.avatarMode === 'vrm' && vrmInfo && (
              <div className="settings-meta">
                <div>
                  <strong>{vrmInfo.title}</strong> · {vrmInfo.vrmVersion}
                </div>
                <div>
                  {vrmInfo.humanoidBoneCount} bones · {vrmInfo.availableExpressions.length} expressions
                </div>
                <div className="settings-meta__license">{vrmInfo.licenseSummary}</div>
              </div>
            )}
          </div>
        )}

        {/* Scale slider */}
        <div className="settings-group">
          <div className="settings-label-row">
            <label className="settings-label" htmlFor="character-scale-slider">
              Character Scale
            </label>
            <span className="settings-value">{Math.round(settings.scale * 100)}%</span>
          </div>
          <input
            id="character-scale-slider"
            type="range"
            min={0.7}
            max={1.4}
            step={0.05}
            value={settings.scale}
            onChange={(e) => onScaleChange(parseFloat(e.target.value))}
            className="settings-slider"
          />
        </div>

        {/* Render Quality */}
        <div className="settings-group">
          <span className="settings-label">Render Quality</span>
          <div className="settings-pills">
            {QUALITY_OPTIONS.map((q) => (
              <button
                key={q}
                type="button"
                className={`settings-pill ${settings.renderQuality === q ? 'settings-pill--active' : ''}`}
                onClick={() => onQualityChange(q)}
              >
                {QUALITY_PRESETS[q].label}
              </button>
            ))}
          </div>
          <span className="settings-hint">{activeQuality.description}</span>
        </div>

        {/* State & Expression Preview */}
        <div className="settings-group">
          <span className="settings-label">Animation &amp; Mood Preview</span>
          <div className="settings-state-grid">
            {PREVIEW_STATES.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`settings-chip ${currentState === item.id ? 'settings-chip--active' : ''}`}
                onClick={() => onPreviewState(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
