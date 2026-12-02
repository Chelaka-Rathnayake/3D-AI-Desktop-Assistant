export type AiEmotionName =
  | 'happy'
  | 'curious'
  | 'neutral'
  | 'playful'
  | 'annoyed'
  | 'sad'
  | 'surprised'
  | 'thinking';

export type MemoryCategory = 'preference' | 'fact' | 'project' | 'summary';
export type ProviderKind =
  | 'local_embedded'
  | 'openai'
  | 'gemini'
  | 'anthropic'
  | 'openai_compatible'
  | 'ollama';

export type CredentialProviderId =
  | 'openai'
  | 'gemini'
  | 'anthropic'
  | 'openai_compatible';

export interface CredentialStatusMap {
  encryptionAvailable: boolean;
  stored: Record<CredentialProviderId, boolean>;
}

export interface PersonalityConfig {
  name: string;
  playfulness: number;
  sarcasm: number;
  warmth: number;
  curiosity: number;
  assertiveness: number;
  custom_notes: string;
}

export interface ProviderSettings {
  provider: ProviderKind;
  embedded_llama_url: string;
  openai_model: string;
  gemini_model: string;
  anthropic_model: string;
  ollama_base_url: string;
  ollama_model: string;
  external_base_url: string;
  external_model: string;
  temperature: number;
}

export interface HardwareProfile {
  cpuModel: string;
  logicalCores: number;
  totalRamGB: number;
  freeRamGB: number;
  freeDiskGB: number;
  recommendedThreads: number;
  platform: string;
  arch: string;
}

export interface ModelRecommendation {
  recommendedModelId: string | null;
  reason: string;
  compatibleModelIds: string[];
}

export interface RuntimeConfig {
  activeModelId: string | null;
  autoStartRuntime: boolean;
  contextSize: number;
  threads: number;
  setupCompleted: boolean;
  launchAtStartup: boolean;
}

export interface ManagedModelInfo {
  id: string;
  name: string;
  family: string;
  quantization: string;
  fileName: string;
  downloadUrl: string;
  sourcePageUrl: string;
  sizeBytes: number;
  sizeLabel: string;
  minTotalRamGB: number;
  estimatedRuntimeRamGB: number;
  recommendedDiskSpaceGB: number;
  license: string;
  sha256: string;
  summary: string;
  installed: boolean;
  filePath: string | null;
  actualSizeBytes: number;
}

export type ServiceLifecycleStatus =
  | 'stopped'
  | 'starting'
  | 'running'
  | 'error'
  | 'missing_binary'
  | 'no_model';

export interface RuntimeStatusSnapshot {
  backendStatus: ServiceLifecycleStatus;
  backendDetail: string;
  llamaStatus: ServiceLifecycleStatus;
  llamaDetail: string;
  llamaModelId: string | null;
  llamaModelName: string | null;
  llamaPort: number;
  backendPort: number;
  llamaBinaryAvailable: boolean;
  backendBundled: boolean;
}

export interface RuntimeOverview {
  hardware: HardwareProfile;
  recommendation: ModelRecommendation;
  config: RuntimeConfig;
  status: RuntimeStatusSnapshot;
  models: ManagedModelInfo[];
}

export interface ModelDownloadProgress {
  modelId: string;
  phase: 'downloading' | 'verifying' | 'completed' | 'error' | 'cancelled';
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  bytesPerSec: number;
  detail?: string;
}

export interface RuntimeTestResult {
  ok: boolean;
  reply?: string;
  latencyMs?: number;
  estimatedTokensPerSec?: number;
  error?: string;
}

export interface AiAppSettings {
  provider: ProviderSettings;
  personality: PersonalityConfig;
  memory_enabled: boolean;
  external_api_key_configured: boolean;
}

export interface EmotionalState {
  current_emotion: AiEmotionName;
  intensity: number;
  mood_valence: number;
  mood_energy: number;
  updated_at: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  summary: string;
  message_count: number;
  created_at: string;
  updated_at: string;
}

export type IntentType =
  | 'conversation'
  | 'open_application'
  | 'file_folder'
  | 'browser_navigation'
  | 'web_search'
  | 'play_media'
  | 'multi_step'
  | 'follow_up'
  | 'clarification'
  | 'correction';

export interface ResponseDiagnostics {
  provider: ProviderKind;
  model: string;
  intent: IntentType;
  context_messages_used: number;
  memories_used: number;
  latency_ms: number;
  plan_steps: number;
  planner_source: 'llm' | 'planner' | 'hybrid' | 'none';
}

export interface ActionPlan {
  intent: IntentType;
  steps: AutomationToolRequest[];
  needs_clarification: boolean;
  clarification_question?: string | null;
  summary: string;
}

export type ActionPlanExecutionStatus =
  | 'completed'
  | 'awaiting_confirmation'
  | 'stopped_on_error'
  | 'denied'
  | 'cancelled';

export interface ActionPlanStepRecord {
  index: number;
  request: AutomationToolRequest;
  result: AutomationExecutionResult;
}

export interface ActionPlanExecutionResult {
  planId: string;
  intent: string;
  ok: boolean;
  status: ActionPlanExecutionStatus;
  summary: string;
  steps: ActionPlanStepRecord[];
  pendingConfirmation?: PendingConfirmation;
  remainingStepsCount: number;
}

export interface ChatMessage {
  id: number | string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  emotion?: AiEmotionName | null;
  provider?: ProviderKind | null;
  model?: string | null;
  intent?: IntentType | null;
  diagnostics?: ResponseDiagnostics;
  created_at: string;
  streaming?: boolean;
  actionResult?: AutomationExecutionResult;
  planResult?: ActionPlanExecutionResult;
}

export interface ConversationDetail {
  conversation: ConversationSummary;
  messages: ChatMessage[];
}

export interface MemoryRecord {
  id: number;
  category: MemoryCategory;
  content: string;
  source_conversation_id?: string | null;
  created_at: string;
}

export interface MemorySuggestion {
  category: MemoryCategory;
  content: string;
}

export interface ProviderHealth {
  ok: boolean;
  provider: ProviderKind;
  model: string;
  detail: string;
  available_models: string[];
  error_code?: string | null;
}

export interface ProviderModelsResponse {
  provider: ProviderKind;
  ok: boolean;
  models: string[];
  detail: string;
  error_code?: string | null;
}

export interface BackendHealth {
  status: 'ok';
  provider_health: ProviderHealth;
  emotional_state: EmotionalState;
  memory_enabled: boolean;
}

export interface BackendApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  offline?: boolean;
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

export interface DesktopReactResponse {
  text: string;
  emotion: AiEmotionName;
  companion_state: string;
  companion_expression: string;
  from_ai: boolean;
}

// --- Phase 5: Safe Windows Desktop Automation ---
export type AutomationActionType =
  | 'open_application'
  | 'open_folder'
  | 'open_file'
  | 'search_files'
  | 'open_url'
  | 'search_web';

export interface AutomationToolRequest {
  action: AutomationActionType;
  arguments: Record<string, unknown>;
}

export type ProposedToolAction = AutomationToolRequest;

export interface DiscoveredApp {
  id: string;
  name: string;
  targetPath: string;
  aliases: string[];
  source: 'builtin' | 'start_menu' | 'standard_dir' | 'custom';
}

export interface CustomAppEntry {
  id: string;
  name: string;
  targetPath: string;
}

export interface AutomationPermissions {
  enabled: boolean;
  capabilities: Record<AutomationActionType, boolean>;
  requireConfirmationFor: Record<AutomationActionType, boolean>;
  approvedDirectories: string[];
  customApps: CustomAppEntry[];
}

export interface AutomationPermissionsPatch {
  enabled?: boolean;
  capabilities?: Partial<Record<AutomationActionType, boolean>>;
  requireConfirmationFor?: Partial<Record<AutomationActionType, boolean>>;
  approvedDirectories?: string[];
  customApps?: CustomAppEntry[];
}

export interface FileSearchHit {
  name: string;
  path: string;
  isDirectory: boolean;
  sizeBytes: number;
}

export type ActionLogStatus =
  | 'executed'
  | 'pending_confirmation'
  | 'denied'
  | 'cancelled'
  | 'failed';

export interface ActionLogEntry {
  id: string;
  timestamp: string;
  action: AutomationActionType;
  summary: string;
  arguments: Record<string, unknown>;
  status: ActionLogStatus;
  detail: string;
}

export interface PendingConfirmation {
  id: string;
  createdAt: string;
  action: AutomationActionType;
  arguments: Record<string, unknown>;
  summary: string;
  reason: string;
}

export interface AutomationExecutionResult {
  ok: boolean;
  status: ActionLogStatus;
  action: AutomationActionType;
  summary: string;
  detail: string;
  pendingConfirmation?: PendingConfirmation;
  searchResults?: FileSearchHit[];
  launchedName?: string;
  openedTarget?: string;
}

export interface AutomationOverview {
  permissions: AutomationPermissions;
  discoveredApps: DiscoveredApp[];
  actionLog: ActionLogEntry[];
  pendingConfirmations: PendingConfirmation[];
}

// --- Phase 6: Situational Awareness & Proactive Companion ---
export type AppCategory =
  | 'coding'
  | 'browser'
  | 'game'
  | 'meeting'
  | 'creative'
  | 'media'
  | 'productivity'
  | 'communication'
  | 'system'
  | 'self'
  | 'other';

export type IdleState = 'active' | 'briefly_idle' | 'away';

export type ContextEventType =
  | 'APP_CHANGED'
  | 'USER_IDLE'
  | 'USER_RETURNED'
  | 'GAME_DETECTED'
  | 'CODING_APP_ACTIVE'
  | 'LONG_CODING_SESSION'
  | 'BROWSER_ACTIVE'
  | 'FULLSCREEN_APP_ACTIVE'
  | 'MEETING_ACTIVE';

export type ProactiveFrequency = 'low' | 'medium' | 'high';

export interface ContextAwarenessSettings {
  enabled: boolean;
  paused: boolean;
  foregroundAppDetection: boolean;
  idleDetection: boolean;
  proactiveMessagesEnabled: boolean;
  briefIdleSeconds: number;
  awayIdleSeconds: number;
  longCodingBreakMinutes: number;
  proactiveFrequency: ProactiveFrequency;
  minCooldownMinutes: number;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
  doNotDisturb: boolean;
  suppressInFullscreen: boolean;
  suppressInMeetings: boolean;
  allowExternalAiForProactive: boolean;
}

export type ContextAwarenessSettingsPatch = Partial<ContextAwarenessSettings>;

export interface DetectedAppInfo {
  processName: string;
  displayName: string;
  category: AppCategory;
  isFullscreen: boolean;
  sinceIso: string;
  durationSeconds: number;
}

export interface ContextEventRecord {
  id: string;
  type: ContextEventType;
  timestamp: string;
  summary: string;
  appName?: string;
  appCategory?: AppCategory;
  idleState?: IdleState;
  durationSeconds?: number;
  proactiveTriggered: boolean;
  suppressedReason?: string;
}

export interface ContextOverview {
  settings: ContextAwarenessSettings;
  monitoringActive: boolean;
  currentApp: DetectedAppInfo | null;
  idleState: IdleState;
  idleSeconds: number;
  isFullscreen: boolean;
  inQuietHours: boolean;
  nextProactiveAllowedAt: string | null;
  dismissedStreak: number;
  recentEvents: ContextEventRecord[];
}
