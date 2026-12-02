import { contextBridge, ipcRenderer } from 'electron';
import type { BackendApiResult } from './aiClient';
import type {
  CharacterSettings,
  CharacterSettingsPatch,
  ImportedCharacter,
} from './characterStore';

import type {
  CredentialProviderId,
  CredentialStatusMap,
} from './credentialStore';
import type {
  ActionPlanExecutionResult,
  AutomationExecutionResult,
  AutomationOverview,
  AutomationPermissions,
  AutomationPermissionsPatch,
  AutomationToolRequest,
} from './automation/types';
import type {
  ContextAwarenessSettingsPatch,
  ContextOverview,
} from './context/types';
import type { HardwareProfile, ModelRecommendation } from './hardware';
import type {
  ManagedModelInfo,
  ModelDownloadProgress,
  RuntimeConfig,
  RuntimeConfigPatch,
} from './modelManager';
import type { RuntimeStatusSnapshot } from './runtimeManager';

export interface RuntimeOverview {
  hardware: HardwareProfile;
  recommendation: ModelRecommendation;
  config: RuntimeConfig;
  status: RuntimeStatusSnapshot;
  models: ManagedModelInfo[];
}

export interface RuntimeTestResult {
  ok: boolean;
  reply?: string;
  latencyMs?: number;
  estimatedTokensPerSec?: number;
  error?: string;
}

export type TrayAction =
  | 'toggle-walk'
  | 'toggle-always-on-top'
  | 'reset-position'
  | 'open-character-settings'
  | 'open-chat'
  | 'shown';

export interface ImportVrmResult {
  canceled: boolean;
  settings?: CharacterSettings;
  imported?: ImportedCharacter;
  error?: string;
}

export interface CompanionAiEvent {
  type: 'thinking' | 'talking' | 'reply' | 'idle' | 'presence' | 'proactive';
  bubbleText?: string;
  emotion?: string;
  companionState?: string;
  companionExpression?: string;
}

export interface ChatStreamEvent {
  streamId: string;
  type: 'meta' | 'token' | 'done' | 'error';
  payload: Record<string, unknown>;
}

export interface CompanionBridge {
  getConfig: () => Promise<import('./config').AppConfig>;
  setIgnoreMouseEvents: (ignore: boolean) => void;
  moveWindowBy: (dx: number, dy: number) => Promise<{ x: number; y: number; hitEdge: 'left' | 'right' | null }>;
  stepHorizontalWalk: (deltaX: number) => Promise<{ x: number; y: number; hitEdge: 'left' | 'right' | null }>;
  setAlwaysOnTop: (enabled: boolean) => Promise<boolean>;
  hideWindow: () => void;
  resetPosition: () => Promise<{ x: number; y: number }>;
  quitApp: () => void;
  syncState: (state: { isWalking: boolean; alwaysOnTop: boolean }) => void;
  onTrayAction: (callback: (action: TrayAction) => void) => () => void;

  // Phase 2: VRM character & settings API
  setSettingsPanelOpen: (open: boolean) => Promise<{ open: boolean; side: 'left' | 'right' }>;
  getCharacterSettings: () => Promise<CharacterSettings>;
  updateCharacterSettings: (patch: CharacterSettingsPatch) => Promise<CharacterSettings>;
  importVrmModel: () => Promise<ImportVrmResult>;
  readVrmModelBytes: (characterId: string) => Promise<Uint8Array>;
  removeImportedCharacter: (characterId: string) => Promise<CharacterSettings>;
  reportSmokeTestStatus: (result: { ok: boolean; detail: string }) => void;

  // Phase 3: Local AI Brain, Personality, Conversation & Memory API
  openChatWindow: () => void;
  onCompanionAiEvent: (callback: (event: CompanionAiEvent) => void) => () => void;
  aiHealth: () => Promise<BackendApiResult<unknown>>;
  aiGetSettings: () => Promise<BackendApiResult<unknown>>;
  aiUpdateSettings: (patch: unknown) => Promise<BackendApiResult<unknown>>;
  aiGetEmotion: () => Promise<BackendApiResult<unknown>>;
  aiListConversations: () => Promise<BackendApiResult<unknown>>;
  aiCreateConversation: (title?: string) => Promise<BackendApiResult<unknown>>;
  aiGetConversation: (conversationId: string) => Promise<BackendApiResult<unknown>>;
  aiClearConversation: (conversationId: string) => Promise<BackendApiResult<unknown>>;
  aiDeleteConversation: (conversationId: string) => Promise<BackendApiResult<unknown>>;
  aiListMemories: () => Promise<BackendApiResult<unknown>>;
  aiAddMemory: (payload: {
    category: string;
    content: string;
    source_conversation_id?: string | null;
  }) => Promise<BackendApiResult<unknown>>;
  aiDeleteMemory: (memoryId: number) => Promise<BackendApiResult<unknown>>;
  aiClearMemories: () => Promise<BackendApiResult<unknown>>;
  aiSetMemoryEnabled: (enabled: boolean) => Promise<BackendApiResult<unknown>>;
  aiStartChatStream: (payload: {
    streamId: string;
    conversation_id?: string | null;
    message: string;
  }) => void;
  aiCancelChatStream: () => void;
  onAiStreamEvent: (callback: (event: ChatStreamEvent) => void) => () => void;
  aiDesktopReact: (payload: {
    trigger: 'click' | 'rapid_poke' | 'greeting' | 'return_from_hide';
    click_count?: number;
  }) => Promise<BackendApiResult<unknown>>;

  // Self-contained AI Runtime & Model Manager API
  runtimeGetOverview: () => Promise<RuntimeOverview>;
  runtimeStartEngine: () => Promise<{ ok: boolean; status: RuntimeStatusSnapshot }>;
  runtimeStopEngine: () => Promise<{ ok: boolean; status: RuntimeStatusSnapshot }>;
  runtimeRestartBackend: () => Promise<{ ok: boolean; status: RuntimeStatusSnapshot }>;
  runtimeSelectModel: (modelId: string) => Promise<{ ok: boolean; status: RuntimeStatusSnapshot; error?: string }>;
  runtimeDownloadModel: (modelId: string) => Promise<{ ok: boolean; error?: string }>;
  runtimeCancelDownload: () => void;
  runtimeDeleteModel: (modelId: string) => Promise<{ deleted: boolean; status: RuntimeStatusSnapshot }>;
  runtimeUpdateConfig: (patch: RuntimeConfigPatch) => Promise<RuntimeConfig>;
  runtimeTestConversation: () => Promise<RuntimeTestResult>;
  onRuntimeStatus: (callback: (status: RuntimeStatusSnapshot) => void) => () => void;
  onModelDownloadProgress: (callback: (progress: ModelDownloadProgress) => void) => () => void;

  // Phase 3.6: Multi-Provider AI Hub & Secure BYOK Credentials API (keys never returned to renderer)
  credentialsGetStatus: () => Promise<CredentialStatusMap>;
  credentialsSetKey: (payload: {
    provider: CredentialProviderId;
    apiKey: string;
  }) => Promise<{ ok: boolean; status?: CredentialStatusMap; error?: string }>;
  credentialsDeleteKey: (
    provider: CredentialProviderId,
  ) => Promise<{ ok: boolean; status?: CredentialStatusMap; error?: string }>;
  aiTestProvider: (payload: {
    provider: string;
    model?: string;
    base_url?: string;
    apiKeyOverride?: string;
  }) => Promise<BackendApiResult<unknown>>;
  aiFetchProviderModels: (payload: {
    provider: string;
    model?: string;
    base_url?: string;
  }) => Promise<BackendApiResult<unknown>>;

  // Phase 5: Safe Windows Desktop Automation API
  automationGetOverview: (refreshApps?: boolean) => Promise<AutomationOverview>;
  automationUpdatePermissions: (patch: AutomationPermissionsPatch) => Promise<AutomationPermissions>;
  automationExecute: (payload: {
    request: AutomationToolRequest;
    source?: 'chat' | 'ui';
  }) => Promise<AutomationExecutionResult>;
  automationExecutePlan: (payload: {
    conversationId?: string | null;
    intent: string;
    steps: AutomationToolRequest[];
  }) => Promise<ActionPlanExecutionResult>;
  automationConfirmPlanStep: (payload: {
    conversationId?: string | null;
    pendingId: string;
  }) => Promise<ActionPlanExecutionResult>;
  automationCancelPlanStep: (payload: {
    conversationId?: string | null;
    pendingId: string;
  }) => Promise<ActionPlanExecutionResult>;
  automationConfirm: (pendingId: string) => Promise<AutomationExecutionResult>;
  automationCancel: (pendingId: string) => Promise<{ cancelled: boolean }>;
  automationStopAll: () => Promise<{ cancelledCount: number }>;
  automationClearLog: () => Promise<{ cleared: boolean }>;
  automationPickCustomApp: () => Promise<{
    canceled: boolean;
    overview?: AutomationOverview;
    error?: string;
  }>;
  automationRemoveCustomApp: (appId: string) => Promise<AutomationOverview>;
  automationPickApprovedDir: () => Promise<{
    canceled: boolean;
    overview?: AutomationOverview;
    error?: string;
  }>;
  automationRemoveApprovedDir: (dirPath: string) => Promise<AutomationOverview>;

  // Phase 6: Situational Awareness & Proactive Companion API
  contextGetOverview: () => Promise<ContextOverview>;
  contextUpdateSettings: (patch: ContextAwarenessSettingsPatch) => Promise<ContextOverview>;
  contextClearHistory: () => Promise<ContextOverview>;
  contextDismissProactive: () => Promise<ContextOverview>;
  contextPollNow: () => Promise<ContextOverview>;
  onContextOverview: (callback: (overview: ContextOverview) => void) => () => void;
}

const companionAPI: CompanionBridge = {
  getConfig: () => ipcRenderer.invoke('companion:get-config'),
  setIgnoreMouseEvents: (ignore: boolean) => {
    ipcRenderer.send('companion:set-ignore-mouse', Boolean(ignore));
  },
  moveWindowBy: (dx: number, dy: number) =>
    ipcRenderer.invoke('companion:move-by', { dx: Number(dx) || 0, dy: Number(dy) || 0 }),
  stepHorizontalWalk: (deltaX: number) =>
    ipcRenderer.invoke('companion:step-walk', { deltaX: Number(deltaX) || 0 }),
  setAlwaysOnTop: (enabled: boolean) =>
    ipcRenderer.invoke('companion:set-always-on-top', Boolean(enabled)),
  hideWindow: () => {
    ipcRenderer.send('companion:hide');
  },
  resetPosition: () => ipcRenderer.invoke('companion:reset-position'),
  quitApp: () => {
    ipcRenderer.send('companion:quit');
  },
  syncState: (state: { isWalking: boolean; alwaysOnTop: boolean }) => {
    ipcRenderer.send('companion:sync-state', {
      isWalking: Boolean(state.isWalking),
      alwaysOnTop: Boolean(state.alwaysOnTop),
    });
  },
  onTrayAction: (callback: (action: TrayAction) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, action: TrayAction) => {
      callback(action);
    };
    ipcRenderer.on('companion:tray-action', listener);
    return () => {
      ipcRenderer.removeListener('companion:tray-action', listener);
    };
  },

  setSettingsPanelOpen: (open: boolean) =>
    ipcRenderer.invoke('companion:set-settings-open', Boolean(open)),
  getCharacterSettings: () => ipcRenderer.invoke('character:get-settings'),
  updateCharacterSettings: (patch: CharacterSettingsPatch) =>
    ipcRenderer.invoke('character:update-settings', patch),
  importVrmModel: () => ipcRenderer.invoke('character:import-vrm'),
  readVrmModelBytes: (characterId: string) =>
    ipcRenderer.invoke('character:read-model', String(characterId)),
  removeImportedCharacter: (characterId: string) =>
    ipcRenderer.invoke('character:remove-model', String(characterId)),
  reportSmokeTestStatus: (result: { ok: boolean; detail: string }) => {
    ipcRenderer.send('companion:smoke-test-status', result);
  },

  // Phase 3 AI Brain IPC
  openChatWindow: () => {
    ipcRenderer.send('companion:open-chat');
  },
  onCompanionAiEvent: (callback: (event: CompanionAiEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: CompanionAiEvent) => {
      callback(payload);
    };
    ipcRenderer.on('companion:ai-event', listener);
    return () => {
      ipcRenderer.removeListener('companion:ai-event', listener);
    };
  },
  aiHealth: () => ipcRenderer.invoke('ai:health'),
  aiGetSettings: () => ipcRenderer.invoke('ai:get-settings'),
  aiUpdateSettings: (patch: unknown) => ipcRenderer.invoke('ai:update-settings', patch),
  aiGetEmotion: () => ipcRenderer.invoke('ai:get-emotion'),
  aiListConversations: () => ipcRenderer.invoke('ai:list-conversations'),
  aiCreateConversation: (title?: string) => ipcRenderer.invoke('ai:create-conversation', title),
  aiGetConversation: (conversationId: string) =>
    ipcRenderer.invoke('ai:get-conversation', String(conversationId)),
  aiClearConversation: (conversationId: string) =>
    ipcRenderer.invoke('ai:clear-conversation', String(conversationId)),
  aiDeleteConversation: (conversationId: string) =>
    ipcRenderer.invoke('ai:delete-conversation', String(conversationId)),
  aiListMemories: () => ipcRenderer.invoke('ai:list-memories'),
  aiAddMemory: (payload) => ipcRenderer.invoke('ai:add-memory', payload),
  aiDeleteMemory: (memoryId: number) => ipcRenderer.invoke('ai:delete-memory', Number(memoryId)),
  aiClearMemories: () => ipcRenderer.invoke('ai:clear-memories'),
  aiSetMemoryEnabled: (enabled: boolean) =>
    ipcRenderer.invoke('ai:set-memory-enabled', Boolean(enabled)),
  aiStartChatStream: (payload) => {
    ipcRenderer.send('ai:start-stream', payload);
  },
  aiCancelChatStream: () => {
    ipcRenderer.send('ai:cancel-stream');
  },
  onAiStreamEvent: (callback: (event: ChatStreamEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: ChatStreamEvent) => {
      callback(payload);
    };
    ipcRenderer.on('ai:stream-event', listener);
    return () => {
      ipcRenderer.removeListener('ai:stream-event', listener);
    };
  },
  aiDesktopReact: (payload) => ipcRenderer.invoke('ai:desktop-react', payload),

  // Self-contained AI Runtime & Model Manager API
  runtimeGetOverview: () => ipcRenderer.invoke('runtime:get-overview'),
  runtimeStartEngine: () => ipcRenderer.invoke('runtime:start-engine'),
  runtimeStopEngine: () => ipcRenderer.invoke('runtime:stop-engine'),
  runtimeRestartBackend: () => ipcRenderer.invoke('runtime:restart-backend'),
  runtimeSelectModel: (modelId: string) => ipcRenderer.invoke('runtime:select-model', String(modelId)),
  runtimeDownloadModel: (modelId: string) => ipcRenderer.invoke('runtime:download-model', String(modelId)),
  runtimeCancelDownload: () => {
    ipcRenderer.send('runtime:cancel-download');
  },
  runtimeDeleteModel: (modelId: string) => ipcRenderer.invoke('runtime:delete-model', String(modelId)),
  runtimeUpdateConfig: (patch: RuntimeConfigPatch) => ipcRenderer.invoke('runtime:update-config', patch),
  runtimeTestConversation: () => ipcRenderer.invoke('runtime:test-conversation'),
  onRuntimeStatus: (callback: (status: RuntimeStatusSnapshot) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: RuntimeStatusSnapshot) => {
      callback(status);
    };
    ipcRenderer.on('runtime:status', listener);
    return () => {
      ipcRenderer.removeListener('runtime:status', listener);
    };
  },
  onModelDownloadProgress: (callback: (progress: ModelDownloadProgress) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: ModelDownloadProgress) => {
      callback(progress);
    };
    ipcRenderer.on('runtime:download-progress', listener);
    return () => {
      ipcRenderer.removeListener('runtime:download-progress', listener);
    };
  },

  credentialsGetStatus: () => ipcRenderer.invoke('credentials:get-status'),
  credentialsSetKey: (payload) => ipcRenderer.invoke('credentials:set-key', payload),
  credentialsDeleteKey: (provider) => ipcRenderer.invoke('credentials:delete-key', provider),
  aiTestProvider: (payload) => ipcRenderer.invoke('ai:test-provider', payload),
  aiFetchProviderModels: (payload) => ipcRenderer.invoke('ai:fetch-provider-models', payload),

  // Phase 5: Safe Windows Desktop Automation API
  automationGetOverview: (refreshApps?: boolean) =>
    ipcRenderer.invoke('automation:get-overview', Boolean(refreshApps)),
  automationUpdatePermissions: (patch) =>
    ipcRenderer.invoke('automation:update-permissions', patch),
  automationExecute: (payload) => ipcRenderer.invoke('automation:execute', payload),
  automationExecutePlan: (payload) => ipcRenderer.invoke('automation:execute-plan', payload),
  automationConfirmPlanStep: (payload) =>
    ipcRenderer.invoke('automation:confirm-plan-step', payload),
  automationCancelPlanStep: (payload) =>
    ipcRenderer.invoke('automation:cancel-plan-step', payload),
  automationConfirm: (pendingId: string) =>
    ipcRenderer.invoke('automation:confirm', String(pendingId)),
  automationCancel: (pendingId: string) =>
    ipcRenderer.invoke('automation:cancel', String(pendingId)),
  automationStopAll: () => ipcRenderer.invoke('automation:stop-all'),
  automationClearLog: () => ipcRenderer.invoke('automation:clear-log'),
  automationPickCustomApp: () => ipcRenderer.invoke('automation:pick-custom-app'),
  automationRemoveCustomApp: (appId: string) =>
    ipcRenderer.invoke('automation:remove-custom-app', String(appId)),
  automationPickApprovedDir: () => ipcRenderer.invoke('automation:pick-approved-dir'),
  automationRemoveApprovedDir: (dirPath: string) =>
    ipcRenderer.invoke('automation:remove-approved-dir', String(dirPath)),

  // Phase 6: Situational Awareness & Proactive Companion API
  contextGetOverview: () => ipcRenderer.invoke('context:get-overview'),
  contextUpdateSettings: (patch) => ipcRenderer.invoke('context:update-settings', patch),
  contextClearHistory: () => ipcRenderer.invoke('context:clear-history'),
  contextDismissProactive: () => ipcRenderer.invoke('context:dismiss-proactive'),
  contextPollNow: () => ipcRenderer.invoke('context:poll-now'),
  onContextOverview: (callback: (overview: ContextOverview) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, overview: ContextOverview) => {
      callback(overview);
    };
    ipcRenderer.on('context:overview', listener);
    return () => {
      ipcRenderer.removeListener('context:overview', listener);
    };
  },
};

contextBridge.exposeInMainWorld('companionAPI', companionAPI);
