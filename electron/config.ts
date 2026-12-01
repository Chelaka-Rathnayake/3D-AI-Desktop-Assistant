import fs from 'node:fs';
import path from 'node:path';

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
  backend: {
    url: string;
  };
}

export const DEFAULT_APP_CONFIG: AppConfig = {
  appName: 'Aira',
  appSubtitle: 'Desktop Companion',
  window: {
    width: 280,
    height: 370,
    alwaysOnTop: true,
    edgeMarginPx: 8,
  },
  movement: {
    walkSpeedPxPerSec: 72,
    tickIntervalMs: 33,
    defaultAutonomousWalk: false,
  },
  shortcuts: {
    toggleVisibility: 'CommandOrControl+Shift+H',
  },
  performance: {
    targetFps: 30,
    reducedMotionDefault: false,
  },
  backend: {
    url: 'http://127.0.0.1:8765',
  },
};

export function loadAppConfig(baseDir: string = path.resolve(__dirname, '..')): AppConfig {
  const configPath = path.join(baseDir, 'config', 'app.config.json');

  try {
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AppConfig>;

    return {
      appName: typeof parsed.appName === 'string' && parsed.appName.trim() ? parsed.appName.trim() : DEFAULT_APP_CONFIG.appName,
      appSubtitle:
        typeof parsed.appSubtitle === 'string' && parsed.appSubtitle.trim()
          ? parsed.appSubtitle.trim()
          : DEFAULT_APP_CONFIG.appSubtitle,
      window: {
        width: Number.isFinite(parsed.window?.width) ? Math.max(200, Number(parsed.window?.width)) : DEFAULT_APP_CONFIG.window.width,
        height: Number.isFinite(parsed.window?.height) ? Math.max(240, Number(parsed.window?.height)) : DEFAULT_APP_CONFIG.window.height,
        alwaysOnTop:
          typeof parsed.window?.alwaysOnTop === 'boolean'
            ? parsed.window.alwaysOnTop
            : DEFAULT_APP_CONFIG.window.alwaysOnTop,
        edgeMarginPx: Number.isFinite(parsed.window?.edgeMarginPx)
          ? Math.max(0, Number(parsed.window?.edgeMarginPx))
          : DEFAULT_APP_CONFIG.window.edgeMarginPx,
      },
      movement: {
        walkSpeedPxPerSec: Number.isFinite(parsed.movement?.walkSpeedPxPerSec)
          ? Math.max(15, Number(parsed.movement?.walkSpeedPxPerSec))
          : DEFAULT_APP_CONFIG.movement.walkSpeedPxPerSec,
        tickIntervalMs: Number.isFinite(parsed.movement?.tickIntervalMs)
          ? Math.max(16, Number(parsed.movement?.tickIntervalMs))
          : DEFAULT_APP_CONFIG.movement.tickIntervalMs,
        defaultAutonomousWalk:
          typeof parsed.movement?.defaultAutonomousWalk === 'boolean'
            ? parsed.movement.defaultAutonomousWalk
            : DEFAULT_APP_CONFIG.movement.defaultAutonomousWalk,
      },
      shortcuts: {
        toggleVisibility:
          typeof parsed.shortcuts?.toggleVisibility === 'string' && parsed.shortcuts.toggleVisibility.trim()
            ? parsed.shortcuts.toggleVisibility.trim()
            : DEFAULT_APP_CONFIG.shortcuts.toggleVisibility,
      },
      performance: {
        targetFps: Number.isFinite(parsed.performance?.targetFps)
          ? Math.min(60, Math.max(15, Number(parsed.performance?.targetFps)))
          : DEFAULT_APP_CONFIG.performance.targetFps,
        reducedMotionDefault:
          typeof parsed.performance?.reducedMotionDefault === 'boolean'
            ? parsed.performance.reducedMotionDefault
            : DEFAULT_APP_CONFIG.performance.reducedMotionDefault,
      },
      backend: {
        url:
          typeof parsed.backend?.url === 'string' && parsed.backend.url.trim().startsWith('http')
            ? parsed.backend.url.trim()
            : DEFAULT_APP_CONFIG.backend.url,
      },
    };
  } catch {
    return DEFAULT_APP_CONFIG;
  }
}
