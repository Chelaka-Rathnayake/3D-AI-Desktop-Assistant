export type AutomationActionType =
  | 'open_application'
  | 'open_folder'
  | 'open_file'
  | 'search_files'
  | 'open_url'
  | 'search_web';

export const ALL_AUTOMATION_ACTIONS: readonly AutomationActionType[] = [
  'open_application',
  'open_folder',
  'open_file',
  'search_files',
  'open_url',
  'search_web',
] as const;

export interface AutomationToolRequest {
  action: AutomationActionType;
  arguments: Record<string, unknown>;
}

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
