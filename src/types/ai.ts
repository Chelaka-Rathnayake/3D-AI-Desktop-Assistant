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

export interface ChatMessage {
  id: number | string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  emotion?: AiEmotionName | null;
  created_at: string;
  streaming?: boolean;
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
  type: 'thinking' | 'talking' | 'reply' | 'idle';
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
