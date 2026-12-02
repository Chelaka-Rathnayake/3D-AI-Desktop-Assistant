import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  powerMonitor,
  safeStorage,
  screen,
  shell,
  Tray,
} from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalAiBackendClient } from './aiClient';
import { SafeAutomationManager } from './automation/automationManager';
import type {
  ActionPlanExecutionResult,
  AutomationExecutionResult,
  AutomationPermissionsPatch,
  AutomationToolRequest,
} from './automation/types';
import { ContextAwarenessManager } from './context/contextManager';
import type {
  ContextAwarenessSettings,
  ContextAwarenessSettingsPatch,
  ContextEventRecord,
  ContextOverview,
  ContextPresenceReaction,
} from './context/types';
import {
  clampPositionToWorkArea,
  computeSettingsCollapsedBounds,
  computeSettingsExpandedBounds,
  getInitialWindowPosition,
  type SettingsPanelSide,
  stepHorizontalPosition,
} from './bounds';
import {
  type CharacterSettingsPatch,
  importVrmFile,
  loadCharacterSettings,
  readVrmFileBytes,
  removeImportedCharacter,
  updateCharacterSettings,
} from './characterStore';
import { createOrFocusChatWindow } from './chatWindow';
import { AppConfig, loadAppConfig } from './config';
import {
  type CredentialProviderId,
  isCredentialProviderId,
  SecureCredentialStore,
} from './credentialStore';
import { detectHardware, recommendModelForHardware } from './hardware';
import { MODEL_CATALOG } from './modelCatalog';
import {
  deleteInstalledModel,
  downloadCatalogModel,
  getModelsDirectory,
  listModelsWithStatus,
  loadRuntimeConfig,
  type RuntimeConfigPatch,
  saveRuntimeConfig,
} from './modelManager';
import { EmbeddedRuntimeManager, type RuntimeStatusSnapshot } from './runtimeManager';
import { createTrayIconPngBuffer } from './trayIcon';

const isSmokeTest =
  process.argv.includes('--smoke-test') || process.env.ELECTRON_SMOKE_TEST === '1';

const smokeTestVrmArg = process.argv.find((arg) => arg.startsWith('--smoke-test-vrm='));
const smokeTestVrmPath = smokeTestVrmArg
  ? smokeTestVrmArg.slice('--smoke-test-vrm='.length)
  : process.env.ELECTRON_SMOKE_TEST_VRM || null;

const SETTINGS_PANEL_EXTRA_WIDTH = 304;

let mainWindow: BrowserWindow | null = null;
let chatWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let config: AppConfig = loadAppConfig();
let aiClient: LocalAiBackendClient = new LocalAiBackendClient(config.backend.url);
let runtimeManager: EmbeddedRuntimeManager | null = null;
let credentialStore: SecureCredentialStore | null = null;
let automationManager: SafeAutomationManager | null = null;
let contextManager: ContextAwarenessManager | null = null;
let cachedActiveProvider: string = 'local_embedded';
let activeStreamAbort: AbortController | null = null;
let activeDownloadAbort: AbortController | null = null;
let smokeTempDataDir: string | null = null;
let settingsPanelOpen = false;
let settingsPanelSide: SettingsPanelSide = 'left';

let rendererState = {
  isWalking: config.movement.defaultAutonomousWalk,
  alwaysOnTop: config.window.alwaysOnTop,
};

function getCurrentWindowWidth(): number {
  return settingsPanelOpen
    ? config.window.width + SETTINGS_PANEL_EXTRA_WIDTH
    : config.window.width;
}

function getCharacterDataDir(): string {
  if (smokeTempDataDir) {
    return smokeTempDataDir;
  }
  return path.join(app.getPath('userData'), 'character-data');
}

// Keep a single companion instance running on the desktop
const gotSingleInstanceLock = isSmokeTest || Boolean(smokeTestVrmPath)
  ? true
  : app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (!mainWindow.isVisible()) {
      mainWindow.show();
    }
    mainWindow.focus();
  }
});

function getActiveWorkArea(win: BrowserWindow) {
  const display = screen.getDisplayMatching(win.getBounds());
  return display.workArea;
}

function setWindowPositionSafe(win: BrowserWindow, x: number, y: number, widthOverride?: number): void {
  const targetWidth = Math.round(widthOverride ?? getCurrentWindowWidth());
  const currentBounds = win.getBounds();
  const needsResize = currentBounds.width !== targetWidth || currentBounds.height !== config.window.height;

  // On Windows, temporarily enable resizable so setBounds reliably updates width when expanding/collapsing Settings
  if (needsResize) {
    win.setResizable(true);
  }
  // Using setBounds with fixed width/height avoids Electron's fractional DPI scaling drift on Windows
  win.setBounds(
    {
      x: Math.round(x),
      y: Math.round(y),
      width: targetWidth,
      height: config.window.height,
    },
    false,
  );
  if (needsResize) {
    win.setResizable(false);
  }
}

function createCompanionWindow(): BrowserWindow {
  const primaryWorkArea = screen.getPrimaryDisplay().workArea;
  const initialPos = getInitialWindowPosition(
    primaryWorkArea,
    config.window.width,
    config.window.height,
    config.window.edgeMarginPx,
  );

  const win = new BrowserWindow({
    width: config.window.width,
    height: config.window.height,
    x: initialPos.x,
    y: initialPos.y,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: config.window.alwaysOnTop,
    skipTaskbar: false,
    backgroundColor: '#00000000',
    title: `${config.appName} — ${config.appSubtitle}`,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: true,
    },
  });

  // Allow clicks to pass through transparent pixels to desktop apps underneath
  win.setIgnoreMouseEvents(true, { forward: true });

  // Prevent navigation to external URLs for security
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  win.on('closed', () => {
    mainWindow = null;
    if (chatWindow && !chatWindow.isDestroyed()) {
      chatWindow.close();
      chatWindow = null;
    }
  });

  if (isSmokeTest && !smokeTestVrmPath) {
    win.webContents.once('did-finish-load', () => {
      console.log(`[SMOKE_TEST_OK] ${config.appName} overlay window loaded cleanly.`);
      setTimeout(() => {
        app.quit();
      }, 350);
    });

    win.webContents.once('did-fail-load', (_event, code, description) => {
      console.error(`[SMOKE_TEST_FAIL] Failed to load renderer (${code}): ${description}`);
      app.exit(1);
    });
  }

  if (smokeTestVrmPath) {
    win.webContents.once('did-fail-load', (_event, code, description) => {
      console.error(`[VRM_SMOKE_FAIL] Failed to load renderer (${code}): ${description}`);
      app.exit(1);
    });
    // Safety timeout so VRM smoke tests never hang indefinitely
    setTimeout(() => {
      console.error('[VRM_SMOKE_FAIL] Timed out waiting for VRM model verification.');
      app.exit(1);
    }, 20000);
  }

  return win;
}

function updateTrayMenu(): void {
  if (!tray) return;

  const isVisible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());

  const contextMenu = Menu.buildFromTemplate([
    {
      label: `${config.appName} — ${config.appSubtitle}`,
      enabled: false,
    },
    { type: 'separator' },
    {
      label: isVisible ? 'Hide Companion' : 'Show Companion',
      click: () => toggleVisibility(),
    },
    {
      label: rendererState.isWalking ? 'Stop Walking' : 'Start Walking',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (!mainWindow.isVisible()) {
            showWindow();
          }
          mainWindow.webContents.send('companion:tray-action', 'toggle-walk');
        }
      },
    },
    {
      label: 'Open Chat & Brain',
      click: () => openChatWindow(),
    },
    {
      label: 'Character Settings',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (!mainWindow.isVisible()) {
            showWindow();
          }
          mainWindow.webContents.send('companion:tray-action', 'open-character-settings');
        }
      },
    },
    {
      label: 'Always on Top',
      type: 'checkbox',
      checked: rendererState.alwaysOnTop,
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('companion:tray-action', 'toggle-always-on-top');
        }
      },
    },
    {
      label: 'Reset Position',
      click: () => {
        resetWindowPosition();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('companion:tray-action', 'reset-position');
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => app.quit(),
    },
  ]);

  tray.setContextMenu(contextMenu);
}

function createSystemTray(): void {
  if (isSmokeTest || smokeTestVrmPath) return;

  const iconBuffer = createTrayIconPngBuffer();
  const icon = nativeImage.createFromBuffer(iconBuffer).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip(`${config.appName} (${config.shortcuts.toggleVisibility} to toggle)`);

  tray.on('click', () => {
    toggleVisibility();
  });

  updateTrayMenu();
}

function broadcastRuntimeStatus(status: RuntimeStatusSnapshot): void {
  if (chatWindow && !chatWindow.isDestroyed()) {
    chatWindow.webContents.send('runtime:status', status);
  }
}

function getRuntimeUserDataDir(): string {
  return path.join(app.getPath('userData'), 'aira-runtime');
}

function buildProviderKeyHeaders(
  provider: string,
  apiKeyOverride?: string,
): Record<string, string> | undefined {
  const headers: Record<string, string> = {};
  const localModelName = runtimeManager?.getStatus().llamaModelName;
  if (localModelName) {
    headers['X-Aira-Local-Model'] = localModelName;
  }

  if (apiKeyOverride && apiKeyOverride.trim()) {
    headers['X-Aira-Provider-Key'] = apiKeyOverride.trim();
  } else if (credentialStore && isCredentialProviderId(provider)) {
    const decrypted = credentialStore.getDecryptedKey(provider);
    if (decrypted) {
      headers['X-Aira-Provider-Key'] = decrypted;
    }
  }
  return Object.keys(headers).length > 0 ? headers : undefined;
}

async function reportPlanFeedbackToBackend(
  conversationId: string | null | undefined,
  planResult: ActionPlanExecutionResult,
): Promise<void> {
  if (!conversationId || !planResult.steps.length) return;
  try {
    await aiClient.requestJson(
      'POST',
      `/api/conversations/${encodeURIComponent(conversationId)}/action-feedback`,
      {
        intent: planResult.intent,
        steps: planResult.steps.map((s) => ({
          action: s.request.action,
          arguments: s.request.arguments,
          status: s.result.status,
          detail: s.result.detail,
          launched_name: s.result.launchedName ?? null,
          opened_target: s.result.openedTarget ?? null,
          search_hit_count: s.result.searchResults?.length ?? null,
        })),
      },
      5000,
    );
  } catch {
    // Non-fatal if backend is offline
  }
}

async function resolveActiveProviderId(): Promise<string> {
  const res = await aiClient.requestJson<{ provider?: { provider?: string } }>(
    'GET',
    '/api/settings',
    undefined,
    4000,
  );
  if (res.ok && res.data?.provider?.provider) {
    cachedActiveProvider = res.data.provider.provider;
  }
  return cachedActiveProvider;
}

function applyLaunchAtStartupSetting(enabled: boolean): void {
  try {
    if (process.platform === 'win32' && app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    }
  } catch (error) {
    console.warn('Could not update Windows startup setting:', error);
  }
}

function openChatWindow(): void {
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
    showWindow();
  }
  chatWindow = createOrFocusChatWindow(chatWindow, mainWindow, config, () => {
    chatWindow = null;
  });
  contextManager?.recordUserEngaged();
  sendCompanionAiEvent({
    type: 'presence',
    companionState: 'LISTENING',
    companionExpression: 'neutral',
  });
}

function sendCompanionAiEvent(event: {
  type: 'thinking' | 'talking' | 'reply' | 'idle' | 'presence' | 'proactive';
  bubbleText?: string;
  emotion?: string;
  companionState?: string;
  companionExpression?: string;
}): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('companion:ai-event', event);
  }
}

function broadcastContextOverview(overview: ContextOverview): void {
  if (chatWindow && !chatWindow.isDestroyed()) {
    chatWindow.webContents.send('context:overview', overview);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('context:overview', overview);
  }
}

async function handleProactiveContextCandidate(
  event: ContextEventRecord,
  settings: ContextAwarenessSettings,
): Promise<void> {
  const speakableTypes = new Set([
    'CODING_APP_ACTIVE',
    'LONG_CODING_SESSION',
    'GAME_DETECTED',
    'USER_RETURNED',
    'BROWSER_ACTIVE',
  ]);
  if (!speakableTypes.has(event.type)) return;

  const durationMinutes =
    typeof event.durationSeconds === 'number'
      ? Math.max(1, Math.round(event.durationSeconds / 60))
      : undefined;

  // Never send external API key unless user explicitly allowed external AI for proactive lines
  const headers = settings.allowExternalAiForProactive
    ? buildProviderKeyHeaders(cachedActiveProvider)
    : undefined;

  const res = await aiClient.requestJson<{
    text: string;
    emotion: string;
    companion_state: string;
    companion_expression: string;
  }>(
    'POST',
    '/api/proactive',
    {
      event_type: event.type,
      app_name: event.appName ?? null,
      app_category: event.appCategory ?? null,
      duration_minutes: durationMinutes ?? null,
      allow_external_ai: Boolean(settings.allowExternalAiForProactive),
    },
    9000,
    headers,
  );

  if (res.ok && res.data?.text) {
    sendCompanionAiEvent({
      type: 'proactive',
      bubbleText: res.data.text,
      emotion: res.data.emotion,
      companionState: res.data.companion_state,
      companionExpression: res.data.companion_expression,
    });
  }
}

function handleContextPresenceReaction(reaction: ContextPresenceReaction): void {
  sendCompanionAiEvent({
    type: 'presence',
    companionState: reaction.companionState,
    companionExpression: reaction.companionExpression,
  });
}

function createWindowsOsExecutor() {
  return {
    openPath: (targetPath: string) => shell.openPath(targetPath),
    openExternal: (url: string) => shell.openExternal(url),
    launchExecutable: (exePath: string) =>
      new Promise<void>((resolve, reject) => {
        try {
          const child = spawn(exePath, [], {
            detached: true,
            stdio: 'ignore',
            shell: false,
            windowsHide: false,
          });
          let settled = false;
          child.once('error', (err) => {
            if (!settled) {
              settled = true;
              reject(err);
            }
          });
          child.once('spawn', () => {
            if (!settled) {
              settled = true;
              child.unref();
              resolve();
            }
          });
        } catch (err) {
          reject(err);
        }
      }),
  };
}

function sendAutomationFeedbackToCompanion(
  result: AutomationExecutionResult,
  source: 'chat' | 'ui' | 'confirm',
): void {
  if (result.status === 'executed') {
    if (source === 'ui' || source === 'confirm') {
      sendCompanionAiEvent({
        type: 'reply',
        bubbleText: result.detail,
        emotion: 'happy',
        companionState: 'HAPPY',
        companionExpression: 'happy',
      });
    }
    return;
  }

  if (result.status === 'pending_confirmation') {
    sendCompanionAiEvent({
      type: 'reply',
      bubbleText: 'Need your okay in Chat before I run that!',
      emotion: 'curious',
      companionState: 'CONFUSED',
      companionExpression: 'thinking',
    });
    return;
  }

  if (result.status === 'denied' || result.status === 'failed') {
    const shortDetail =
      result.detail.length > 110 ? `${result.detail.slice(0, 107)}...` : result.detail;
    sendCompanionAiEvent({
      type: 'reply',
      bubbleText: shortDetail,
      emotion: 'sad',
      companionState: 'CONFUSED',
      companionExpression: 'thinking',
    });
  }
}

function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.show();
  mainWindow.setSkipTaskbar(false);
  mainWindow.webContents.send('companion:tray-action', 'shown');
  updateTrayMenu();
}

function hideWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.hide();
  mainWindow.setSkipTaskbar(true);
  updateTrayMenu();
}

function toggleVisibility(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible()) {
    hideWindow();
  } else {
    showWindow();
  }
}

function resetWindowPosition(): { x: number; y: number } {
  const workArea = screen.getPrimaryDisplay().workArea;
  const currentWidth = getCurrentWindowWidth();
  const pos = getInitialWindowPosition(
    workArea,
    currentWidth,
    config.window.height,
    config.window.edgeMarginPx,
  );
  if (mainWindow && !mainWindow.isDestroyed()) {
    setWindowPositionSafe(mainWindow, pos.x, pos.y, currentWidth);
  }
  return pos;
}

function registerIpcHandlers(): void {
  ipcMain.handle('companion:get-config', () => config);

  ipcMain.handle('companion:set-settings-open', (_event, open: boolean) => {
    const nextOpen = Boolean(open);
    if (!mainWindow || mainWindow.isDestroyed()) {
      settingsPanelOpen = nextOpen;
      return { open: settingsPanelOpen, side: settingsPanelSide };
    }

    if (nextOpen === settingsPanelOpen) {
      return { open: settingsPanelOpen, side: settingsPanelSide };
    }

    const bounds = mainWindow.getBounds();
    const workArea = getActiveWorkArea(mainWindow);

    if (nextOpen) {
      const expanded = computeSettingsExpandedBounds(
        { x: bounds.x, y: bounds.y },
        config.window.width,
        config.window.height,
        SETTINGS_PANEL_EXTRA_WIDTH,
        workArea,
        config.window.edgeMarginPx,
      );
      settingsPanelOpen = true;
      settingsPanelSide = expanded.side;
      setWindowPositionSafe(mainWindow, expanded.x, expanded.y, expanded.width);
    } else {
      const collapsed = computeSettingsCollapsedBounds(
        { x: bounds.x, y: bounds.y },
        config.window.width,
        config.window.height,
        SETTINGS_PANEL_EXTRA_WIDTH,
        settingsPanelSide,
        workArea,
        config.window.edgeMarginPx,
      );
      settingsPanelOpen = false;
      setWindowPositionSafe(mainWindow, collapsed.x, collapsed.y, collapsed.width);
    }

    return { open: settingsPanelOpen, side: settingsPanelSide };
  });

  ipcMain.on('companion:set-ignore-mouse', (_event, ignore: boolean) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (ignore) {
      mainWindow.setIgnoreMouseEvents(true, { forward: true });
    } else {
      mainWindow.setIgnoreMouseEvents(false);
    }
  });

  ipcMain.handle(
    'companion:move-by',
    (_event, payload: { dx: number; dy: number }) => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        return { x: 0, y: 0, hitEdge: null };
      }

      const bounds = mainWindow.getBounds();
      const workArea = getActiveWorkArea(mainWindow);
      const currentWidth = getCurrentWindowWidth();
      const next = clampPositionToWorkArea(
        bounds.x + payload.dx,
        bounds.y + payload.dy,
        currentWidth,
        config.window.height,
        workArea,
        config.window.edgeMarginPx,
      );

      setWindowPositionSafe(mainWindow, next.x, next.y, currentWidth);
      return next;
    },
  );

  ipcMain.handle(
    'companion:step-walk',
    (_event, payload: { deltaX: number }) => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        return { x: 0, y: 0, hitEdge: null };
      }

      const bounds = mainWindow.getBounds();
      const workArea = getActiveWorkArea(mainWindow);
      const currentWidth = getCurrentWindowWidth();
      const next = stepHorizontalPosition(
        { x: bounds.x, y: bounds.y },
        payload.deltaX,
        currentWidth,
        config.window.height,
        workArea,
        config.window.edgeMarginPx,
      );

      setWindowPositionSafe(mainWindow, next.x, next.y, currentWidth);
      return next;
    },
  );

  ipcMain.handle('companion:set-always-on-top', (_event, enabled: boolean) => {
    rendererState.alwaysOnTop = Boolean(enabled);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setAlwaysOnTop(rendererState.alwaysOnTop, 'screen-saver');
    }
    updateTrayMenu();
    return rendererState.alwaysOnTop;
  });

  ipcMain.handle('companion:reset-position', () => resetWindowPosition());

  ipcMain.on('companion:hide', () => hideWindow());

  ipcMain.on('companion:quit', () => {
    app.quit();
  });

  ipcMain.on(
    'companion:sync-state',
    (_event, state: { isWalking: boolean; alwaysOnTop: boolean }) => {
      rendererState = {
        isWalking: Boolean(state.isWalking),
        alwaysOnTop: Boolean(state.alwaysOnTop),
      };
      updateTrayMenu();
    },
  );

  // --- Phase 2: VRM Character & Settings IPC ---
  ipcMain.handle('character:get-settings', () => {
    return loadCharacterSettings(getCharacterDataDir());
  });

  ipcMain.handle('character:update-settings', (_event, patch: CharacterSettingsPatch) => {
    return updateCharacterSettings(getCharacterDataDir(), patch ?? {});
  });

  ipcMain.handle('character:import-vrm', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { canceled: true };
    }

    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Import VRM 3D Character Model',
      properties: ['openFile'],
      filters: [{ name: 'VRM Humanoid Models', extensions: ['vrm'] }],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true };
    }

    try {
      const importedResult = importVrmFile(getCharacterDataDir(), result.filePaths[0]);
      return {
        canceled: false,
        settings: importedResult.settings,
        imported: importedResult.imported,
      };
    } catch (error) {
      return {
        canceled: false,
        error: error instanceof Error ? error.message : 'Failed to import VRM model.',
      };
    }
  });

  ipcMain.handle('character:read-model', (_event, characterId: string) => {
    const buffer = readVrmFileBytes(getCharacterDataDir(), characterId);
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  });

  ipcMain.handle('character:remove-model', (_event, characterId: string) => {
    return removeImportedCharacter(getCharacterDataDir(), characterId);
  });

  ipcMain.on('companion:smoke-test-status', (_event, result: { ok: boolean; detail: string }) => {
    if (!smokeTestVrmPath) return;
    if (result.ok) {
      console.log(`[VRM_SMOKE_OK] ${result.detail}`);
      setTimeout(() => app.quit(), 250);
    } else {
      console.error(`[VRM_SMOKE_FAIL] ${result.detail}`);
      app.exit(1);
    }
  });

  // --- Phase 3: Local AI Brain, Personality & Memory IPC ---
  ipcMain.on('companion:open-chat', () => {
    openChatWindow();
  });

  ipcMain.handle('ai:health', async () => {
    const activeProvider = await resolveActiveProviderId();
    return aiClient.requestJson(
      'GET',
      '/api/health',
      undefined,
      8000,
      buildProviderKeyHeaders(activeProvider),
    );
  });
  ipcMain.handle('ai:get-settings', async () => {
    const res = await aiClient.requestJson<{ provider?: { provider?: string } }>('GET', '/api/settings');
    if (res.ok && res.data?.provider?.provider) {
      cachedActiveProvider = res.data.provider.provider;
    }
    return res;
  });
  ipcMain.handle('ai:update-settings', async (_event, patch: unknown) => {
    const res = await aiClient.requestJson<{ provider?: { provider?: string } }>('PATCH', '/api/settings', patch);
    if (res.ok && res.data?.provider?.provider) {
      cachedActiveProvider = res.data.provider.provider;
    }
    return res;
  });

  // --- Phase 3.6: Secure BYOK Credential & Provider Test/Models IPC ---
  ipcMain.handle('credentials:get-status', () => {
    if (!credentialStore) {
      return {
        encryptionAvailable: false,
        stored: { openai: false, gemini: false, anthropic: false, openai_compatible: false },
      };
    }
    return credentialStore.getStatus();
  });

  ipcMain.handle(
    'credentials:set-key',
    (_event, payload: { provider: CredentialProviderId; apiKey: string }) => {
      if (!credentialStore) {
        return { ok: false, error: 'Credential store not initialized.' };
      }
      if (!payload || !isCredentialProviderId(payload.provider)) {
        return { ok: false, error: 'Unsupported credential provider.' };
      }
      try {
        const status = credentialStore.setKey(payload.provider, String(payload.apiKey ?? ''));
        return { ok: true, status };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Failed to store credential securely.',
        };
      }
    },
  );

  ipcMain.handle('credentials:delete-key', (_event, provider: CredentialProviderId) => {
    if (!credentialStore || !isCredentialProviderId(provider)) {
      return { ok: false, error: 'Unsupported credential provider.' };
    }
    const status = credentialStore.deleteKey(provider);
    return { ok: true, status };
  });

  ipcMain.handle(
    'ai:test-provider',
    (
      _event,
      payload: { provider: string; model?: string; base_url?: string; apiKeyOverride?: string },
    ) => {
      const headers = buildProviderKeyHeaders(payload.provider, payload.apiKeyOverride);
      return aiClient.requestJson(
        'POST',
        '/api/providers/test',
        {
          provider: payload.provider,
          model: payload.model,
          base_url: payload.base_url,
        },
        12000,
        headers,
      );
    },
  );

  ipcMain.handle(
    'ai:fetch-provider-models',
    (_event, payload: { provider: string; model?: string; base_url?: string }) => {
      const headers = buildProviderKeyHeaders(payload.provider);
      return aiClient.requestJson(
        'POST',
        '/api/providers/models',
        {
          provider: payload.provider,
          model: payload.model,
          base_url: payload.base_url,
        },
        12000,
        headers,
      );
    },
  );
  ipcMain.handle('ai:get-emotion', () => aiClient.requestJson('GET', '/api/emotion'));

  ipcMain.handle('ai:list-conversations', () => aiClient.requestJson('GET', '/api/conversations'));
  ipcMain.handle('ai:create-conversation', (_event, title?: string) =>
    aiClient.requestJson('POST', '/api/conversations', {
      title: typeof title === 'string' && title.trim() ? title.trim() : 'New Conversation',
    }),
  );
  ipcMain.handle('ai:get-conversation', (_event, conversationId: string) =>
    aiClient.requestJson('GET', `/api/conversations/${encodeURIComponent(String(conversationId))}`),
  );
  ipcMain.handle('ai:clear-conversation', (_event, conversationId: string) =>
    aiClient.requestJson(
      'POST',
      `/api/conversations/${encodeURIComponent(String(conversationId))}/clear`,
    ),
  );
  ipcMain.handle('ai:delete-conversation', (_event, conversationId: string) =>
    aiClient.requestJson(
      'DELETE',
      `/api/conversations/${encodeURIComponent(String(conversationId))}`,
    ),
  );

  ipcMain.handle('ai:list-memories', () => aiClient.requestJson('GET', '/api/memories'));
  ipcMain.handle(
    'ai:add-memory',
    (
      _event,
      payload: { category: string; content: string; source_conversation_id?: string | null },
    ) => aiClient.requestJson('POST', '/api/memories', payload),
  );
  ipcMain.handle('ai:delete-memory', (_event, memoryId: number) =>
    aiClient.requestJson('DELETE', `/api/memories/${encodeURIComponent(String(memoryId))}`),
  );
  ipcMain.handle('ai:clear-memories', () => aiClient.requestJson('DELETE', '/api/memories'));
  ipcMain.handle('ai:set-memory-enabled', (_event, enabled: boolean) =>
    aiClient.requestJson('PATCH', '/api/memories/settings', { memory_enabled: Boolean(enabled) }),
  );

  ipcMain.handle(
    'ai:desktop-react',
    async (
      _event,
      payload: {
        trigger: 'click' | 'rapid_poke' | 'greeting' | 'return_from_hide';
        click_count?: number;
      },
    ) => {
      const headers = buildProviderKeyHeaders(cachedActiveProvider);
      return aiClient.requestJson('POST', '/api/react', payload, 6500, headers);
    },
  );

  ipcMain.on('ai:cancel-stream', () => {
    if (activeStreamAbort) {
      activeStreamAbort.abort();
      activeStreamAbort = null;
    }
    sendCompanionAiEvent({ type: 'idle' });
  });

  ipcMain.on(
    'ai:start-stream',
    (
      event,
      payload: { streamId: string; conversation_id?: string | null; message: string },
    ) => {
      if (activeStreamAbort) {
        activeStreamAbort.abort();
      }
      const abortController = new AbortController();
      activeStreamAbort = abortController;

      const sender = event.sender;
      let startedTalking = false;

      // Immediately put desktop Aira into THINKING state
      sendCompanionAiEvent({ type: 'thinking' });

      const sendStreamEvent = (
        type: 'meta' | 'token' | 'done' | 'error',
        data: Record<string, unknown>,
      ) => {
        if (!sender.isDestroyed()) {
          sender.send('ai:stream-event', {
            streamId: payload.streamId,
            type,
            payload: data,
          });
        }
      };

      void (async () => {
        const activeProvider = await resolveActiveProviderId();
        const headers = buildProviderKeyHeaders(activeProvider);

        // Include strictly metadata-only desktop context when user has opted into Context Awareness
        let desktopContext: {
          active_app?: string | null;
          app_category?: string | null;
          duration_minutes?: number | null;
          idle_state?: string;
          is_fullscreen?: boolean;
        } | null = null;
        if (contextManager) {
          let ctxOv = contextManager.getOverview();
          if (ctxOv.monitoringActive && ctxOv.settings.foregroundAppDetection && !ctxOv.currentApp) {
            ctxOv = await contextManager.tick();
          }
          if (ctxOv.monitoringActive) {
            desktopContext = {
              active_app: ctxOv.currentApp?.displayName ?? null,
              app_category: ctxOv.currentApp?.category ?? null,
              duration_minutes: ctxOv.currentApp
                ? Math.max(0, Math.round(ctxOv.currentApp.durationSeconds / 60))
                : null,
              idle_state: ctxOv.idleState,
              is_fullscreen: ctxOv.isFullscreen,
            };
          }
        }

        await aiClient.streamChat(
          {
            conversation_id: payload.conversation_id ?? null,
            message: String(payload.message ?? ''),
            desktop_context: desktopContext,
          },
          {
            onMeta: (meta) => {
              sendStreamEvent('meta', meta);
            },
            onToken: (text) => {
              if (!startedTalking && text.trim()) {
                startedTalking = true;
                sendCompanionAiEvent({ type: 'talking' });
              }
              sendStreamEvent('token', { text });
            },
            onDone: (doneData) => {
              sendStreamEvent('done', doneData);
              sendCompanionAiEvent({
                type: 'reply',
                bubbleText: String(doneData.bubble_text ?? ''),
                emotion: String(doneData.emotion ?? 'neutral'),
                companionState: String(doneData.companion_state ?? 'IDLE'),
                companionExpression: String(doneData.companion_expression ?? 'neutral'),
              });
            },
            onError: (errData) => {
              sendStreamEvent('error', {
                detail: errData.detail,
                error_code: errData.error_code,
                can_fallback_to_local: Boolean(errData.can_fallback_to_local),
              });
              sendCompanionAiEvent({ type: 'idle' });
            },
          },
          abortController.signal,
          headers,
        );
      })().finally(() => {
        if (activeStreamAbort === abortController) {
          activeStreamAbort = null;
        }
      });
    },
  );
  // --- Self-Contained AI Runtime & Model Manager IPC ---
  ipcMain.handle('runtime:get-overview', () => {
    const userDir = getRuntimeUserDataDir();
    const hardware = detectHardware(getModelsDirectory(userDir));
    const recommendation = recommendModelForHardware(hardware, MODEL_CATALOG);
    const runtimeConfig = loadRuntimeConfig(userDir);
    const models = listModelsWithStatus(userDir);
    const status = runtimeManager
      ? runtimeManager.getStatus()
      : {
          backendStatus: 'stopped' as const,
          backendDetail: 'Not initialized',
          llamaStatus: 'stopped' as const,
          llamaDetail: 'Not initialized',
          llamaModelId: null,
          llamaModelName: null,
          llamaPort: 8766,
          backendPort: 8765,
          llamaBinaryAvailable: false,
          backendBundled: false,
        };

    return { hardware, recommendation, config: runtimeConfig, status, models };
  });

  ipcMain.handle('runtime:start-engine', async () => {
    if (!runtimeManager) {
      return { ok: false, status: null };
    }
    const ok = await runtimeManager.startLlamaServer();
    return { ok, status: runtimeManager.getStatus() };
  });

  ipcMain.handle('runtime:stop-engine', () => {
    if (!runtimeManager) {
      return { ok: false, status: null };
    }
    runtimeManager.stopLlamaServer();
    return { ok: true, status: runtimeManager.getStatus() };
  });

  ipcMain.handle('runtime:restart-backend', async () => {
    if (!runtimeManager) {
      return { ok: false, status: null };
    }
    const ok = await runtimeManager.startBackend();
    return { ok, status: runtimeManager.getStatus() };
  });

  ipcMain.handle('runtime:select-model', async (_event, modelId: string) => {
    const userDir = getRuntimeUserDataDir();
    const installed = listModelsWithStatus(userDir).find((m) => m.id === modelId && m.installed);
    if (!installed) {
      return {
        ok: false,
        status: runtimeManager?.getStatus(),
        error: 'Model is not downloaded yet.',
      };
    }

    saveRuntimeConfig(userDir, { activeModelId: modelId, setupCompleted: true });
    if (!runtimeManager) {
      return { ok: true, status: null };
    }
    const ok = await runtimeManager.startLlamaServer();
    return { ok, status: runtimeManager.getStatus() };
  });

  ipcMain.handle('runtime:download-model', async (event, modelId: string) => {
    if (activeDownloadAbort) {
      return { ok: false, error: 'Another model download is already in progress.' };
    }

    const userDir = getRuntimeUserDataDir();
    const abortController = new AbortController();
    activeDownloadAbort = abortController;
    const sender = event.sender;

    try {
      const result = await downloadCatalogModel(
        userDir,
        modelId,
        (progress) => {
          if (!sender.isDestroyed()) {
            sender.send('runtime:download-progress', progress);
          }
        },
        abortController.signal,
      );

      if (result.ok && runtimeManager) {
        await runtimeManager.startLlamaServer();
      }
      return result;
    } finally {
      if (activeDownloadAbort === abortController) {
        activeDownloadAbort = null;
      }
    }
  });

  ipcMain.on('runtime:cancel-download', () => {
    if (activeDownloadAbort) {
      activeDownloadAbort.abort();
      activeDownloadAbort = null;
    }
  });

  ipcMain.handle('runtime:delete-model', (_event, modelId: string) => {
    const userDir = getRuntimeUserDataDir();
    const currentStatus = runtimeManager?.getStatus();
    if (currentStatus?.llamaModelId === modelId) {
      runtimeManager?.stopLlamaServer();
    }
    const result = deleteInstalledModel(userDir, modelId);
    return {
      deleted: result.deleted,
      status: runtimeManager?.getStatus(),
    };
  });

  ipcMain.handle('runtime:update-config', (_event, patch: RuntimeConfigPatch) => {
    const userDir = getRuntimeUserDataDir();
    const updated = saveRuntimeConfig(userDir, patch ?? {});
    if (patch && typeof patch.launchAtStartup === 'boolean') {
      applyLaunchAtStartupSetting(patch.launchAtStartup);
    }
    return updated;
  });

  ipcMain.handle('runtime:test-conversation', async () => {
    const startedAt = Date.now();
    const res = await aiClient.requestJson<{ reply: string }>(
      'POST',
      '/api/chat',
      {
        message: 'Say a short friendly hello in one sentence to confirm your built-in AI engine is working!',
      },
      60000,
    );

    const latencyMs = Date.now() - startedAt;
    if (!res.ok || !res.data) {
      return {
        ok: false,
        latencyMs,
        error: res.error ?? 'Test conversation failed.',
      };
    }

    const reply = res.data.reply || '';
    const approxTokens = Math.max(1, Math.round(reply.length / 4));
    const estimatedTokensPerSec = Number((approxTokens / Math.max(0.1, latencyMs / 1000)).toFixed(1));

    return {
      ok: true,
      reply,
      latencyMs,
      estimatedTokensPerSec,
    };
  });

  // --- Phase 5: Safe Windows Desktop Automation IPC ---
  ipcMain.handle('automation:get-overview', (_event, refreshApps?: boolean) => {
    if (!automationManager) {
      throw new Error('Automation manager is not initialized.');
    }
    return automationManager.getOverview(Boolean(refreshApps));
  });

  ipcMain.handle('automation:update-permissions', (_event, patch: AutomationPermissionsPatch) => {
    if (!automationManager) {
      throw new Error('Automation manager is not initialized.');
    }
    return automationManager.savePermissions(patch ?? {});
  });

  ipcMain.handle(
    'automation:execute',
    async (
      _event,
      payload: { request: AutomationToolRequest; source?: 'chat' | 'ui' },
    ) => {
      if (!automationManager) {
        return {
          ok: false,
          status: 'failed',
          action: payload?.request?.action ?? 'open_application',
          summary: 'Automation unavailable',
          detail: 'Automation manager is not initialized.',
        };
      }
      const result = await automationManager.requestAction(payload?.request);
      sendAutomationFeedbackToCompanion(result, payload?.source ?? 'chat');
      return result;
    },
  );

  ipcMain.handle(
    'automation:execute-plan',
    async (
      _event,
      payload: {
        conversationId?: string | null;
        intent: string;
        steps: AutomationToolRequest[];
      },
    ): Promise<ActionPlanExecutionResult> => {
      if (!automationManager) {
        return {
          planId: 'plan_unavailable',
          intent: payload?.intent ?? 'multi_step',
          ok: false,
          status: 'stopped_on_error',
          summary: 'Automation manager is not initialized.',
          steps: [],
          remainingStepsCount: 0,
        };
      }
      const planResult = await automationManager.executeActionPlan({
        intent: payload?.intent ?? 'multi_step',
        steps: Array.isArray(payload?.steps) ? payload.steps : [],
      });
      await reportPlanFeedbackToBackend(payload?.conversationId, planResult);

      const lastStep = planResult.steps[planResult.steps.length - 1];
      if (lastStep) {
        sendAutomationFeedbackToCompanion(lastStep.result, 'chat');
      }
      return planResult;
    },
  );

  ipcMain.handle(
    'automation:confirm-plan-step',
    async (
      _event,
      payload: { conversationId?: string | null; pendingId: string },
    ): Promise<ActionPlanExecutionResult> => {
      if (!automationManager) {
        return {
          planId: 'plan_unavailable',
          intent: 'confirm',
          ok: false,
          status: 'stopped_on_error',
          summary: 'Automation manager is not initialized.',
          steps: [],
          remainingStepsCount: 0,
        };
      }
      const planResult = await automationManager.confirmPendingPlanStep(String(payload?.pendingId ?? ''));
      await reportPlanFeedbackToBackend(payload?.conversationId, planResult);

      const lastStep = planResult.steps[planResult.steps.length - 1];
      if (lastStep) {
        sendAutomationFeedbackToCompanion(lastStep.result, 'confirm');
      }
      return planResult;
    },
  );

  ipcMain.handle(
    'automation:cancel-plan-step',
    async (
      _event,
      payload: { conversationId?: string | null; pendingId: string },
    ): Promise<ActionPlanExecutionResult> => {
      if (!automationManager) {
        return {
          planId: 'plan_unavailable',
          intent: 'cancelled',
          ok: false,
          status: 'cancelled',
          summary: 'Action cancelled.',
          steps: [],
          remainingStepsCount: 0,
        };
      }
      const planResult = automationManager.cancelPendingPlanStep(String(payload?.pendingId ?? ''));
      await reportPlanFeedbackToBackend(payload?.conversationId, planResult);
      return planResult;
    },
  );

  ipcMain.handle('automation:confirm', async (_event, pendingId: string) => {
    if (!automationManager) {
      return {
        ok: false,
        status: 'failed',
        action: 'open_application',
        summary: 'Automation unavailable',
        detail: 'Automation manager is not initialized.',
      };
    }
    const result = await automationManager.confirmPendingAction(String(pendingId));
    sendAutomationFeedbackToCompanion(result, 'confirm');
    return result;
  });

  ipcMain.handle('automation:cancel', (_event, pendingId: string) => {
    if (!automationManager) return { cancelled: false };
    return automationManager.cancelPendingAction(String(pendingId));
  });

  ipcMain.handle('automation:stop-all', () => {
    if (!automationManager) return { cancelledCount: 0 };
    return automationManager.stopAllActions();
  });

  ipcMain.handle('automation:clear-log', () => {
    automationManager?.clearActionLog();
    return { cleared: true };
  });

  ipcMain.handle('automation:pick-custom-app', async () => {
    if (!automationManager) {
      return { canceled: true, error: 'Automation manager is not initialized.' };
    }
    const owner = chatWindow && !chatWindow.isDestroyed() ? chatWindow : mainWindow;
    const dialogOptions: Electron.OpenDialogOptions = {
      title: 'Select Application to Allow Aira to Launch',
      properties: ['openFile'],
      filters: [{ name: 'Windows Applications & Shortcuts', extensions: ['exe', 'lnk'] }],
    };
    const result = owner
      ? await dialog.showOpenDialog(owner, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);

    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true };
    }
    try {
      const selectedPath = result.filePaths[0];
      const displayName = path.basename(selectedPath, path.extname(selectedPath));
      automationManager.addCustomApp(displayName, selectedPath);
      return { canceled: false, overview: automationManager.getOverview(true) };
    } catch (error) {
      return {
        canceled: false,
        error: error instanceof Error ? error.message : 'Failed to add custom application.',
      };
    }
  });

  ipcMain.handle('automation:remove-custom-app', (_event, appId: string) => {
    if (!automationManager) {
      throw new Error('Automation manager is not initialized.');
    }
    automationManager.removeCustomApp(String(appId));
    return automationManager.getOverview(true);
  });

  ipcMain.handle('automation:pick-approved-dir', async () => {
    if (!automationManager) {
      return { canceled: true, error: 'Automation manager is not initialized.' };
    }
    const owner = chatWindow && !chatWindow.isDestroyed() ? chatWindow : mainWindow;
    const dialogOptions: Electron.OpenDialogOptions = {
      title: 'Select Approved Folder for Aira File Actions',
      properties: ['openDirectory'],
    };
    const result = owner
      ? await dialog.showOpenDialog(owner, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);

    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true };
    }
    try {
      automationManager.addApprovedDirectory(result.filePaths[0]);
      return { canceled: false, overview: automationManager.getOverview(false) };
    } catch (error) {
      return {
        canceled: false,
        error: error instanceof Error ? error.message : 'Failed to add approved folder.',
      };
    }
  });

  ipcMain.handle('automation:remove-approved-dir', (_event, dirPath: string) => {
    if (!automationManager) {
      throw new Error('Automation manager is not initialized.');
    }
    automationManager.removeApprovedDirectory(String(dirPath));
    return automationManager.getOverview(false);
  });

  // --- Phase 6: Situational Awareness & Proactive Companion IPC ---
  ipcMain.handle('context:get-overview', () => {
    if (!contextManager) {
      throw new Error('Context awareness manager is not initialized.');
    }
    return contextManager.getOverview();
  });

  ipcMain.handle('context:update-settings', (_event, patch: ContextAwarenessSettingsPatch) => {
    if (!contextManager) {
      throw new Error('Context awareness manager is not initialized.');
    }
    const overview = contextManager.saveSettings(patch ?? {});
    updateTrayMenu();
    return overview;
  });

  ipcMain.handle('context:clear-history', () => {
    if (!contextManager) {
      throw new Error('Context awareness manager is not initialized.');
    }
    return contextManager.clearHistory();
  });

  ipcMain.handle('context:dismiss-proactive', () => {
    if (!contextManager) {
      throw new Error('Context awareness manager is not initialized.');
    }
    return contextManager.recordProactiveDismissed();
  });

  ipcMain.handle('context:poll-now', () => {
    if (!contextManager) {
      throw new Error('Context awareness manager is not initialized.');
    }
    return contextManager.tick();
  });
}

app.whenReady().then(() => {
  config = loadAppConfig();
  aiClient = new LocalAiBackendClient(config.backend.url);

  const projectRoot = path.resolve(__dirname, '..');
  const runtimeUserDataDir = getRuntimeUserDataDir();

  credentialStore = new SecureCredentialStore(runtimeUserDataDir, safeStorage);

  const safePath = (name: Parameters<typeof app.getPath>[0], fallback: string): string => {
    try {
      return app.getPath(name);
    } catch {
      return fallback;
    }
  };
  const homeDir = safePath('home', os.homedir());
  automationManager = new SafeAutomationManager({
    dataDir: runtimeUserDataDir,
    knownFolders: {
      home: homeDir,
      desktop: safePath('desktop', path.join(homeDir, 'Desktop')),
      documents: safePath('documents', path.join(homeDir, 'Documents')),
      downloads: safePath('downloads', path.join(homeDir, 'Downloads')),
      pictures: safePath('pictures', path.join(homeDir, 'Pictures')),
      music: safePath('music', path.join(homeDir, 'Music')),
      videos: safePath('videos', path.join(homeDir, 'Videos')),
    },
    executor: createWindowsOsExecutor(),
  });

  contextManager = new ContextAwarenessManager({
    dataDir: runtimeUserDataDir,
    getIdleSeconds: () => {
      try {
        return powerMonitor.getSystemIdleTime();
      } catch {
        return 0;
      }
    },
    isChatActive: () =>
      Boolean(
        activeStreamAbort ||
          (chatWindow && !chatWindow.isDestroyed() && chatWindow.isFocused()),
      ),
    onOverviewChanged: (overview) => broadcastContextOverview(overview),
    onPresenceReaction: (reaction) => handleContextPresenceReaction(reaction),
    onProactiveCandidate: (ev, settings) => {
      void handleProactiveContextCandidate(ev, settings);
    },
  });

  if (!isSmokeTest && !smokeTestVrmPath) {
    contextManager.startIfOptedIn();
  }

  runtimeManager = new EmbeddedRuntimeManager({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    projectRoot,
    userDataDir: runtimeUserDataDir,
    onStatusChange: (status) => broadcastRuntimeStatus(status),
  });

  // Apply persisted Windows startup preference in packaged builds
  const savedRuntimeCfg = loadRuntimeConfig(runtimeUserDataDir);
  applyLaunchAtStartupSetting(savedRuntimeCfg.launchAtStartup);

  // Auto-start managed local backend & embedded llama.cpp engine (skipped during fast UI smoke tests)
  if (!isSmokeTest && !smokeTestVrmPath) {
    void runtimeManager.startAll();
  }

  // If running a VRM smoke test, isolate character storage in a temp folder and pre-import the VRM
  if (smokeTestVrmPath) {
    try {
      smokeTempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aira-vrm-smoke-'));
      importVrmFile(smokeTempDataDir, smokeTestVrmPath);
    } catch (error) {
      console.error(
        `[VRM_SMOKE_FAIL] Could not stage VRM file: ${error instanceof Error ? error.message : String(error)}`,
      );
      app.exit(1);
      return;
    }
  }

  registerIpcHandlers();
  mainWindow = createCompanionWindow();
  createSystemTray();

  if (!isSmokeTest && !smokeTestVrmPath && config.shortcuts.toggleVisibility) {
    try {
      globalShortcut.register(config.shortcuts.toggleVisibility, () => {
        toggleVisibility();
      });
    } catch (error) {
      console.warn('Could not register visibility shortcut:', error);
    }
  }

  screen.on('display-metrics-changed', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const bounds = mainWindow.getBounds();
    const workArea = getActiveWorkArea(mainWindow);
    const currentWidth = getCurrentWindowWidth();
    const clamped = clampPositionToWorkArea(
      bounds.x,
      bounds.y,
      currentWidth,
      config.window.height,
      workArea,
      config.window.edgeMarginPx,
    );
    setWindowPositionSafe(mainWindow, clamped.x, clamped.y, currentWidth);
  });
});

app.on('before-quit', () => {
  if (activeDownloadAbort) {
    activeDownloadAbort.abort();
    activeDownloadAbort = null;
  }
  if (activeStreamAbort) {
    activeStreamAbort.abort();
    activeStreamAbort = null;
  }
  contextManager?.shutdown();
  automationManager?.stopAllActions();
  runtimeManager?.shutdownAll();
});

app.on('will-quit', () => {
  contextManager?.shutdown();
  runtimeManager?.shutdownAll();
  globalShortcut.unregisterAll();
  if (tray) {
    tray.destroy();
    tray = null;
  }
  if (smokeTempDataDir && fs.existsSync(smokeTempDataDir)) {
    try {
      fs.rmSync(smokeTempDataDir, { recursive: true, force: true });
    } catch {
      // Ignore temp cleanup errors
    }
  }
});

app.on('window-all-closed', () => {
  app.quit();
});
