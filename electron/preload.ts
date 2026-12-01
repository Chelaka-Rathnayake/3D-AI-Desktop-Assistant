import { contextBridge, ipcRenderer } from 'electron';
import type {
  CharacterSettings,
  CharacterSettingsPatch,
  ImportedCharacter,
} from './characterStore';

export type TrayAction =
  | 'toggle-walk'
  | 'toggle-always-on-top'
  | 'reset-position'
  | 'open-character-settings'
  | 'shown';

export interface ImportVrmResult {
  canceled: boolean;
  settings?: CharacterSettings;
  imported?: ImportedCharacter;
  error?: string;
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
};

contextBridge.exposeInMainWorld('companionAPI', companionAPI);
