import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import type { AppConfig } from './config';

const CHAT_WIDTH = 510;
const CHAT_HEIGHT = 650;

export function createOrFocusChatWindow(
  existing: BrowserWindow | null,
  companionWindow: BrowserWindow | null,
  config: AppConfig,
  onClosed: () => void,
): BrowserWindow {
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) {
      existing.restore();
    }
    existing.show();
    existing.focus();
    return existing;
  }

  // Position chat window cleanly beside Aira without covering her on desktop
  const display = companionWindow && !companionWindow.isDestroyed()
    ? screen.getDisplayMatching(companionWindow.getBounds())
    : screen.getPrimaryDisplay();
  const workArea = display.workArea;

  let x = Math.round(workArea.x + (workArea.width - CHAT_WIDTH) / 2);
  let y = Math.round(workArea.y + Math.max(24, (workArea.height - CHAT_HEIGHT) / 2));

  if (companionWindow && !companionWindow.isDestroyed()) {
    const compBounds = companionWindow.getBounds();
    const candidateLeft = compBounds.x - CHAT_WIDTH - 16;
    const candidateRight = compBounds.x + compBounds.width + 16;

    if (candidateLeft >= workArea.x + 12) {
      x = candidateLeft;
    } else if (candidateRight + CHAT_WIDTH <= workArea.x + workArea.width - 12) {
      x = candidateRight;
    }
    y = Math.round(
      Math.min(
        workArea.y + workArea.height - CHAT_HEIGHT - 16,
        Math.max(workArea.y + 16, compBounds.y + compBounds.height - CHAT_HEIGHT),
      ),
    );
  }

  const chatWin = new BrowserWindow({
    width: CHAT_WIDTH,
    height: CHAT_HEIGHT,
    minWidth: 420,
    minHeight: 500,
    x,
    y,
    backgroundColor: '#0b1020',
    autoHideMenuBar: true,
    title: `${config.appName} — Chat & Brain`,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  chatWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void chatWin.loadURL(`${devServerUrl}#chat`);
  } else {
    void chatWin.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), {
      hash: 'chat',
    });
  }

  chatWin.on('closed', onClosed);
  return chatWin;
}
