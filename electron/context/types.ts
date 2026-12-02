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
  /** Strictly opt-in: defaults to false until the user enables awareness */
  enabled: boolean;
  /** Quick immediate pause without losing user preferences */
  paused: boolean;
  foregroundAppDetection: boolean;
  idleDetection: boolean;
  proactiveMessagesEnabled: boolean;
  /** Seconds of inactivity before user is considered briefly idle */
  briefIdleSeconds: number;
  /** Seconds of inactivity before user is considered away */
  awayIdleSeconds: number;
  /** Continuous coding duration (minutes) before suggesting a short break */
  longCodingBreakMinutes: number;
  proactiveFrequency: ProactiveFrequency;
  /** Minimum cooldown in minutes between unsolicited proactive messages */
  minCooldownMinutes: number;
  quietHoursEnabled: boolean;
  /** 24-hour HH:MM local time */
  quietHoursStart: string;
  /** 24-hour HH:MM local time */
  quietHoursEnd: string;
  doNotDisturb: boolean;
  suppressInFullscreen: boolean;
  suppressInMeetings: boolean;
  /** Never send context events to external cloud AI unless explicitly enabled */
  allowExternalAiForProactive: boolean;
}

export type ContextAwarenessSettingsPatch = Partial<ContextAwarenessSettings>;

export interface ForegroundAppSample {
  processName: string;
  isFullscreen: boolean;
}

export interface ContextSnapshotInput {
  processName: string | null;
  isFullscreen: boolean;
  idleSeconds: number;
  nowMs: number;
}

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

export interface ContextPresenceReaction {
  companionState: 'IDLE' | 'SLEEPING' | 'HAPPY' | 'SURPRISED' | 'CONFUSED' | 'REACTING' | 'LISTENING';
  companionExpression: 'neutral' | 'sleeping' | 'happy' | 'surprised' | 'thinking' | 'smug';
  reason: ContextEventType;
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
