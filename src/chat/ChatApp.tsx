import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActionPlan,
  AiAppSettings,
  AiEmotionName,
  AutomationExecutionResult,
  AutomationOverview,
  AutomationPermissionsPatch,
  AutomationToolRequest,
  BackendHealth,
  ChatMessage,
  ContextAwarenessSettingsPatch,
  ContextOverview,
  ConversationSummary,
  CredentialStatusMap,
  EmotionalState,
  FileSearchHit,
  MemoryCategory,
  MemoryRecord,
  MemorySuggestion,
  ModelDownloadProgress,
  ProposedToolAction,
  ProviderKind,
  ProviderSettings,
  ResponseDiagnostics,
  RuntimeConfig,
  RuntimeOverview,
  RuntimeTestResult,
} from '../types/ai';
import { AutomationTab } from './AutomationTab';
import { ContextTab } from './ContextTab';
import { ModelsSetupTab } from './ModelsSetupTab';
import { ProviderHubTab } from './ProviderHubTab';
import '../styles/chat.css';

type ActiveTab = 'chat' | 'actions' | 'context' | 'providers' | 'models' | 'memory' | 'settings';

const DEFAULT_SETTINGS: AiAppSettings = {
  provider: {
    provider: 'local_embedded',
    embedded_llama_url: 'http://127.0.0.1:8766/v1',
    openai_model: 'gpt-4o-mini',
    gemini_model: 'gemini-2.5-flash',
    anthropic_model: 'claude-haiku-4-5',
    ollama_base_url: 'http://127.0.0.1:11434',
    ollama_model: 'qwen2.5:1.5b',
    external_base_url: 'http://127.0.0.1:1234/v1',
    external_model: 'local-model',
    temperature: 0.75,
  },
  personality: {
    name: 'Aira',
    playfulness: 75,
    sarcasm: 45,
    warmth: 70,
    curiosity: 80,
    assertiveness: 65,
    custom_notes: '',
  },
  memory_enabled: true,
  external_api_key_configured: false,
};

const RECOMMENDED_MODELS = [
  { name: 'qwen2.5:1.5b', note: 'Fastest on i5-8265U (~1 GB RAM)' },
  { name: 'qwen2.5:3b', note: 'Balanced quality & speed (~2 GB RAM)' },
  { name: 'llama3.2:3b', note: 'Natural casual banter (~2 GB RAM)' },
];

export const ChatApp: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('chat');
  const [health, setHealth] = useState<BackendHealth | null>(null);
  const [backendOffline, setBackendOffline] = useState<boolean>(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [settings, setSettings] = useState<AiAppSettings>(DEFAULT_SETTINGS);
  const [settingsDraft, setSettingsDraft] = useState<AiAppSettings>(DEFAULT_SETTINGS);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState<boolean>(false);

  const [emotion, setEmotion] = useState<EmotionalState | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [inputText, setInputText] = useState<string>('');
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatErrorFallbackLocal, setChatErrorFallbackLocal] = useState<boolean>(false);
  const [lastFailedMessage, setLastFailedMessage] = useState<string | null>(null);
  const [localHandoffNotice, setLocalHandoffNotice] = useState<string | null>(null);
  const [memorySuggestion, setMemorySuggestion] = useState<MemorySuggestion | null>(null);
  const [credentialStatus, setCredentialStatus] = useState<CredentialStatusMap | null>(null);
  const [automationOverview, setAutomationOverview] = useState<AutomationOverview | null>(null);
  const [contextOverview, setContextOverview] = useState<ContextOverview | null>(null);

  const lastSubmittedTextRef = useRef<string>('');

  // Memory management state
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [newMemoryCategory, setNewMemoryCategory] = useState<MemoryCategory>('preference');
  const [newMemoryText, setNewMemoryText] = useState<string>('');
  const [memoryError, setMemoryError] = useState<string | null>(null);
  const [memoryNotice, setMemoryNotice] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);

  // Self-contained AI Runtime & Model Manager state
  const [runtimeOverview, setRuntimeOverview] = useState<RuntimeOverview | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<ModelDownloadProgress | null>(null);
  const [runtimeBusy, setRuntimeBusy] = useState<boolean>(false);
  const [dismissedSetupBanner, setDismissedSetupBanner] = useState<boolean>(false);

  const activeStreamIdRef = useRef<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, isStreaming, scrollToBottom]);

  const refreshHealth = useCallback(async () => {
    if (!window.companionAPI?.aiHealth) {
      setBackendOffline(true);
      setStatusError('Chat requires running inside the Electron desktop application.');
      return;
    }

    const res = await window.companionAPI.aiHealth();
    if (!res.ok || !res.data) {
      setBackendOffline(true);
      setHealth(null);
      setStatusError(
        res.error ?? 'Aira AI backend is offline. Run `npm run backend` in your project folder.',
      );
      return;
    }

    setBackendOffline(false);
    setStatusError(null);
    setHealth(res.data);
    setEmotion(res.data.emotional_state);
  }, []);

  const loadConversations = useCallback(async () => {
    if (!window.companionAPI?.aiListConversations) return;
    const res = await window.companionAPI.aiListConversations();
    if (res.ok && res.data) {
      setConversations(res.data);
      return res.data;
    }
    return [];
  }, []);

  const openConversation = useCallback(async (convId: string) => {
    if (!window.companionAPI?.aiGetConversation) return;
    setActiveConversationId(convId);
    setMemorySuggestion(null);
    setChatError(null);
    const res = await window.companionAPI.aiGetConversation(convId);
    if (res.ok && res.data) {
      setMessages(res.data.messages);
    }
  }, []);

  const loadMemories = useCallback(async () => {
    if (!window.companionAPI?.aiListMemories) return;
    const res = await window.companionAPI.aiListMemories();
    if (res.ok && res.data) {
      setMemories(res.data);
    }
  }, []);

  const loadSettings = useCallback(async () => {
    if (!window.companionAPI?.aiGetSettings) return;
    const res = await window.companionAPI.aiGetSettings();
    if (res.ok && res.data) {
      setSettings(res.data);
      setSettingsDraft(res.data);
    }
  }, []);

  const loadRuntimeOverview = useCallback(async () => {
    if (!window.companionAPI?.runtimeGetOverview) return;
    try {
      const overview = await window.companionAPI.runtimeGetOverview();
      setRuntimeOverview(overview);
    } catch {
      // ignore if outside Electron
    }
  }, []);

  const loadCredentialStatus = useCallback(async () => {
    if (!window.companionAPI?.credentialsGetStatus) return;
    try {
      const status = await window.companionAPI.credentialsGetStatus();
      setCredentialStatus(status);
    } catch {
      // ignore outside Electron
    }
  }, []);

  const loadAutomationOverview = useCallback(async (refreshApps: boolean = false) => {
    if (!window.companionAPI?.automationGetOverview) return;
    try {
      const overview = await window.companionAPI.automationGetOverview(refreshApps);
      setAutomationOverview(overview);
    } catch {
      // ignore outside Electron
    }
  }, []);

  const loadContextOverview = useCallback(async () => {
    if (!window.companionAPI?.contextGetOverview) return;
    try {
      const overview = await window.companionAPI.contextGetOverview();
      setContextOverview(overview);
    } catch {
      // ignore outside Electron
    }
  }, []);

  const bootstrap = useCallback(async () => {
    await loadCredentialStatus();
    await loadAutomationOverview(false);
    await loadContextOverview();
    await loadRuntimeOverview();
    await refreshHealth();
    await loadSettings();
    await loadMemories();
    const list = await loadConversations();
    if (list && list.length > 0) {
      await openConversation(list[0].id);
    }
  }, [
    loadCredentialStatus,
    loadAutomationOverview,
    loadContextOverview,
    loadRuntimeOverview,
    refreshHealth,
    loadSettings,
    loadMemories,
    loadConversations,
    openConversation,
  ]);

  useEffect(() => {
    document.title = 'Aira — Chat & AI Brain';
    void bootstrap();
  }, [bootstrap]);

  // Listen to live embedded runtime status & model download progress from Electron main
  useEffect(() => {
    const unsubStatus = window.companionAPI?.onRuntimeStatus?.((status) => {
      setRuntimeOverview((prev) => (prev ? { ...prev, status } : prev));
      if (status.backendStatus === 'running' || status.llamaStatus === 'running') {
        void refreshHealth();
      }
    });

    const unsubDownload = window.companionAPI?.onModelDownloadProgress?.((progress) => {
      setDownloadProgress(progress);
      if (progress.phase === 'completed') {
        void loadRuntimeOverview();
        void refreshHealth();
      }
    });

    const unsubContext = window.companionAPI?.onContextOverview?.((overview) => {
      setContextOverview(overview);
    });

    return () => {
      unsubStatus?.();
      unsubDownload?.();
      unsubContext?.();
    };
  }, [loadRuntimeOverview, refreshHealth]);

  // Subscribe to SSE streaming tokens forwarded by Electron main process
  useEffect(() => {
    if (!window.companionAPI?.onAiStreamEvent) return undefined;

    return window.companionAPI.onAiStreamEvent((event) => {
      if (event.streamId !== activeStreamIdRef.current) return;

      if (event.type === 'meta') {
        const convId = String(event.payload.conversation_id ?? '');
        if (convId) {
          setActiveConversationId(convId);
        }
      } else if (event.type === 'token') {
        const chunk = String(event.payload.text ?? '');
        if (!chunk) return;
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === event.streamId
              ? { ...msg, content: msg.content + chunk }
              : msg,
          ),
        );
      } else if (event.type === 'done') {
        const finalReply = String(event.payload.reply ?? '');
        const replyEmotion = (event.payload.emotion as AiEmotionName | undefined) ?? 'neutral';
        const nextEmotionState = event.payload.emotional_state as EmotionalState | undefined;
        const suggestion = event.payload.memory_suggestion as MemorySuggestion | null | undefined;
        const proposedAction = event.payload.proposed_action as ProposedToolAction | null | undefined;
        const actionPlan = event.payload.action_plan as ActionPlan | null | undefined;
        const diagnostics = event.payload.diagnostics as ResponseDiagnostics | null | undefined;
        const convId = String(event.payload.conversation_id ?? '');

        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === event.streamId
              ? {
                  ...msg,
                  conversation_id: convId || msg.conversation_id,
                  content: finalReply || msg.content,
                  emotion: replyEmotion,
                  provider: diagnostics?.provider ?? msg.provider,
                  model: diagnostics?.model ?? msg.model,
                  intent: diagnostics?.intent ?? msg.intent,
                  diagnostics: diagnostics ?? undefined,
                  streaming: false,
                }
              : msg,
          ),
        );

        if (nextEmotionState) {
          setEmotion(nextEmotionState);
        }
        if (suggestion && suggestion.content) {
          setMemorySuggestion(suggestion);
        }

        const planSteps = actionPlan?.steps?.length
          ? actionPlan.steps
          : proposedAction
            ? [proposedAction]
            : [];

        if (planSteps.length > 0 && window.companionAPI?.automationExecutePlan) {
          const targetMsgId = event.streamId;
          void window.companionAPI
            .automationExecutePlan({
              conversationId: convId || activeConversationId,
              intent: actionPlan?.intent ?? planSteps[0].action,
              steps: planSteps,
            })
            .then((planRes) => {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === targetMsgId ? { ...msg, planResult: planRes } : msg,
                ),
              );
              void loadAutomationOverview(false);
            });
        } else if (proposedAction && window.companionAPI?.automationExecute) {
          const targetMsgId = event.streamId;
          void window.companionAPI
            .automationExecute({ request: proposedAction, source: 'chat' })
            .then((actionRes) => {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === targetMsgId ? { ...msg, actionResult: actionRes } : msg,
                ),
              );
              void loadAutomationOverview(false);
            });
        }

        setLastFailedMessage(null);
        activeStreamIdRef.current = null;
        setIsStreaming(false);
        void loadConversations();
      } else if (event.type === 'error') {
        const detail = String(event.payload.detail ?? 'AI request failed.');
        const canFallback = Boolean(event.payload.can_fallback_to_local);
        setChatError(detail);
        setChatErrorFallbackLocal(canFallback);
        if (canFallback && lastSubmittedTextRef.current) {
          setLastFailedMessage(lastSubmittedTextRef.current);
        }
        setMessages((prev) =>
          prev.filter((msg) => !(msg.id === event.streamId && !msg.content.trim())),
        );
        activeStreamIdRef.current = null;
        setIsStreaming(false);
      }
    });
  }, [activeConversationId, loadAutomationOverview, loadConversations]);

  const sendMessageText = useCallback(
    (rawText: string, appendUserBubble: boolean = true) => {
      const text = rawText.trim();
      if (!text || isStreaming || !window.companionAPI?.aiStartChatStream) return;

      lastSubmittedTextRef.current = text;
      setChatError(null);
      setChatErrorFallbackLocal(false);
      setLastFailedMessage(null);
      setMemorySuggestion(null);

      const nowIso = new Date().toISOString();
      const streamId = `stream_${Date.now()}`;
      activeStreamIdRef.current = streamId;
      setIsStreaming(true);

      const assistantPlaceholder: ChatMessage = {
        id: streamId,
        conversation_id: activeConversationId ?? '',
        role: 'assistant',
        content: '',
        created_at: nowIso,
        streaming: true,
      };

      if (appendUserBubble) {
        const userMsg: ChatMessage = {
          id: `user_${Date.now()}`,
          conversation_id: activeConversationId ?? '',
          role: 'user',
          content: text,
          created_at: nowIso,
        };
        setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
      } else {
        setMessages((prev) => [...prev, assistantPlaceholder]);
      }

      window.companionAPI.aiStartChatStream({
        streamId,
        conversation_id: activeConversationId,
        message: text,
      });
    },
    [activeConversationId, isStreaming],
  );

  const handleSendMessage = useCallback(() => {
    const text = inputText.trim();
    if (!text || isStreaming) return;
    setInputText('');
    setLocalHandoffNotice(null);
    sendMessageText(text, true);
  }, [inputText, isStreaming, sendMessageText]);

  const handleCancelStream = useCallback(() => {
    window.companionAPI?.aiCancelChatStream();
    activeStreamIdRef.current = null;
    setIsStreaming(false);
  }, []);

  const handleNewConversation = useCallback(async () => {
    if (!window.companionAPI?.aiCreateConversation) return;
    setChatError(null);
    setMemorySuggestion(null);
    const res = await window.companionAPI.aiCreateConversation('New Conversation');
    if (res.ok && res.data) {
      setActiveConversationId(res.data.id);
      setMessages([]);
      await loadConversations();
    } else {
      setChatError(res.error ?? 'Could not create conversation.');
    }
  }, [loadConversations]);

  const handleClearConversation = useCallback(async () => {
    if (!activeConversationId || !window.companionAPI?.aiClearConversation) return;
    const res = await window.companionAPI.aiClearConversation(activeConversationId);
    if (res.ok) {
      setMessages([]);
      setMemorySuggestion(null);
      await loadConversations();
    }
  }, [activeConversationId, loadConversations]);

  const handleDeleteConversation = useCallback(async () => {
    if (!activeConversationId || !window.companionAPI?.aiDeleteConversation) return;
    const res = await window.companionAPI.aiDeleteConversation(activeConversationId);
    if (res.ok) {
      const updated = await loadConversations();
      if (updated && updated.length > 0) {
        await openConversation(updated[0].id);
      } else {
        setActiveConversationId(null);
        setMessages([]);
      }
    }
  }, [activeConversationId, loadConversations, openConversation]);

  const handleApproveMemorySuggestion = useCallback(async () => {
    if (!memorySuggestion || !window.companionAPI?.aiAddMemory) return;
    const res = await window.companionAPI.aiAddMemory({
      category: memorySuggestion.category,
      content: memorySuggestion.content,
      source_conversation_id: activeConversationId,
    });
    if (res.ok) {
      setMemorySuggestion(null);
      await loadMemories();
    } else {
      setChatError(res.error ?? 'Could not save memory.');
    }
  }, [activeConversationId, loadMemories, memorySuggestion]);

  const handleAddManualMemory = useCallback(async () => {
    const content = newMemoryText.trim();
    if (!content || !window.companionAPI?.aiAddMemory) return;
    setMemoryError(null);
    setMemoryNotice(null);

    const res = await window.companionAPI.aiAddMemory({
      category: newMemoryCategory,
      content,
    });
    if (!res.ok) {
      setMemoryError(res.error ?? 'Memory could not be saved.');
      return;
    }

    setNewMemoryText('');
    setMemoryNotice('Saved to user-approved long-term memory.');
    await loadMemories();
  }, [loadMemories, newMemoryCategory, newMemoryText]);

  const handleDeleteMemory = useCallback(
    async (id: number) => {
      if (!window.companionAPI?.aiDeleteMemory) return;
      const res = await window.companionAPI.aiDeleteMemory(id);
      if (res.ok) {
        await loadMemories();
      }
    },
    [loadMemories],
  );

  const handleClearAllMemories = useCallback(async () => {
    if (!window.companionAPI?.aiClearMemories) return;
    const res = await window.companionAPI.aiClearMemories();
    if (res.ok) {
      setConfirmClearAll(false);
      setMemoryNotice('All long-term memories cleared.');
      await loadMemories();
    }
  }, [loadMemories]);

  const handleToggleMemoryEnabled = useCallback(
    async (enabled: boolean) => {
      if (!window.companionAPI?.aiSetMemoryEnabled) return;
      const res = await window.companionAPI.aiSetMemoryEnabled(enabled);
      if (res.ok && res.data) {
        setSettings(res.data);
        setSettingsDraft(res.data);
        setMemoryNotice(enabled ? 'Long-term memory enabled.' : 'Long-term memory paused.');
      }
    },
    [],
  );

  const handleSaveSettings = useCallback(async () => {
    if (!window.companionAPI?.aiUpdateSettings) return;
    setSavingSettings(true);
    setSettingsNotice(null);

    const res = await window.companionAPI.aiUpdateSettings({
      provider: settingsDraft.provider,
      personality: settingsDraft.personality,
      memory_enabled: settingsDraft.memory_enabled,
    });

    setSavingSettings(false);
    if (!res.ok || !res.data) {
      setSettingsNotice(res.error ?? 'Failed to save settings.');
      return;
    }

    setSettings(res.data);
    setSettingsDraft(res.data);
    setSettingsNotice('Settings saved.');
    await refreshHealth();
  }, [refreshHealth, settingsDraft]);

  // --- Self-contained AI Runtime & Model Manager handlers ---
  const handleDownloadModel = useCallback(
    async (modelId: string) => {
      if (!window.companionAPI?.runtimeDownloadModel) return;
      setRuntimeBusy(true);
      await window.companionAPI.runtimeDownloadModel(modelId);
      setRuntimeBusy(false);
      await loadRuntimeOverview();
      await refreshHealth();
    },
    [loadRuntimeOverview, refreshHealth],
  );

  const handleCancelDownload = useCallback(() => {
    window.companionAPI?.runtimeCancelDownload();
  }, []);

  const handleSelectModel = useCallback(
    async (modelId: string) => {
      if (!window.companionAPI?.runtimeSelectModel) return;
      setRuntimeBusy(true);
      await window.companionAPI.runtimeSelectModel(modelId);
      setRuntimeBusy(false);
      await loadRuntimeOverview();
      await refreshHealth();
    },
    [loadRuntimeOverview, refreshHealth],
  );

  const handleDeleteModel = useCallback(
    async (modelId: string) => {
      if (!window.companionAPI?.runtimeDeleteModel) return;
      setRuntimeBusy(true);
      await window.companionAPI.runtimeDeleteModel(modelId);
      setRuntimeBusy(false);
      await loadRuntimeOverview();
      await refreshHealth();
    },
    [loadRuntimeOverview, refreshHealth],
  );

  const handleStartEngine = useCallback(async () => {
    if (!window.companionAPI?.runtimeStartEngine) return;
    setRuntimeBusy(true);
    await window.companionAPI.runtimeStartEngine();
    setRuntimeBusy(false);
    await loadRuntimeOverview();
    await refreshHealth();
  }, [loadRuntimeOverview, refreshHealth]);

  const handleStopEngine = useCallback(async () => {
    if (!window.companionAPI?.runtimeStopEngine) return;
    setRuntimeBusy(true);
    await window.companionAPI.runtimeStopEngine();
    setRuntimeBusy(false);
    await loadRuntimeOverview();
    await refreshHealth();
  }, [loadRuntimeOverview, refreshHealth]);

  const handleRestartBackend = useCallback(async () => {
    if (!window.companionAPI?.runtimeRestartBackend) return;
    setRuntimeBusy(true);
    await window.companionAPI.runtimeRestartBackend();
    setRuntimeBusy(false);
    await bootstrap();
  }, [bootstrap]);

  const handleUpdateRuntimeConfig = useCallback(
    async (patch: Partial<RuntimeConfig>) => {
      if (!window.companionAPI?.runtimeUpdateConfig) return;
      await window.companionAPI.runtimeUpdateConfig(patch);
      await loadRuntimeOverview();
    },
    [loadRuntimeOverview],
  );

  const handleRunTestConversation = useCallback(async (): Promise<RuntimeTestResult> => {
    if (!window.companionAPI?.runtimeTestConversation) {
      return { ok: false, error: 'Requires Electron desktop environment.' };
    }
    const res = await window.companionAPI.runtimeTestConversation();
    await loadConversations();
    return res;
  }, [loadConversations]);

  const handleSwitchProvider = useCallback(
    async (provider: ProviderKind, updatedProvider?: ProviderSettings) => {
      if (!window.companionAPI?.aiUpdateSettings) return;
      const nextProvider: ProviderSettings = {
        ...(updatedProvider ?? settings.provider),
        provider,
      };
      const res = await window.companionAPI.aiUpdateSettings({ provider: nextProvider });
      if (res.ok && res.data) {
        setSettings(res.data);
        setSettingsDraft(res.data);
        setChatError(null);
        setChatErrorFallbackLocal(false);
        await refreshHealth();
      }
    },
    [refreshHealth, settings.provider],
  );

  const handleSaveProviderConfig = useCallback(
    async (updatedProvider: ProviderSettings) => {
      if (!window.companionAPI?.aiUpdateSettings) return;
      const res = await window.companionAPI.aiUpdateSettings({ provider: updatedProvider });
      if (res.ok && res.data) {
        setSettings(res.data);
        setSettingsDraft(res.data);
        await refreshHealth();
      }
    },
    [refreshHealth],
  );

  // --- Phase 5: Safe Windows Desktop Automation handlers ---
  const handleUpdateAutomationPermissions = useCallback(
    async (patch: AutomationPermissionsPatch) => {
      if (!window.companionAPI?.automationUpdatePermissions) return;
      await window.companionAPI.automationUpdatePermissions(patch);
      await loadAutomationOverview(false);
    },
    [loadAutomationOverview],
  );

  const handleExecuteAutomationAction = useCallback(
    async (request: AutomationToolRequest): Promise<AutomationExecutionResult | null> => {
      if (!window.companionAPI?.automationExecute) return null;
      const res = await window.companionAPI.automationExecute({ request, source: 'ui' });
      await loadAutomationOverview(false);
      return res;
    },
    [loadAutomationOverview],
  );

  const handleConfirmPendingAction = useCallback(
    async (pendingId: string, targetMsgId?: number | string): Promise<AutomationExecutionResult | null> => {
      if (!window.companionAPI?.automationConfirm) return null;
      const res = await window.companionAPI.automationConfirm(pendingId);
      if (targetMsgId !== undefined) {
        setMessages((prev) =>
          prev.map((m) => (m.id === targetMsgId ? { ...m, actionResult: res } : m)),
        );
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.actionResult?.pendingConfirmation?.id === pendingId
              ? { ...m, actionResult: res }
              : m,
          ),
        );
      }
      await loadAutomationOverview(false);
      return res;
    },
    [loadAutomationOverview],
  );

  const handleCancelPendingAction = useCallback(
    async (pendingId: string, targetMsgId?: number | string) => {
      if (!window.companionAPI?.automationCancel) return;
      await window.companionAPI.automationCancel(pendingId);
      setMessages((prev) =>
        prev.map((m) => {
          const matches =
            (targetMsgId !== undefined && m.id === targetMsgId) ||
            m.actionResult?.pendingConfirmation?.id === pendingId;
          if (!matches || !m.actionResult) return m;
          return {
            ...m,
            actionResult: {
              ...m.actionResult,
              ok: false,
              status: 'cancelled',
              detail: 'Action cancelled by user.',
              pendingConfirmation: undefined,
            },
          };
        }),
      );
      await loadAutomationOverview(false);
    },
    [loadAutomationOverview],
  );

  const handleStopAllAutomation = useCallback(async () => {
    if (!window.companionAPI?.automationStopAll) return;
    await window.companionAPI.automationStopAll();
    setMessages((prev) =>
      prev.map((m) =>
        m.actionResult?.status === 'pending_confirmation'
          ? {
              ...m,
              actionResult: {
                ...m.actionResult,
                ok: false,
                status: 'cancelled',
                detail: 'Cancelled via Emergency Stop.',
                pendingConfirmation: undefined,
              },
            }
          : m,
      ),
    );
    await loadAutomationOverview(false);
  }, [loadAutomationOverview]);

  const handleClearAutomationLog = useCallback(async () => {
    if (!window.companionAPI?.automationClearLog) return;
    await window.companionAPI.automationClearLog();
    await loadAutomationOverview(false);
  }, [loadAutomationOverview]);

  const handlePickCustomApp = useCallback(async () => {
    if (!window.companionAPI?.automationPickCustomApp) return;
    const res = await window.companionAPI.automationPickCustomApp();
    if (!res.canceled && res.overview) {
      setAutomationOverview(res.overview);
    }
  }, []);

  const handleRemoveCustomApp = useCallback(async (appId: string) => {
    if (!window.companionAPI?.automationRemoveCustomApp) return;
    const updated = await window.companionAPI.automationRemoveCustomApp(appId);
    setAutomationOverview(updated);
  }, []);

  const handlePickApprovedDir = useCallback(async () => {
    if (!window.companionAPI?.automationPickApprovedDir) return;
    const res = await window.companionAPI.automationPickApprovedDir();
    if (!res.canceled && res.overview) {
      setAutomationOverview(res.overview);
    }
  }, []);

  const handleRemoveApprovedDir = useCallback(async (dirPath: string) => {
    if (!window.companionAPI?.automationRemoveApprovedDir) return;
    const updated = await window.companionAPI.automationRemoveApprovedDir(dirPath);
    setAutomationOverview(updated);
  }, []);

  const handleSwitchToLocalAndContinue = useCallback(async () => {
    const pendingText = lastFailedMessage;
    await handleSwitchProvider('local_embedded');
    setLocalHandoffNotice(
      'Switched to Local AI (CPU). Your conversation history & memories are preserved—note that smaller local models have lower reasoning depth than cloud models.',
    );
    if (pendingText) {
      // Do not duplicate the user bubble already visible in Chat; SQLite also deduplicates the turn
      sendMessageText(pendingText, false);
    }
  }, [handleSwitchProvider, lastFailedMessage, sendMessageText]);

  const handleConfirmPlanStep = useCallback(
    async (pendingId: string, msgId: number | string) => {
      if (!window.companionAPI?.automationConfirmPlanStep) return;
      const res = await window.companionAPI.automationConfirmPlanStep({
        conversationId: activeConversationId,
        pendingId,
      });
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, planResult: res } : m)),
      );
      await loadAutomationOverview(false);
    },
    [activeConversationId, loadAutomationOverview],
  );

  const handleCancelPlanStep = useCallback(
    async (pendingId: string, msgId: number | string) => {
      if (!window.companionAPI?.automationCancelPlanStep) return;
      const res = await window.companionAPI.automationCancelPlanStep({
        conversationId: activeConversationId,
        pendingId,
      });
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, planResult: res } : m)),
      );
      await loadAutomationOverview(false);
    },
    [activeConversationId, loadAutomationOverview],
  );

  // --- Phase 6: Situational Awareness & Context Settings handlers ---
  const handleUpdateContextSettings = useCallback(
    async (patch: ContextAwarenessSettingsPatch) => {
      if (!window.companionAPI?.contextUpdateSettings) return;
      const updated = await window.companionAPI.contextUpdateSettings(patch);
      setContextOverview(updated);
    },
    [],
  );

  const handleClearContextHistory = useCallback(async () => {
    if (!window.companionAPI?.contextClearHistory) return;
    const updated = await window.companionAPI.contextClearHistory();
    setContextOverview(updated);
  }, []);

  const handlePollContextNow = useCallback(async () => {
    if (!window.companionAPI?.contextPollNow) return;
    const updated = await window.companionAPI.contextPollNow();
    setContextOverview(updated);
  }, []);

  const handleSaveContextPrefToMemory = useCallback(
    async (summaryText: string) => {
      if (!window.companionAPI?.aiAddMemory) return;
      await window.companionAPI.aiAddMemory({
        category: 'preference',
        content: summaryText,
      });
      await loadMemories();
    },
    [loadMemories],
  );

  const handleOpenSearchHit = useCallback(
    async (hit: FileSearchHit, msgId: number | string) => {
      if (!window.companionAPI?.automationExecute) return;
      const req: AutomationToolRequest = hit.isDirectory
        ? { action: 'open_folder', arguments: { folder: hit.path } }
        : { action: 'open_file', arguments: { path: hit.path } };
      const res = await window.companionAPI.automationExecute({ request: req, source: 'chat' });
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, actionResult: res } : m)),
      );
      await loadAutomationOverview(false);
    },
    [loadAutomationOverview],
  );

  const providerDisplayName = (p?: ProviderKind): string => {
    switch (p) {
      case 'local_embedded':
        return 'Local AI';
      case 'openai':
        return 'OpenAI';
      case 'gemini':
        return 'Gemini';
      case 'anthropic':
        return 'Claude';
      case 'openai_compatible':
        return 'Custom AI';
      case 'ollama':
        return 'Ollama';
      default:
        return 'AI';
    }
  };

  const providerOk = Boolean(health?.provider_health.ok);
  const needsFirstRunSetup =
    settings.provider.provider === 'local_embedded' &&
    runtimeOverview !== null &&
    !runtimeOverview.config.activeModelId &&
    !dismissedSetupBanner;

  const isUsingExternalProvider =
    settings.provider.provider !== 'local_embedded' &&
    settings.provider.provider !== 'ollama';

  const statusBadgeText = backendOffline
    ? 'AI Backend Starting / Offline'
    : providerOk
      ? `${providerDisplayName(health?.provider_health.provider)} · ${
          health?.provider_health.provider === 'local_embedded'
            ? runtimeOverview?.status.llamaModelName ?? health.provider_health.model
            : health?.provider_health.model
        }`
      : runtimeOverview?.status.llamaStatus === 'starting' &&
          settings.provider.provider === 'local_embedded'
        ? 'Loading Local Model...'
        : `${providerDisplayName(settings.provider.provider)} Not Ready`;

  return (
    <div className="chat-shell">
      <header className="chat-header">
        <div className="chat-header__brand">
          <span className={`status-dot ${backendOffline ? 'status-dot--err' : providerOk ? 'status-dot--ok' : 'status-dot--warn'}`} />
          <div>
            <h1 className="chat-header__title">{settings.personality.name} · AI Brain</h1>
            <span className="chat-header__status">{statusBadgeText}</span>
          </div>
        </div>

        <div className="chat-header__right">
          {emotion && (
            <span className="mood-badge" title={`Valence ${emotion.mood_valence.toFixed(2)}`}>
              Mood: {emotion.current_emotion}
            </span>
          )}
          <button
            type="button"
            className="chat-btn chat-btn--ghost"
            onClick={() => void bootstrap()}
            title="Refresh backend & provider connection"
          >
            ↻
          </button>
        </div>
      </header>

      <nav className="chat-tabs chat-tabs--7" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'chat'}
          className={`chat-tab ${activeTab === 'chat' ? 'chat-tab--active' : ''}`}
          onClick={() => setActiveTab('chat')}
        >
          Chat
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'actions'}
          className={`chat-tab ${activeTab === 'actions' ? 'chat-tab--active' : ''}`}
          onClick={() => {
            setActiveTab('actions');
            void loadAutomationOverview(false);
          }}
        >
          Actions
          {automationOverview && automationOverview.pendingConfirmations.length > 0
            ? ` (${automationOverview.pendingConfirmations.length})`
            : ''}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'context'}
          className={`chat-tab ${activeTab === 'context' ? 'chat-tab--active' : ''}`}
          onClick={() => {
            setActiveTab('context');
            void loadContextOverview();
          }}
        >
          {contextOverview?.monitoringActive && <span className="tab-live-dot" />}
          Context
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'providers'}
          className={`chat-tab ${activeTab === 'providers' ? 'chat-tab--active' : ''}`}
          onClick={() => {
            setActiveTab('providers');
            void loadCredentialStatus();
            void loadSettings();
            void loadRuntimeOverview();
          }}
        >
          Providers
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'models'}
          className={`chat-tab ${activeTab === 'models' ? 'chat-tab--active' : ''}`}
          onClick={() => {
            setActiveTab('models');
            void loadRuntimeOverview();
          }}
        >
          Local AI
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'memory'}
          className={`chat-tab ${activeTab === 'memory' ? 'chat-tab--active' : ''}`}
          onClick={() => {
            setActiveTab('memory');
            void loadMemories();
          }}
        >
          Memory ({memories.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'settings'}
          className={`chat-tab ${activeTab === 'settings' ? 'chat-tab--active' : ''}`}
          onClick={() => {
            setActiveTab('settings');
            void loadSettings();
            void refreshHealth();
          }}
        >
          Persona
        </button>
      </nav>

      {/* First-Run In-App AI Setup Banner (No external tools required) */}
      {needsFirstRunSetup && activeTab === 'chat' && (
        <div className="chat-banner chat-banner--setup">
          <div>
            <strong>Choose Aira&apos;s Brain:</strong> Download a free offline Apache-2.0 local
            model or connect your own OpenAI / Gemini / Claude API key in Providers.
          </div>
          <div className="inline-actions" style={{ marginTop: 6 }}>
            <button
              type="button"
              className="chat-btn chat-btn--primary"
              onClick={() => setActiveTab('models')}
            >
              Set Up Free Local AI
            </button>
            <button
              type="button"
              className="chat-btn"
              onClick={() => setActiveTab('providers')}
            >
              Open Provider Hub
            </button>
            <button
              type="button"
              className="chat-btn"
              onClick={() => setDismissedSetupBanner(true)}
            >
              Skip
            </button>
          </div>
        </div>
      )}

      {/* Offline / Provider Banner */}
      {!needsFirstRunSetup && (backendOffline || (health && !health.provider_health.ok)) && (
        <div className={`chat-banner ${backendOffline ? 'chat-banner--error' : 'chat-banner--warn'}`}>
          <strong>{backendOffline ? 'Local AI Backend Offline:' : 'Provider Not Ready:'}</strong>{' '}
          {backendOffline ? statusError : health?.provider_health.detail}
          {!backendOffline && isUsingExternalProvider && (
            <div className="inline-actions" style={{ marginTop: 6 }}>
              <button
                type="button"
                className="chat-btn chat-btn--primary"
                onClick={() => void handleSwitchProvider('local_embedded')}
              >
                Switch Back to Free Local AI
              </button>
              <button
                type="button"
                className="chat-btn"
                onClick={() => setActiveTab('providers')}
              >
                Open Provider Hub
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 1: CHAT */}
      {activeTab === 'chat' && (
        <section className="chat-pane">
          <div className="conv-toolbar">
            <select
              className="chat-select"
              value={activeConversationId ?? ''}
              onChange={(e) => {
                if (e.target.value) void openConversation(e.target.value);
              }}
              aria-label="Conversation history"
            >
              {conversations.length === 0 && <option value="">No saved conversations</option>}
              {conversations.map((conv) => (
                <option key={conv.id} value={conv.id}>
                  {conv.title} ({conv.message_count})
                </option>
              ))}
            </select>

            <button
              type="button"
              className="chat-btn chat-btn--primary"
              onClick={() => void handleNewConversation()}
              disabled={backendOffline || isStreaming}
              title="Start a new conversation"
            >
              + New
            </button>

            <button
              type="button"
              className="chat-btn"
              onClick={() => void handleClearConversation()}
              disabled={!activeConversationId || isStreaming}
              title="Clear messages in this conversation"
            >
              Clear
            </button>

            <button
              type="button"
              className="chat-btn chat-btn--danger"
              onClick={() => void handleDeleteConversation()}
              disabled={!activeConversationId || isStreaming}
              title="Delete this conversation"
            >
              🗑
            </button>
          </div>

          <div className="message-list">
            {messages.length === 0 && (
              <div className="empty-state">
                <p className="empty-state__lead">
                  Say hi to {settings.personality.name}!
                </p>
                <p className="empty-state__sub">
                  Ask coding questions, brainstorm ideas, or just chat—her expressions and desktop
                  speech bubbles react live while she responds.
                </p>
              </div>
            )}

            {messages.map((msg) => (
              <article
                key={msg.id}
                className={`msg-row ${msg.role === 'user' ? 'msg-row--user' : 'msg-row--assistant'}`}
              >
                <div className={`msg-bubble ${msg.role === 'user' ? 'msg-bubble--user' : 'msg-bubble--assistant'}`}>
                  <div className="msg-meta">
                    <span className="msg-author">
                      {msg.role === 'user' ? 'You' : settings.personality.name}
                    </span>
                    {msg.emotion && msg.role === 'assistant' && (
                      <span className="msg-emotion">{msg.emotion}</span>
                    )}
                    {msg.role === 'assistant' && msg.provider && (
                      <span
                        className="msg-diag"
                        title={
                          msg.diagnostics
                            ? `Provider: ${providerDisplayName(msg.provider)} (${msg.model ?? ''}) · Intent: ${msg.diagnostics.intent} · Context: ${msg.diagnostics.context_messages_used} msgs · ${msg.diagnostics.latency_ms}ms`
                            : `Provider: ${providerDisplayName(msg.provider)}${msg.model ? ` · ${msg.model}` : ''}`
                        }
                      >
                        {providerDisplayName(msg.provider)}
                        {msg.model ? ` · ${msg.model}` : ''}
                      </span>
                    )}
                  </div>
                  <div className="msg-content">
                    {msg.content || (msg.streaming ? 'Thinking...' : '')}
                    {msg.streaming && <span className="stream-cursor" aria-hidden="true" />}
                  </div>

                  {msg.planResult && (
                    <div
                      className={`action-card action-card--${
                        msg.planResult.status === 'completed'
                          ? 'executed'
                          : msg.planResult.status === 'awaiting_confirmation'
                            ? 'pending_confirmation'
                            : msg.planResult.status === 'denied'
                              ? 'denied'
                              : msg.planResult.status === 'cancelled'
                                ? 'cancelled'
                                : 'failed'
                      }`}
                    >
                      <div className="action-card__header">
                        <span
                          className={`action-status action-status--${
                            msg.planResult.status === 'completed'
                              ? 'executed'
                              : msg.planResult.status === 'awaiting_confirmation'
                                ? 'pending_confirmation'
                                : msg.planResult.status === 'denied'
                                  ? 'denied'
                                  : msg.planResult.status === 'cancelled'
                                    ? 'cancelled'
                                    : 'failed'
                          }`}
                        >
                          {msg.planResult.status === 'awaiting_confirmation'
                            ? 'Confirm Step'
                            : msg.planResult.status.replace(/_/g, ' ')}
                        </span>
                        <strong>
                          {msg.planResult.steps.length > 1
                            ? `Multi-Step Plan (${msg.planResult.steps.length} step${msg.planResult.steps.length === 1 ? '' : 's'})`
                            : msg.planResult.steps[0]?.result.summary ?? 'Desktop Action'}
                        </strong>
                      </div>

                      <div className="plan-steps-list">
                        {msg.planResult.steps.map((stepRec) => (
                          <div key={stepRec.index} className="plan-step-row">
                            <div className="plan-step-row__top">
                              <span className="plan-step-num">#{stepRec.index + 1}</span>
                              <span className={`action-status action-status--${stepRec.result.status}`}>
                                {stepRec.result.status === 'pending_confirmation'
                                  ? 'pending'
                                  : stepRec.result.status}
                              </span>
                              <strong>{stepRec.result.summary}</strong>
                            </div>
                            <div className="action-card__detail">{stepRec.result.detail}</div>

                            {stepRec.result.searchResults &&
                              stepRec.result.searchResults.length > 0 && (
                                <div className="search-hit-list">
                                  {stepRec.result.searchResults.slice(0, 10).map((hit) => (
                                    <button
                                      key={hit.path}
                                      type="button"
                                      className="search-hit-btn"
                                      onClick={() => void handleOpenSearchHit(hit, msg.id)}
                                      title={`Open ${hit.path}`}
                                    >
                                      <span>
                                        {hit.isDirectory ? '📁' : '📄'} {hit.name}
                                      </span>
                                      <span className="search-hit-btn__path">{hit.path}</span>
                                    </button>
                                  ))}
                                </div>
                              )}
                          </div>
                        ))}
                      </div>

                      {msg.planResult.status === 'awaiting_confirmation' &&
                        msg.planResult.pendingConfirmation && (
                          <div className="inline-actions">
                            <button
                              type="button"
                              className="chat-btn chat-btn--primary"
                              onClick={() =>
                                void handleConfirmPlanStep(
                                  msg.planResult!.pendingConfirmation!.id,
                                  msg.id,
                                )
                              }
                            >
                              Approve &amp; Continue
                            </button>
                            <button
                              type="button"
                              className="chat-btn chat-btn--danger"
                              onClick={() =>
                                void handleCancelPlanStep(
                                  msg.planResult!.pendingConfirmation!.id,
                                  msg.id,
                                )
                              }
                            >
                              Cancel Plan
                            </button>
                          </div>
                        )}

                      {msg.planResult.status === 'denied' && (
                        <div className="inline-actions">
                          <button
                            type="button"
                            className="chat-btn"
                            onClick={() => {
                              setActiveTab('actions');
                              void loadAutomationOverview(false);
                            }}
                          >
                            Open Automation Permissions
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {msg.actionResult && (
                    <div className={`action-card action-card--${msg.actionResult.status}`}>
                      <div className="action-card__header">
                        <span className={`action-status action-status--${msg.actionResult.status}`}>
                          {msg.actionResult.status === 'pending_confirmation'
                            ? 'Confirm Action'
                            : msg.actionResult.status}
                        </span>
                        <strong>{msg.actionResult.summary}</strong>
                      </div>
                      <div className="action-card__detail">{msg.actionResult.detail}</div>

                      {msg.actionResult.status === 'pending_confirmation' &&
                        msg.actionResult.pendingConfirmation && (
                          <div className="inline-actions">
                            <button
                              type="button"
                              className="chat-btn chat-btn--primary"
                              onClick={() =>
                                void handleConfirmPendingAction(
                                  msg.actionResult!.pendingConfirmation!.id,
                                  msg.id,
                                )
                              }
                            >
                              Approve &amp; Run
                            </button>
                            <button
                              type="button"
                              className="chat-btn chat-btn--danger"
                              onClick={() =>
                                void handleCancelPendingAction(
                                  msg.actionResult!.pendingConfirmation!.id,
                                  msg.id,
                                )
                              }
                            >
                              Cancel
                            </button>
                          </div>
                        )}

                      {msg.actionResult.status === 'denied' && (
                        <div className="inline-actions">
                          <button
                            type="button"
                            className="chat-btn"
                            onClick={() => {
                              setActiveTab('actions');
                              void loadAutomationOverview(false);
                            }}
                          >
                            Open Automation Permissions
                          </button>
                        </div>
                      )}

                      {msg.actionResult.searchResults &&
                        msg.actionResult.searchResults.length > 0 && (
                          <div className="search-hit-list">
                            {msg.actionResult.searchResults.slice(0, 10).map((hit) => (
                              <button
                                key={hit.path}
                                type="button"
                                className="search-hit-btn"
                                onClick={() => void handleOpenSearchHit(hit, msg.id)}
                                title={`Open ${hit.path}`}
                              >
                                <span>
                                  {hit.isDirectory ? '📁' : '📄'} {hit.name}
                                </span>
                                <span className="search-hit-btn__path">{hit.path}</span>
                              </button>
                            ))}
                          </div>
                        )}
                    </div>
                  )}
                </div>
              </article>
            ))}
            <div ref={messagesEndRef} />
          </div>

          {memorySuggestion && settings.memory_enabled && (
            <div className="memory-prompt">
              <div className="memory-prompt__text">
                <span className="memory-tag">{memorySuggestion.category}</span>
                <span>Save to memory? &ldquo;{memorySuggestion.content}&rdquo;</span>
              </div>
              <div className="memory-prompt__actions">
                <button
                  type="button"
                  className="chat-btn chat-btn--primary"
                  onClick={() => void handleApproveMemorySuggestion()}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="chat-btn"
                  onClick={() => setMemorySuggestion(null)}
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {localHandoffNotice && (
            <div className="chat-banner chat-banner--warn">
              {localHandoffNotice}
            </div>
          )}

          {chatError && (
            <div className="chat-inline-error">
              <div>{chatError}</div>
              {chatErrorFallbackLocal && (
                <>
                  <div className="handoff-note">
                    Your conversation history and memories are preserved. You can continue offline
                    with Aira&apos;s local CPU model (note: smaller local models have lower reasoning
                    depth than cloud models).
                  </div>
                  <div className="inline-actions" style={{ marginTop: 6 }}>
                    <button
                      type="button"
                      className="chat-btn chat-btn--primary"
                      onClick={() => void handleSwitchToLocalAndContinue()}
                    >
                      {lastFailedMessage
                        ? 'Switch to Local AI & Continue'
                        : 'Switch Back to Free Local AI'}
                    </button>
                    <button
                      type="button"
                      className="chat-btn"
                      onClick={() => setActiveTab('providers')}
                    >
                      Configure Providers
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <div className="composer">
            <textarea
              className="composer__input"
              rows={2}
              placeholder={
                backendOffline
                  ? 'Start local backend (`npm run backend`) to chat...'
                  : `Message ${settings.personality.name}... (Enter to send)`
              }
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              disabled={backendOffline}
            />
            {isStreaming ? (
              <button
                type="button"
                className="chat-btn chat-btn--danger composer__send"
                onClick={handleCancelStream}
              >
                Stop
              </button>
            ) : (
              <button
                type="button"
                className="chat-btn chat-btn--primary composer__send"
                onClick={handleSendMessage}
                disabled={backendOffline || !inputText.trim()}
              >
                Send
              </button>
            )}
          </div>
        </section>
      )}

      {/* TAB 2: SAFE WINDOWS DESKTOP AUTOMATION PERMISSIONS */}
      {activeTab === 'actions' && (
        <AutomationTab
          overview={automationOverview}
          onRefresh={loadAutomationOverview}
          onUpdatePermissions={handleUpdateAutomationPermissions}
          onExecuteAction={handleExecuteAutomationAction}
          onConfirmPending={(id) => handleConfirmPendingAction(id)}
          onCancelPending={(id) => handleCancelPendingAction(id)}
          onStopAll={handleStopAllAutomation}
          onClearLog={handleClearAutomationLog}
          onPickCustomApp={handlePickCustomApp}
          onRemoveCustomApp={handleRemoveCustomApp}
          onPickApprovedDir={handlePickApprovedDir}
          onRemoveApprovedDir={handleRemoveApprovedDir}
        />
      )}

      {/* TAB 3: PHASE 6 SITUATIONAL AWARENESS & CONTEXT SETTINGS */}
      {activeTab === 'context' && (
        <ContextTab
          overview={contextOverview}
          onUpdateSettings={handleUpdateContextSettings}
          onClearHistory={handleClearContextHistory}
          onPollNow={handlePollContextNow}
          onSavePreferenceToMemory={handleSaveContextPrefToMemory}
        />
      )}

      {/* TAB 3: MULTI-PROVIDER AI HUB (BYOK) */}
      {activeTab === 'providers' && (
        <ProviderHubTab
          settings={settings}
          credentialStatus={credentialStatus}
          runtimeOverview={runtimeOverview}
          backendOffline={backendOffline}
          onSwitchProvider={handleSwitchProvider}
          onSaveProviderConfig={handleSaveProviderConfig}
          onOpenLocalModels={() => setActiveTab('models')}
          onCredentialsChanged={setCredentialStatus}
        />
      )}

      {/* TAB 3: BUILT-IN AI MODELS & SETUP */}
      {activeTab === 'models' && (
        <ModelsSetupTab
          overview={runtimeOverview}
          downloadProgress={downloadProgress}
          isBusy={runtimeBusy}
          onDownloadModel={(id) => void handleDownloadModel(id)}
          onCancelDownload={handleCancelDownload}
          onSelectModel={(id) => void handleSelectModel(id)}
          onDeleteModel={(id) => void handleDeleteModel(id)}
          onStartEngine={() => void handleStartEngine()}
          onStopEngine={() => void handleStopEngine()}
          onRestartBackend={() => void handleRestartBackend()}
          onUpdateConfig={(patch) => void handleUpdateRuntimeConfig(patch)}
          onRunTestConversation={handleRunTestConversation}
          onRefresh={() => {
            void loadRuntimeOverview();
            void refreshHealth();
          }}
        />
      )}

      {/* TAB 3: LONG-TERM MEMORY */}
      {activeTab === 'memory' && (
        <section className="panel-scroll">
          <div className="card">
            <div className="card__row">
              <div>
                <h2 className="card__title">Long-Term Memory (SQLite)</h2>
                <p className="card__desc">
                  Only user-approved preferences, facts, and project notes are stored. Passwords,
                  API keys, and tokens are blocked automatically.
                </p>
              </div>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={settings.memory_enabled}
                  onChange={(e) => void handleToggleMemoryEnabled(e.target.checked)}
                  disabled={backendOffline}
                />
                <span>{settings.memory_enabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>
          </div>

          <div className="card">
            <h3 className="card__subtitle">Add Approved Memory</h3>
            <div className="memory-form">
              <select
                className="chat-select"
                value={newMemoryCategory}
                onChange={(e) => setNewMemoryCategory(e.target.value as MemoryCategory)}
              >
                <option value="preference">Preference</option>
                <option value="project">Project</option>
                <option value="fact">Fact</option>
              </select>
              <input
                type="text"
                className="chat-input"
                placeholder="e.g., I'm a software engineering student using React and Python"
                value={newMemoryText}
                onChange={(e) => setNewMemoryText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleAddManualMemory();
                }}
                disabled={backendOffline}
              />
              <button
                type="button"
                className="chat-btn chat-btn--primary"
                onClick={() => void handleAddManualMemory()}
                disabled={backendOffline || !newMemoryText.trim()}
              >
                Save
              </button>
            </div>
            {memoryError && <div className="chat-inline-error">{memoryError}</div>}
            {memoryNotice && <div className="chat-inline-ok">{memoryNotice}</div>}
          </div>

          <div className="card">
            <div className="card__row">
              <h3 className="card__subtitle">Saved Memories ({memories.length})</h3>
              {memories.length > 0 && !confirmClearAll && (
                <button
                  type="button"
                  className="chat-btn chat-btn--danger"
                  onClick={() => setConfirmClearAll(true)}
                >
                  Clear All
                </button>
              )}
              {confirmClearAll && (
                <div className="inline-actions">
                  <button
                    type="button"
                    className="chat-btn chat-btn--danger"
                    onClick={() => void handleClearAllMemories()}
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    className="chat-btn"
                    onClick={() => setConfirmClearAll(false)}
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            {memories.length === 0 ? (
              <p className="card__desc">No saved memories yet.</p>
            ) : (
              <ul className="memory-list">
                {memories.map((mem) => (
                  <li key={mem.id} className="memory-item">
                    <div className="memory-item__body">
                      <span className="memory-tag">{mem.category}</span>
                      <span>{mem.content}</span>
                    </div>
                    <button
                      type="button"
                      className="chat-btn chat-btn--danger"
                      onClick={() => void handleDeleteMemory(mem.id)}
                      title="Delete memory"
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* TAB 3: AI PROVIDER & PERSONALITY */}
      {activeTab === 'settings' && (
        <section className="panel-scroll">
          <div className="card">
            <h2 className="card__title">LLM Provider (Zero-Budget Local Default)</h2>

            <div className="field-group">
              <label className="field-label" htmlFor="provider-select">
                Active Provider
              </label>
              <select
                id="provider-select"
                className="chat-select"
                value={settingsDraft.provider.provider}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({
                    ...prev,
                    provider: { ...prev.provider, provider: e.target.value as ProviderKind },
                  }))
                }
              >
                <option value="local_embedded">Built-in Local AI Engine (Recommended, Self-Contained)</option>
                <option value="ollama">Ollama (Optional External Local Engine)</option>
                <option value="openai_compatible">OpenAI-Compatible Endpoint (Optional)</option>
              </select>
            </div>

            {settingsDraft.provider.provider === 'local_embedded' ? (
              <p className="card__desc">
                Uses Aira&apos;s bundled <strong>llama.cpp</strong> inference engine automatically.
                Manage or download Apache-2.0 GGUF models in the <strong>Models &amp; Setup</strong> tab.
              </p>
            ) : settingsDraft.provider.provider === 'ollama' ? (
              <>
                <div className="field-group">
                  <label className="field-label" htmlFor="ollama-url">
                    Ollama Local URL
                  </label>
                  <input
                    id="ollama-url"
                    type="text"
                    className="chat-input"
                    value={settingsDraft.provider.ollama_base_url}
                    onChange={(e) =>
                      setSettingsDraft((prev) => ({
                        ...prev,
                        provider: { ...prev.provider, ollama_base_url: e.target.value },
                      }))
                    }
                  />
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="ollama-model">
                    Model Name
                  </label>
                  <input
                    id="ollama-model"
                    type="text"
                    className="chat-input"
                    value={settingsDraft.provider.ollama_model}
                    onChange={(e) =>
                      setSettingsDraft((prev) => ({
                        ...prev,
                        provider: { ...prev.provider, ollama_model: e.target.value },
                      }))
                    }
                  />
                  {health && health.provider_health.available_models.length > 0 && (
                    <div className="chip-row">
                      {health.provider_health.available_models.map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`mini-chip ${settingsDraft.provider.ollama_model === m ? 'mini-chip--active' : ''}`}
                          onClick={() =>
                            setSettingsDraft((prev) => ({
                              ...prev,
                              provider: { ...prev.provider, ollama_model: m },
                            }))
                          }
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="model-tips">
                    Recommended for Intel i5-8265U / 12 GB RAM:
                    {RECOMMENDED_MODELS.map((rec) => (
                      <div key={rec.name}>
                        <code>ollama pull {rec.name}</code> — {rec.note}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="field-group">
                  <label className="field-label" htmlFor="ext-url">
                    OpenAI-Compatible Base URL
                  </label>
                  <input
                    id="ext-url"
                    type="text"
                    className="chat-input"
                    value={settingsDraft.provider.external_base_url}
                    onChange={(e) =>
                      setSettingsDraft((prev) => ({
                        ...prev,
                        provider: { ...prev.provider, external_base_url: e.target.value },
                      }))
                    }
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="ext-model">
                    Model ID
                  </label>
                  <input
                    id="ext-model"
                    type="text"
                    className="chat-input"
                    value={settingsDraft.provider.external_model}
                    onChange={(e) =>
                      setSettingsDraft((prev) => ({
                        ...prev,
                        provider: { ...prev.provider, external_model: e.target.value },
                      }))
                    }
                  />
                  <p className="card__desc">
                    API keys are never stored in UI or SQLite. Set environment variable{' '}
                    <code>AIRA_EXTERNAL_API_KEY</code> before launching the backend if required.
                    Status:{' '}
                    <strong>
                      {settings.external_api_key_configured ? 'Key detected in env' : 'Not set'}
                    </strong>
                  </p>
                </div>
              </>
            )}
          </div>

          <div className="card">
            <h2 className="card__title">Personality Configuration</h2>
            <p className="card__desc">
              Independent of your LLM provider. Adjusts Aira&apos;s tone, humour, and assertiveness.
            </p>

            <div className="field-group">
              <label className="field-label" htmlFor="persona-name">
                Companion Name
              </label>
              <input
                id="persona-name"
                type="text"
                className="chat-input"
                value={settingsDraft.personality.name}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({
                    ...prev,
                    personality: { ...prev.personality, name: e.target.value },
                  }))
                }
              />
            </div>

            {(
              [
                ['playfulness', 'Playfulness'],
                ['sarcasm', 'Sarcasm & Teasing'],
                ['warmth', 'Warmth'],
                ['curiosity', 'Curiosity'],
                ['assertiveness', 'Independence / Pushback'],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="slider-field">
                <div className="slider-field__top">
                  <span className="field-label">{label}</span>
                  <span className="slider-field__val">{settingsDraft.personality[key]}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={settingsDraft.personality[key]}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({
                      ...prev,
                      personality: {
                        ...prev.personality,
                        [key]: Number(e.target.value),
                      },
                    }))
                  }
                />
              </div>
            ))}

            <div className="field-group">
              <label className="field-label" htmlFor="persona-notes">
                Custom Personality Notes (Optional)
              </label>
              <textarea
                id="persona-notes"
                rows={2}
                className="composer__input"
                placeholder="e.g., Enjoys debating JavaScript vs Python and reminding me to take study breaks."
                value={settingsDraft.personality.custom_notes}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({
                    ...prev,
                    personality: { ...prev.personality, custom_notes: e.target.value },
                  }))
                }
              />
            </div>

            <div className="inline-actions">
              <button
                type="button"
                className="chat-btn chat-btn--primary"
                onClick={() => void handleSaveSettings()}
                disabled={backendOffline || savingSettings}
              >
                {savingSettings ? 'Saving...' : 'Save Settings'}
              </button>
              <button
                type="button"
                className="chat-btn"
                onClick={() => void refreshHealth()}
              >
                Test Connection
              </button>
            </div>
            {settingsNotice && <div className="chat-inline-ok">{settingsNotice}</div>}
          </div>
        </section>
      )}
    </div>
  );
};

export default ChatApp;
