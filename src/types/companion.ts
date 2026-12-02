import type {
  ActionPlanExecutionResult,
  AiAppSettings,
  AutomationExecutionResult,
  AutomationOverview,
  AutomationPermissions,
  AutomationPermissionsPatch,
  AutomationToolRequest,
  BackendApiResult,
  BackendHealth,
  ChatStreamEvent,
  CompanionAiEvent,
  ContextAwarenessSettingsPatch,
  ContextOverview,
  ConversationDetail,
  ConversationSummary,
  CredentialProviderId,
  CredentialStatusMap,
  DesktopReactResponse,
  EmotionalState,
  MemoryRecord,
  ModelDownloadProgress,
  ProviderHealth,
  ProviderModelsResponse,
  RuntimeConfig,
  RuntimeOverview,
  RuntimeStatusSnapshot,
  RuntimeTestResult,
} from './ai';

export type CompanionState =
  | 'IDLE'
  | 'WALKING'
  | 'REACTING'
  | 'DRAGGING'
  | 'THINKING'
  | 'TALKING'
  | 'LISTENING'
  | 'HAPPY'
  | 'SAD'
  | 'ANGRY'
  | 'CONFUSED'
  | 'SURPRISED'
  | 'SLEEPING';

export const ALL_COMPANION_STATES: readonly CompanionState[] = [
  'IDLE',
  'WALKING',
  'REACTING',
  'DRAGGING',
  'THINKING',
  'TALKING',
  'LISTENING',
  'HAPPY',
  'SAD',
  'ANGRY',
  'CONFUSED',
  'SURPRISED',
  'SLEEPING',
] as const;

export type FacingDirection = 'left' | 'right';

export type CompanionExpression =
  | 'neutral'
  | 'happy'
  | 'smug'
  | 'surprised'
  | 'annoyed'
  | 'sad'
  | 'angry'
  | 'confused'
  | 'thinking'
  | 'sleeping'
  | 'talking';

export type RenderQuality = 'low' | 'balanced' | 'high';
export type AvatarMode = 'vrm' | 'fallback';

export interface ImportedCharacter {
  id: string;
  name: string;
  fileName: string;
  sizeBytes: number;
  importedAt: string;
}

export interface CharacterSettings {
  avatarMode: AvatarMode;
  activeCharacterId: string | null;
  scale: number;
  renderQuality: RenderQuality;
  characters: ImportedCharacter[];
}

export interface CharacterSettingsPatch {
  avatarMode?: AvatarMode;
  activeCharacterId?: string | null;
  scale?: number;
  renderQuality?: RenderQuality;
}

export interface ImportVrmResult {
  canceled: boolean;
  settings?: CharacterSettings;
  imported?: ImportedCharacter;
  error?: string;
}

export interface VrmRuntimeInfo {
  title: string;
  authors: string[];
  vrmVersion: '0.x' | '1.0' | 'unknown';
  licenseSummary: string;
  availableExpressions: string[];
  humanoidBoneCount: number;
}

export type TrayAction =
  | 'toggle-walk'
  | 'toggle-always-on-top'
  | 'reset-position'
  | 'open-character-settings'
  | 'open-chat'
  | 'shown';

export interface SpeechMessage {
  id: number;
  text: string;
  tone: 'normal' | 'thought';
}

export interface AppConfig {
  appName: string;
  appSubtitle: string;
  window: {
    width: number;
    height: number;
    alwaysOnTop: boolean;
    edgeMarginPx: number;
  };
  movement: {
    walkSpeedPxPerSec: number;
    tickIntervalMs: number;
    defaultAutonomousWalk: boolean;
  };
  shortcuts: {
    toggleVisibility: string;
  };
  performance: {
    targetFps: number;
    reducedMotionDefault: boolean;
  };
}

export interface MoveResult {
  x: number;
  y: number;
  hitEdge: 'left' | 'right' | null;
}

export interface CompanionBridge {
  getConfig: () => Promise<AppConfig>;
  setIgnoreMouseEvents: (ignore: boolean) => void;
  moveWindowBy: (dx: number, dy: number) => Promise<MoveResult>;
  stepHorizontalWalk: (deltaX: number) => Promise<MoveResult>;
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
  aiHealth: () => Promise<BackendApiResult<BackendHealth>>;
  aiGetSettings: () => Promise<BackendApiResult<AiAppSettings>>;
  aiUpdateSettings: (patch: Partial<AiAppSettings>) => Promise<BackendApiResult<AiAppSettings>>;
  aiGetEmotion: () => Promise<BackendApiResult<EmotionalState>>;
  aiListConversations: () => Promise<BackendApiResult<ConversationSummary[]>>;
  aiCreateConversation: (title?: string) => Promise<BackendApiResult<ConversationSummary>>;
  aiGetConversation: (conversationId: string) => Promise<BackendApiResult<ConversationDetail>>;
  aiClearConversation: (conversationId: string) => Promise<BackendApiResult<{ cleared: boolean }>>;
  aiDeleteConversation: (conversationId: string) => Promise<BackendApiResult<{ deleted: boolean }>>;
  aiListMemories: () => Promise<BackendApiResult<MemoryRecord[]>>;
  aiAddMemory: (payload: {
    category: string;
    content: string;
    source_conversation_id?: string | null;
  }) => Promise<BackendApiResult<MemoryRecord>>;
  aiDeleteMemory: (memoryId: number) => Promise<BackendApiResult<{ deleted: boolean }>>;
  aiClearMemories: () => Promise<BackendApiResult<{ deleted_count: number }>>;
  aiSetMemoryEnabled: (enabled: boolean) => Promise<BackendApiResult<AiAppSettings>>;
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
  }) => Promise<BackendApiResult<DesktopReactResponse>>;

  // Self-contained AI Runtime & Model Manager API
  runtimeGetOverview: () => Promise<RuntimeOverview>;
  runtimeStartEngine: () => Promise<{ ok: boolean; status: RuntimeStatusSnapshot }>;
  runtimeStopEngine: () => Promise<{ ok: boolean; status: RuntimeStatusSnapshot }>;
  runtimeRestartBackend: () => Promise<{ ok: boolean; status: RuntimeStatusSnapshot }>;
  runtimeSelectModel: (modelId: string) => Promise<{ ok: boolean; status: RuntimeStatusSnapshot; error?: string }>;
  runtimeDownloadModel: (modelId: string) => Promise<{ ok: boolean; error?: string }>;
  runtimeCancelDownload: () => void;
  runtimeDeleteModel: (modelId: string) => Promise<{ deleted: boolean; status: RuntimeStatusSnapshot }>;
  runtimeUpdateConfig: (patch: Partial<RuntimeConfig>) => Promise<RuntimeConfig>;
  runtimeTestConversation: () => Promise<RuntimeTestResult>;
  onRuntimeStatus: (callback: (status: RuntimeStatusSnapshot) => void) => () => void;
  onModelDownloadProgress: (callback: (progress: ModelDownloadProgress) => void) => () => void;

  // Phase 3.6: Multi-Provider AI Hub & Secure BYOK Credentials API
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
  }) => Promise<BackendApiResult<ProviderHealth>>;
  aiFetchProviderModels: (payload: {
    provider: string;
    model?: string;
    base_url?: string;
  }) => Promise<BackendApiResult<ProviderModelsResponse>>;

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

  // Phase 6: Situational Awareness & Proactive Companion API (opt-in, separate from automation)
  contextGetOverview: () => Promise<ContextOverview>;
  contextUpdateSettings: (patch: ContextAwarenessSettingsPatch) => Promise<ContextOverview>;
  contextClearHistory: () => Promise<ContextOverview>;
  contextDismissProactive: () => Promise<ContextOverview>;
  contextPollNow: () => Promise<ContextOverview>;
  onContextOverview: (callback: (overview: ContextOverview) => void) => () => void;
}

declare global {
  interface Window {
    companionAPI?: CompanionBridge;
  }
}
