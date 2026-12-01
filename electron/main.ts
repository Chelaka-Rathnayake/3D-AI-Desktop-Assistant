import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  Tray,
} from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
import { AppConfig, loadAppConfig } from './config';
import { createTrayIconPngBuffer } from './trayIcon';

const isSmokeTest =
  process.argv.includes('--smoke-test') || process.env.ELECTRON_SMOKE_TEST === '1';

const smokeTestVrmArg = process.argv.find((arg) => arg.startsWith('--smoke-test-vrm='));
const smokeTestVrmPath = smokeTestVrmArg
  ? smokeTestVrmArg.slice('--smoke-test-vrm='.length)
  : process.env.ELECTRON_SMOKE_TEST_VRM || null;

const SETTINGS_PANEL_EXTRA_WIDTH = 304;

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let config: AppConfig = loadAppConfig();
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
}

app.whenReady().then(() => {
  config = loadAppConfig();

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

app.on('will-quit', () => {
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
