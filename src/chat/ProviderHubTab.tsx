import React, { useState } from 'react';
import type {
  AiAppSettings,
  CredentialProviderId,
  CredentialStatusMap,
  ProviderHealth,
  ProviderKind,
  ProviderSettings,
  RuntimeOverview,
} from '../types/ai';

interface ProviderHubTabProps {
  settings: AiAppSettings;
  credentialStatus: CredentialStatusMap | null;
  runtimeOverview: RuntimeOverview | null;
  backendOffline: boolean;
  onSwitchProvider: (provider: ProviderKind, updatedSettings?: ProviderSettings) => Promise<void>;
  onSaveProviderConfig: (updatedProvider: ProviderSettings) => Promise<void>;
  onOpenLocalModels: () => void;
  onCredentialsChanged: (status: CredentialStatusMap) => void;
}

interface ProviderCardMeta {
  id: Exclude<ProviderKind, 'ollama'>;
  title: string;
  badge: string;
  description: string;
  isExternal: boolean;
  credentialKey?: CredentialProviderId;
  curatedModels: string[];
  keyPlaceholder?: string;
}

const PROVIDER_CARDS: readonly ProviderCardMeta[] = [
  {
    id: 'local_embedded',
    title: 'Local AI (Built-in)',
    badge: 'Default · Free & Private',
    description:
      "Runs on your own PC via Aira's bundled llama.cpp engine. Works offline with zero API fees.",
    isExternal: false,
    curatedModels: [],
  },
  {
    id: 'openai',
    title: 'OpenAI API',
    badge: 'External · BYOK',
    description: 'Connect your official OpenAI API key to use GPT models.',
    isExternal: true,
    credentialKey: 'openai',
    curatedModels: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4.1'],
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'gemini',
    title: 'Google Gemini API',
    badge: 'External · BYOK',
    description: 'Connect your official Google Gemini Developer API key (sent via x-goog-api-key header).',
    isExternal: true,
    credentialKey: 'gemini',
    curatedModels: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    keyPlaceholder: 'AIza...',
  },
  {
    id: 'anthropic',
    title: 'Anthropic Claude API',
    badge: 'External · BYOK',
    description: 'Connect your official Anthropic API key for Claude Messages API.',
    isExternal: true,
    credentialKey: 'anthropic',
    curatedModels: ['claude-haiku-4-5', 'claude-sonnet-4-6', 'claude-sonnet-5-5'],
    keyPlaceholder: 'sk-ant-...',
  },
  {
    id: 'openai_compatible',
    title: 'Custom Provider',
    badge: 'OpenAI-Compatible',
    description:
      'Connect any OpenAI-compatible server (LM Studio, vLLM, Groq, OpenRouter, or self-hosted endpoint).',
    isExternal: true,
    credentialKey: 'openai_compatible',
    curatedModels: ['local-model'],
    keyPlaceholder: 'Optional API key...',
  },
];

function getSelectedModelForProvider(
  provider: ProviderKind,
  cfg: ProviderSettings,
  runtimeOverview: RuntimeOverview | null,
): string {
  switch (provider) {
    case 'local_embedded':
      return runtimeOverview?.status.llamaModelName ?? runtimeOverview?.config.activeModelId ?? 'No local model selected';
    case 'openai':
      return cfg.openai_model || 'gpt-4o-mini';
    case 'gemini':
      return cfg.gemini_model || 'gemini-2.5-flash';
    case 'anthropic':
      return cfg.anthropic_model || 'claude-haiku-4-5';
    case 'openai_compatible':
      return cfg.external_model || 'local-model';
    case 'ollama':
    default:
      return cfg.ollama_model || 'qwen2.5:1.5b';
  }
}

export const ProviderHubTab: React.FC<ProviderHubTabProps> = ({
  settings,
  credentialStatus,
  runtimeOverview,
  backendOffline,
  onSwitchProvider,
  onSaveProviderConfig,
  onOpenLocalModels,
  onCredentialsChanged,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ProviderSettings>(settings.provider);
  const [keyInput, setKeyInput] = useState<string>('');
  const [acknowledgedTerms, setAcknowledgedTerms] = useState<Record<string, boolean>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [fetchingModelsId, setFetchingModelsId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, ProviderHealth>>({});
  const [fetchedModels, setFetchedModels] = useState<Record<string, string[]>>({});
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const openConfigure = (card: ProviderCardMeta) => {
    if (expandedId === card.id) {
      setExpandedId(null);
      return;
    }
    setDraft(settings.provider);
    setKeyInput('');
    setFeedback(null);
    setExpandedId(card.id);
  };

  const getDraftModel = (id: ProviderKind): string => {
    if (id === 'openai') return draft.openai_model || 'gpt-4o-mini';
    if (id === 'gemini') return draft.gemini_model || 'gemini-2.5-flash';
    if (id === 'anthropic') return draft.anthropic_model || 'claude-haiku-4-5';
    if (id === 'openai_compatible') return draft.external_model || 'local-model';
    return draft.ollama_model || 'qwen2.5:1.5b';
  };

  const setDraftModel = (id: ProviderKind, model: string) => {
    setDraft((prev) => {
      if (id === 'openai') return { ...prev, openai_model: model };
      if (id === 'gemini') return { ...prev, gemini_model: model };
      if (id === 'anthropic') return { ...prev, anthropic_model: model };
      if (id === 'openai_compatible') return { ...prev, external_model: model };
      return { ...prev, ollama_model: model };
    });
  };

  const handleTestProvider = async (card: ProviderCardMeta, useUnsavedKey = false) => {
    if (!window.companionAPI?.aiTestProvider) return;
    setTestingId(card.id);
    setFeedback(null);

    const model =
      expandedId === card.id
        ? getDraftModel(card.id)
        : getSelectedModelForProvider(card.id, settings.provider, runtimeOverview);
    const baseUrl =
      card.id === 'openai_compatible'
        ? expandedId === card.id
          ? draft.external_base_url
          : settings.provider.external_base_url
        : undefined;

    const res = await window.companionAPI.aiTestProvider({
      provider: card.id,
      model: card.id === 'local_embedded' ? undefined : model,
      base_url: baseUrl,
      apiKeyOverride: useUnsavedKey && keyInput.trim() ? keyInput.trim() : undefined,
    });

    setTestingId(null);

    if (!res.ok || !res.data) {
      setTestResults((prev) => ({
        ...prev,
        [card.id]: {
          ok: false,
          provider: card.id,
          model,
          detail: res.error ?? 'Connection test failed.',
          available_models: [],
        },
      }));
      return;
    }

    const result = res.data;
    setTestResults((prev) => ({ ...prev, [card.id]: result }));
    if (result.available_models.length > 0) {
      setFetchedModels((prev) => ({ ...prev, [card.id]: result.available_models }));
    }
  };

  const handleFetchModels = async (card: ProviderCardMeta) => {
    if (!window.companionAPI?.aiFetchProviderModels) return;
    setFetchingModelsId(card.id);
    setFeedback(null);

    const res = await window.companionAPI.aiFetchProviderModels({
      provider: card.id,
      model: getDraftModel(card.id),
      base_url: card.id === 'openai_compatible' ? draft.external_base_url : undefined,
    });

    setFetchingModelsId(null);
    if (!res.ok || !res.data) {
      setFeedback({ kind: 'err', text: res.error ?? 'Could not fetch models.' });
      return;
    }

    if (res.data.models.length > 0) {
      const liveModels = res.data.models;
      setFetchedModels((prev) => ({ ...prev, [card.id]: liveModels }));

      const currentModel = getDraftModel(card.id);
      if (!liveModels.includes(currentModel)) {
        setDraftModel(card.id, liveModels[0]);
        setFeedback({
          kind: 'ok',
          text: `Loaded ${liveModels.length} live models and auto-selected '${liveModels[0]}'. Click Save & Use to apply.`,
        });
      } else {
        setFeedback({
          kind: 'ok',
          text: `Loaded ${liveModels.length} available models from ${card.title}.`,
        });
      }
    } else {
      setFeedback({ kind: 'err', text: res.data.detail || 'No models returned.' });
    }
  };

  const handleSaveApiKey = async (card: ProviderCardMeta) => {
    if (!card.credentialKey || !window.companionAPI?.credentialsSetKey) return;
    if (!acknowledgedTerms[card.id]) {
      setFeedback({
        kind: 'err',
        text: 'Please review and acknowledge the cost & privacy notice before connecting an external provider.',
      });
      return;
    }
    const trimmed = keyInput.trim();
    if (!trimmed) {
      setFeedback({ kind: 'err', text: 'Enter an API key first.' });
      return;
    }

    const res = await window.companionAPI.credentialsSetKey({
      provider: card.credentialKey,
      apiKey: trimmed,
    });
    if (!res.ok || !res.status) {
      setFeedback({ kind: 'err', text: res.error ?? 'Failed to save API key securely.' });
      return;
    }

    // Immediately clear key input from React state
    setKeyInput('');
    onCredentialsChanged(res.status);
    setFeedback({
      kind: 'ok',
      text: `API key encrypted and saved via OS secure storage. Testing connection...`,
    });
    await handleTestProvider(card, false);
  };

  const handleDeleteApiKey = async (card: ProviderCardMeta) => {
    if (!card.credentialKey || !window.companionAPI?.credentialsDeleteKey) return;
    const res = await window.companionAPI.credentialsDeleteKey(card.credentialKey);
    if (res.ok && res.status) {
      onCredentialsChanged(res.status);
      setFeedback({ kind: 'ok', text: `Deleted stored API key for ${card.title}.` });
    }
  };

  const handleSaveModelAndUrl = async (card: ProviderCardMeta, activateNow: boolean) => {
    if (card.isExternal && activateNow && !acknowledgedTerms[card.id]) {
      const hasStoredKey = card.credentialKey ? Boolean(credentialStatus?.stored[card.credentialKey]) : false;
      if (!hasStoredKey && card.id !== 'openai_compatible') {
        setFeedback({
          kind: 'err',
          text: 'Store a valid API key and acknowledge the cost & privacy notice before activating this provider.',
        });
        return;
      }
    }

    const nextProviderSettings: ProviderSettings = {
      ...draft,
      provider: activateNow ? card.id : settings.provider.provider,
    };

    if (activateNow) {
      await onSwitchProvider(card.id, nextProviderSettings);
      setFeedback({ kind: 'ok', text: `Switched active AI brain to ${card.title} without restarting.` });
    } else {
      await onSaveProviderConfig(nextProviderSettings);
      setFeedback({ kind: 'ok', text: `Saved ${card.title} model configuration.` });
    }
  };

  const encryptionOk = credentialStatus?.encryptionAvailable ?? true;

  return (
    <section className="panel-scroll">
      <div className="card">
        <h2 className="card__title">AI Provider Hub (Bring Your Own Key)</h2>
        <p className="card__desc">
          Aira&apos;s personality, emotional state, and SQLite long-term memory stay identical no
          matter which AI brain you choose. Switch providers anytime without restarting.
        </p>
        {!encryptionOk && (
          <div className="chat-inline-error" style={{ margin: 0 }}>
            OS-level secure encryption (Windows DPAPI / Electron safeStorage) is unavailable on
            this session. External API key storage is disabled because Aira never stores keys in
            plaintext. Free Local AI remains fully available.
          </div>
        )}
      </div>

      <div className="provider-grid">
        {PROVIDER_CARDS.map((card) => {
          const isActive = settings.provider.provider === card.id;
          const isExpanded = expandedId === card.id;
          const hasKey = card.credentialKey
            ? Boolean(credentialStatus?.stored[card.credentialKey])
            : true;
          const selectedModel = getSelectedModelForProvider(
            card.id,
            settings.provider,
            runtimeOverview,
          );
          const testRes = testResults[card.id];
          const localRunning =
            card.id === 'local_embedded' && runtimeOverview?.status.llamaStatus === 'running';

          const statusLabel = testRes
            ? testRes.ok
              ? 'Verified'
              : testRes.error_code === 'unsupported_model'
                ? 'Incompatible Model'
                : testRes.error_code === 'rate_limit' || testRes.error_code === 'insufficient_credits'
                  ? 'No Quota / Credits'
                  : 'Connection Error'
            : card.id === 'local_embedded'
              ? localRunning
                ? 'Running Locally'
                : 'Ready to Configure'
              : hasKey
                ? 'Key Stored'
                : 'Not Configured';

          const statusTone = testRes
            ? testRes.ok
              ? 'ok'
              : 'err'
            : card.id === 'local_embedded'
              ? localRunning
                ? 'ok'
                : 'warn'
              : hasKey
                ? 'ok'
                : 'muted';

          const modelChoices = Array.from(
            new Set([...(fetchedModels[card.id] ?? []), ...card.curatedModels, getDraftModel(card.id)]),
          ).filter(Boolean);

          return (
            <div
              key={card.id}
              className={`card provider-card ${isActive ? 'provider-card--active' : ''}`}
            >
              <div className="provider-card__top">
                <div>
                  <div className="provider-card__title-row">
                    <strong>{card.title}</strong>
                    {isActive && <span className="memory-tag memory-tag--ok">Active</span>}
                    <span className="memory-tag">{card.badge}</span>
                  </div>
                  <p className="card__desc">{card.description}</p>
                </div>
              </div>

              <div className="provider-card__meta">
                <span>
                  Status:{' '}
                  <strong className={`status-text status-text--${statusTone}`}>
                    {statusLabel}
                  </strong>
                </span>
                <span>
                  Model: <code>{selectedModel}</code>
                </span>
              </div>

              {testRes && (
                <div
                  className={testRes.ok ? 'chat-inline-ok' : 'chat-inline-error'}
                  style={{ margin: 0 }}
                >
                  {testRes.detail}
                  {!testRes.ok && card.isExternal && isActive && (
                    <div style={{ marginTop: 6 }}>
                      <button
                        type="button"
                        className="chat-btn chat-btn--primary"
                        onClick={() => void onSwitchProvider('local_embedded')}
                      >
                        Switch Back to Free Local AI
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="inline-actions">
                {!isActive && (
                  <button
                    type="button"
                    className="chat-btn chat-btn--primary"
                    disabled={backendOffline || (card.isExternal && card.id !== 'openai_compatible' && !hasKey)}
                    onClick={() => void onSwitchProvider(card.id)}
                    title={
                      card.isExternal && card.id !== 'openai_compatible' && !hasKey
                        ? 'Configure and save your API key first'
                        : `Switch active AI brain to ${card.title}`
                    }
                  >
                    Use Provider
                  </button>
                )}

                <button
                  type="button"
                  className="chat-btn"
                  disabled={backendOffline || testingId === card.id}
                  onClick={() => void handleTestProvider(card, false)}
                >
                  {testingId === card.id ? 'Testing...' : 'Test Connection'}
                </button>

                {card.id === 'local_embedded' ? (
                  <button
                    type="button"
                    className="chat-btn"
                    onClick={onOpenLocalModels}
                  >
                    Configure Models
                  </button>
                ) : (
                  <button
                    type="button"
                    className="chat-btn"
                    onClick={() => openConfigure(card)}
                  >
                    {isExpanded ? 'Close' : 'Configure'}
                  </button>
                )}
              </div>

              {/* External Provider Configuration Drawer */}
              {isExpanded && card.isExternal && (
                <div className="provider-drawer">
                  <div className="transparency-box">
                    <strong>Cost &amp; Privacy Notice</strong>
                    <ul>
                      <li>
                        <strong>{card.title}</strong> may charge per token for API usage.
                      </li>
                      <li>
                        API billing is separate from consumer subscriptions (ChatGPT Plus, Gemini
                        Advanced, Claude Pro); you are responsible for your API billing.
                      </li>
                      <li>
                        Conversations sent to external providers are processed under that
                        provider&apos;s policies. Free, private <strong>Local AI</strong> is always
                        available offline.
                      </li>
                    </ul>
                    <label className="toggle-label">
                      <input
                        type="checkbox"
                        checked={Boolean(acknowledgedTerms[card.id])}
                        onChange={(e) =>
                          setAcknowledgedTerms((prev) => ({
                            ...prev,
                            [card.id]: e.target.checked,
                          }))
                        }
                      />
                      <span>I understand external API billing and privacy terms</span>
                    </label>
                  </div>

                  {card.id === 'openai_compatible' && (
                    <div className="field-group">
                      <label className="field-label">Endpoint Base URL</label>
                      <input
                        type="text"
                        className="chat-input"
                        value={draft.external_base_url}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, external_base_url: e.target.value }))
                        }
                        placeholder="http://127.0.0.1:1234/v1"
                      />
                    </div>
                  )}

                  {/* Secure BYOK Credential Management */}
                  {card.credentialKey && (
                    <div className="field-group">
                      <div className="card__row">
                        <label className="field-label">
                          API Key ({hasKey ? 'Encrypted Key Stored' : 'Not Set'})
                        </label>
                        {hasKey && (
                          <button
                            type="button"
                            className="chat-btn chat-btn--danger"
                            style={{ height: 24, fontSize: 11 }}
                            onClick={() => void handleDeleteApiKey(card)}
                          >
                            Delete Key
                          </button>
                        )}
                      </div>
                      <div className="memory-form">
                        <input
                          type="password"
                          className="chat-input"
                          autoComplete="off"
                          placeholder={
                            hasKey
                              ? 'Enter new key to replace stored key...'
                              : card.keyPlaceholder
                          }
                          value={keyInput}
                          onChange={(e) => setKeyInput(e.target.value)}
                          disabled={!encryptionOk}
                        />
                        <button
                          type="button"
                          className="chat-btn chat-btn--primary"
                          disabled={!encryptionOk || !keyInput.trim()}
                          onClick={() => void handleSaveApiKey(card)}
                        >
                          {hasKey ? 'Replace Key' : 'Save Key'}
                        </button>
                      </div>
                      <span className="card__desc">
                        Stored encrypted with Windows DPAPI (Electron safeStorage). Never saved in
                        SQLite or sent to any Aira server.
                      </span>
                    </div>
                  )}

                  {/* Official Model Selector & Live Model Discovery */}
                  <div className="field-group">
                    <div className="card__row">
                      <label className="field-label">Selected Model</label>
                      <button
                        type="button"
                        className="chat-btn"
                        style={{ height: 24, fontSize: 11 }}
                        disabled={backendOffline || fetchingModelsId === card.id}
                        onClick={() => void handleFetchModels(card)}
                      >
                        {fetchingModelsId === card.id ? 'Fetching...' : 'Fetch Models'}
                      </button>
                    </div>
                    <select
                      className="chat-select"
                      value={getDraftModel(card.id)}
                      onChange={(e) => setDraftModel(card.id, e.target.value)}
                    >
                      {modelChoices.map((modelId) => (
                        <option key={modelId} value={modelId}>
                          {modelId}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      className="chat-input"
                      value={getDraftModel(card.id)}
                      onChange={(e) => setDraftModel(card.id, e.target.value)}
                      placeholder="Or enter an official model ID"
                    />
                  </div>

                  {feedback && (
                    <div
                      className={feedback.kind === 'ok' ? 'chat-inline-ok' : 'chat-inline-error'}
                      style={{ margin: 0 }}
                    >
                      {feedback.text}
                    </div>
                  )}

                  <div className="inline-actions">
                    <button
                      type="button"
                      className="chat-btn chat-btn--primary"
                      disabled={backendOffline}
                      onClick={() => void handleSaveModelAndUrl(card, true)}
                    >
                      Save &amp; Use {card.title}
                    </button>
                    <button
                      type="button"
                      className="chat-btn"
                      disabled={backendOffline}
                      onClick={() => void handleSaveModelAndUrl(card, false)}
                    >
                      Save Model Only
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
