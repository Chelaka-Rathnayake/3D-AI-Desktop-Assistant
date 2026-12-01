import React, { useState } from 'react';
import type {
  ModelDownloadProgress,
  RuntimeConfig,
  RuntimeOverview,
  RuntimeTestResult,
} from '../types/ai';

interface ModelsSetupTabProps {
  overview: RuntimeOverview | null;
  downloadProgress: ModelDownloadProgress | null;
  isBusy: boolean;
  onDownloadModel: (modelId: string) => void;
  onCancelDownload: () => void;
  onSelectModel: (modelId: string) => void;
  onDeleteModel: (modelId: string) => void;
  onStartEngine: () => void;
  onStopEngine: () => void;
  onRestartBackend: () => void;
  onUpdateConfig: (patch: Partial<RuntimeConfig>) => void;
  onRunTestConversation: () => Promise<RuntimeTestResult>;
  onRefresh: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GB`;
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export const ModelsSetupTab: React.FC<ModelsSetupTabProps> = ({
  overview,
  downloadProgress,
  isBusy,
  onDownloadModel,
  onCancelDownload,
  onSelectModel,
  onDeleteModel,
  onStartEngine,
  onStopEngine,
  onRestartBackend,
  onUpdateConfig,
  onRunTestConversation,
  onRefresh,
}) => {
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<RuntimeTestResult | null>(null);
  const [pendingPermissionModelId, setPendingPermissionModelId] = useState<string | null>(null);

  if (!overview) {
    return (
      <section className="panel-scroll">
        <div className="card">
          <h2 className="card__title">Loading Local AI Engine...</h2>
          <p className="card__desc">Detecting CPU, RAM, and available storage.</p>
        </div>
      </section>
    );
  }

  const { hardware, recommendation, config, status, models } = overview;
  const isDownloading =
    downloadProgress !== null &&
    (downloadProgress.phase === 'downloading' || downloadProgress.phase === 'verifying');

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await onRunTestConversation();
    setTestResult(res);
    setTesting(false);
  };

  const pendingModel = pendingPermissionModelId
    ? models.find((m) => m.id === pendingPermissionModelId) ?? null
    : null;

  return (
    <section className="panel-scroll">
      {/* Hardware & Recommendation Card */}
      <div className="card">
        <div className="card__row">
          <h2 className="card__title">Built-in AI Engine (No External Tools Needed)</h2>
          <button type="button" className="chat-btn chat-btn--ghost" onClick={onRefresh}>
            ↻
          </button>
        </div>

        <div className="hw-grid">
          <div className="hw-stat">
            <span className="hw-stat__label">CPU</span>
            <span className="hw-stat__val">{hardware.logicalCores} threads</span>
          </div>
          <div className="hw-stat">
            <span className="hw-stat__label">RAM</span>
            <span className="hw-stat__val">
              {hardware.totalRamGB} GB ({hardware.freeRamGB} GB free)
            </span>
          </div>
          <div className="hw-stat">
            <span className="hw-stat__label">Free Storage</span>
            <span className="hw-stat__val">{hardware.freeDiskGB} GB</span>
          </div>
          <div className="hw-stat">
            <span className="hw-stat__label">Engine</span>
            <span className="hw-stat__val">
              {status.llamaStatus === 'running'
                ? 'Running (CPU)'
                : status.llamaStatus === 'starting'
                  ? 'Loading...'
                  : status.llamaStatus === 'no_model'
                    ? 'Awaiting model'
                    : status.llamaStatus}
            </span>
          </div>
        </div>

        <p className="card__desc">{recommendation.reason}</p>

        <div className="inline-actions">
          {status.llamaStatus === 'running' || status.llamaStatus === 'starting' ? (
            <button
              type="button"
              className="chat-btn chat-btn--danger"
              onClick={onStopEngine}
              disabled={isBusy}
            >
              Stop Local AI Engine
            </button>
          ) : (
            <button
              type="button"
              className="chat-btn chat-btn--primary"
              onClick={onStartEngine}
              disabled={isBusy || !config.activeModelId || !status.llamaBinaryAvailable}
            >
              Start Local AI Engine
            </button>
          )}

          <button
            type="button"
            className="chat-btn"
            onClick={() => void handleTest()}
            disabled={testing || status.llamaStatus !== 'running' || status.backendStatus !== 'running'}
          >
            {testing ? 'Testing...' : 'Run Test Conversation'}
          </button>

          {status.backendStatus !== 'running' && (
            <button type="button" className="chat-btn" onClick={onRestartBackend}>
              Start Backend
            </button>
          )}
        </div>

        {!status.llamaBinaryAvailable && (
          <div className="chat-inline-error" style={{ margin: 0 }}>
            {status.llamaDetail}
          </div>
        )}

        {testResult && (
          <div className={testResult.ok ? 'chat-inline-ok' : 'chat-inline-error'} style={{ margin: 0 }}>
            {testResult.ok ? (
              <>
                <strong>Test Passed ({(testResult.latencyMs ?? 0) / 1000}s · ~{testResult.estimatedTokensPerSec} tok/s):</strong>{' '}
                {testResult.reply}
              </>
            ) : (
              <>Test failed: {testResult.error}</>
            )}
          </div>
        )}
      </div>

      {/* Download Permission Confirmation */}
      {pendingModel && !isDownloading && (
        <div className="card card--highlight">
          <h3 className="card__title">Confirm Model Download</h3>
          <p className="card__desc">
            Aira will connect to <strong>huggingface.co</strong> to download{' '}
            <strong>{pendingModel.name}</strong> ({pendingModel.sizeLabel}, {pendingModel.license}{' '}
            license) into your local user data folder and verify its SHA-256 checksum automatically.
          </p>
          <p className="card__desc">
            Source: <code>{pendingModel.sourcePageUrl}</code>
          </p>
          <div className="inline-actions">
            <button
              type="button"
              className="chat-btn chat-btn--primary"
              onClick={() => {
                const id = pendingModel.id;
                setPendingPermissionModelId(null);
                onDownloadModel(id);
              }}
            >
              Allow Download ({pendingModel.sizeLabel})
            </button>
            <button
              type="button"
              className="chat-btn"
              onClick={() => setPendingPermissionModelId(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Active Download Progress */}
      {downloadProgress && (
        <div className="card">
          <div className="card__row">
            <h3 className="card__subtitle">
              {downloadProgress.phase === 'downloading'
                ? 'Downloading GGUF Model...'
                : downloadProgress.phase === 'verifying'
                  ? 'Verifying SHA-256 Integrity...'
                  : downloadProgress.phase === 'completed'
                    ? 'Download Complete'
                    : 'Download Status'}
            </h3>
            {isDownloading && (
              <button
                type="button"
                className="chat-btn chat-btn--danger"
                onClick={onCancelDownload}
              >
                Cancel
              </button>
            )}
          </div>

          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${Math.max(2, Math.min(100, downloadProgress.percent))}%` }}
            />
          </div>

          <p className="card__desc">
            {downloadProgress.phase === 'downloading'
              ? `${formatBytes(downloadProgress.downloadedBytes)} / ${formatBytes(downloadProgress.totalBytes)} (${downloadProgress.percent}%) · ${formatBytes(downloadProgress.bytesPerSec)}/s`
              : downloadProgress.detail || `${downloadProgress.percent}%`}
          </p>
        </div>
      )}

      {/* Curated Apache-2.0 Model Catalog */}
      <div className="card">
        <h3 className="card__subtitle">Local GGUF Models (Apache-2.0 Open Source)</h3>
        <div className="model-list">
          {models.map((model) => {
            const isRecommended = recommendation.recommendedModelId === model.id;
            const isCompatible = recommendation.compatibleModelIds.includes(model.id);
            const isActive = config.activeModelId === model.id && model.installed;

            return (
              <div
                key={model.id}
                className={`model-item ${isActive ? 'model-item--active' : ''}`}
              >
                <div className="model-item__header">
                  <strong>{model.name}</strong>
                  <div className="chip-row" style={{ marginTop: 0 }}>
                    {isRecommended && <span className="memory-tag">Recommended</span>}
                    {isActive && <span className="memory-tag memory-tag--ok">Active</span>}
                    <span className="memory-tag">{model.license}</span>
                  </div>
                </div>

                <p className="card__desc">
                  {model.summary}
                  <br />
                  Size: <strong>{model.sizeLabel}</strong> · Est. RAM: ~{model.estimatedRuntimeRamGB}{' '}
                  GB · Min RAM: {model.minTotalRamGB} GB
                </p>

                <div className="inline-actions">
                  {model.installed ? (
                    <>
                      {!isActive && (
                        <button
                          type="button"
                          className="chat-btn chat-btn--primary"
                          onClick={() => onSelectModel(model.id)}
                          disabled={isBusy || isDownloading}
                        >
                          Use Model
                        </button>
                      )}
                      <button
                        type="button"
                        className="chat-btn chat-btn--danger"
                        onClick={() => onDeleteModel(model.id)}
                        disabled={isBusy || isDownloading}
                      >
                        Remove ({model.sizeLabel})
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="chat-btn chat-btn--primary"
                      onClick={() => setPendingPermissionModelId(model.id)}
                      disabled={isBusy || isDownloading || !isCompatible}
                      title={
                        isCompatible
                          ? `Download ${model.name} (${model.sizeLabel})`
                          : `Requires at least ${model.minTotalRamGB} GB RAM and ${model.recommendedDiskSpaceGB} GB free storage`
                      }
                    >
                      {isCompatible ? `Download (${model.sizeLabel})` : 'Insufficient RAM/Disk'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Runtime Performance & Windows Startup Controls */}
      <div className="card">
        <h3 className="card__subtitle">Engine &amp; Startup Preferences</h3>

        <label className="toggle-label">
          <input
            type="checkbox"
            checked={config.autoStartRuntime}
            onChange={(e) => onUpdateConfig({ autoStartRuntime: e.target.checked })}
          />
          <span>Start built-in AI engine automatically when Aira launches</span>
        </label>

        <label className="toggle-label">
          <input
            type="checkbox"
            checked={config.launchAtStartup}
            onChange={(e) => onUpdateConfig({ launchAtStartup: e.target.checked })}
          />
          <span>Launch Aira automatically at Windows startup (installed build)</span>
        </label>

        <div className="slider-field">
          <div className="slider-field__top">
            <span className="field-label">CPU Inference Threads</span>
            <span className="slider-field__val">{config.threads} threads</span>
          </div>
          <input
            type="range"
            min={2}
            max={Math.max(2, Math.min(8, hardware.logicalCores))}
            step={1}
            value={config.threads}
            onChange={(e) => onUpdateConfig({ threads: Number(e.target.value) })}
          />
        </div>
      </div>
    </section>
  );
};
