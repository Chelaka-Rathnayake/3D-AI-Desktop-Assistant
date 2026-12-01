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
}

declare global {
  interface Window {
    companionAPI?: CompanionBridge;
  }
}
