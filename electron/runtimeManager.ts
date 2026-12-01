import { ChildProcess, execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getActiveModelFilePath, loadRuntimeConfig } from './modelManager';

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

export interface RuntimeManagerOptions {
  isPackaged: boolean;
  resourcesPath: string;
  projectRoot: string;
  userDataDir: string;
  backendPort?: number;
  llamaPort?: number;
  onStatusChange?: (status: RuntimeStatusSnapshot) => void;
}

const MAX_AUTO_RESTARTS = 3;

function killProcessTree(proc: ChildProcess | null): void {
  if (!proc || proc.killed || !proc.pid) return;

  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    try {
      proc.kill('SIGKILL');
    } catch {
      // Process already exited
    }
  }
}

async function probeHttpOk(url: string, timeoutMs: number = 1800): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export class EmbeddedRuntimeManager {
  private readonly opts: Required<Omit<RuntimeManagerOptions, 'onStatusChange'>> & {
    onStatusChange?: (status: RuntimeStatusSnapshot) => void;
  };

  private backendProc: ChildProcess | null = null;
  private llamaProc: ChildProcess | null = null;

  private backendRestarts = 0;
  private llamaRestarts = 0;

  private backendWantRunning = false;
  private llamaWantRunning = false;
  private isShuttingDown = false;

  private healthTimer: NodeJS.Timeout | null = null;
  private backendRestartTimer: NodeJS.Timeout | null = null;
  private llamaRestartTimer: NodeJS.Timeout | null = null;

  private status: RuntimeStatusSnapshot;

  constructor(options: RuntimeManagerOptions) {
    this.opts = {
      backendPort: 8765,
      llamaPort: 8766,
      ...options,
    };

    this.status = {
      backendStatus: 'stopped',
      backendDetail: 'Not started',
      llamaStatus: 'stopped',
      llamaDetail: 'Not started',
      llamaModelId: null,
      llamaModelName: null,
      llamaPort: this.opts.llamaPort,
      backendPort: this.opts.backendPort,
      llamaBinaryAvailable: Boolean(this.resolveLlamaBinaryPath()),
      backendBundled: Boolean(this.resolveBundledBackendExePath()),
    };
  }

  getStatus(): RuntimeStatusSnapshot {
    return {
      ...this.status,
      llamaBinaryAvailable: Boolean(this.resolveLlamaBinaryPath()),
      backendBundled: Boolean(this.resolveBundledBackendExePath()),
    };
  }

  private emitStatus(patch: Partial<RuntimeStatusSnapshot>): void {
    this.status = {
      ...this.status,
      ...patch,
      llamaBinaryAvailable: Boolean(this.resolveLlamaBinaryPath()),
      backendBundled: Boolean(this.resolveBundledBackendExePath()),
    };
    this.opts.onStatusChange?.(this.getStatus());
  }

  resolveLlamaBinaryPath(): string | null {
    const candidates = this.opts.isPackaged
      ? [path.join(this.opts.resourcesPath, 'runtime', 'llama-server.exe')]
      : [
          path.join(this.opts.projectRoot, 'build-resources', 'runtime', 'llama-server.exe'),
          path.join(this.opts.resourcesPath, 'runtime', 'llama-server.exe'),
        ];

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  resolveBundledBackendExePath(): string | null {
    const candidates = this.opts.isPackaged
      ? [path.join(this.opts.resourcesPath, 'backend', 'aira-backend', 'aira-backend.exe')]
      : [
          path.join(
            this.opts.projectRoot,
            'build-resources',
            'backend',
            'aira-backend',
            'aira-backend.exe',
          ),
        ];

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  private resolveDevPythonBackend(): { pythonExe: string; scriptPath: string } | null {
    if (this.opts.isPackaged) return null;
    const pythonExe = path.join(
      this.opts.projectRoot,
      'backend',
      '.venv',
      'Scripts',
      'python.exe',
    );
    const scriptPath = path.join(this.opts.projectRoot, 'backend', 'run.py');
    if (fs.existsSync(pythonExe) && fs.existsSync(scriptPath)) {
      return { pythonExe, scriptPath };
    }
    return null;
  }

  async startAll(): Promise<void> {
    this.isShuttingDown = false;
    await this.startBackend();

    const cfg = loadRuntimeConfig(this.opts.userDataDir);
    if (cfg.autoStartRuntime && cfg.activeModelId) {
      await this.startLlamaServer();
    } else if (!cfg.activeModelId) {
      this.emitStatus({
        llamaStatus: 'no_model',
        llamaDetail: 'No local AI model downloaded yet. Open Chat to complete quick in-app setup.',
        llamaModelId: null,
        llamaModelName: null,
      });
    }

    this.startHealthMonitor();
  }

  async startBackend(): Promise<boolean> {
    if (this.isShuttingDown) return false;

    const healthUrl = `http://127.0.0.1:${this.opts.backendPort}/api/health`;
    // If an external dev backend is already listening cleanly, attach to it without spawning a duplicate
    if (!this.backendProc && (await probeHttpOk(healthUrl, 800))) {
      this.backendWantRunning = false;
      this.emitStatus({
        backendStatus: 'running',
        backendDetail: `Connected to local AI backend on 127.0.0.1:${this.opts.backendPort}.`,
      });
      return true;
    }

    if (this.backendProc && !this.backendProc.killed) {
      return true;
    }

    // In development mode, prefer live backend/.venv Python so backend edits take effect immediately.
    // In packaged builds, always run the bundled standalone aira-backend.exe.
    const devPython = !this.opts.isPackaged ? this.resolveDevPythonBackend() : null;
    const bundledExe = !devPython ? this.resolveBundledBackendExePath() : null;

    if (!bundledExe && !devPython) {
      this.emitStatus({
        backendStatus: 'missing_binary',
        backendDetail: 'Packaged AI backend executable was not found.',
      });
      return false;
    }

    this.backendWantRunning = true;
    this.emitStatus({
      backendStatus: 'starting',
      backendDetail: 'Starting local Aira AI backend...',
    });

    const dbPath = path.join(this.opts.userDataDir, 'aira_memory.db');
    fs.mkdirSync(this.opts.userDataDir, { recursive: true });

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      AIRA_BACKEND_HOST: '127.0.0.1',
      AIRA_BACKEND_PORT: String(this.opts.backendPort),
      AIRA_DB_PATH: dbPath,
      AIRA_EMBEDDED_LLAMA_URL: `http://127.0.0.1:${this.opts.llamaPort}/v1`,
    };

    const proc = bundledExe
      ? spawn(bundledExe, [], {
          cwd: path.dirname(bundledExe),
          env,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      : spawn(devPython!.pythonExe, [devPython!.scriptPath], {
          cwd: path.join(this.opts.projectRoot, 'backend'),
          env,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });

    this.backendProc = proc;
    let lastStderr = '';
    proc.stderr?.on('data', (buf: Buffer) => {
      lastStderr = buf.toString('utf-8').slice(-300);
    });

    proc.on('exit', (code) => {
      if (this.backendProc === proc) {
        this.backendProc = null;
      }
      if (this.isShuttingDown || !this.backendWantRunning) {
        this.emitStatus({
          backendStatus: 'stopped',
          backendDetail: 'Backend stopped.',
        });
        return;
      }

      if (this.backendRestarts < MAX_AUTO_RESTARTS) {
        this.backendRestarts += 1;
        const delayMs = this.backendRestarts * 2000;
        this.emitStatus({
          backendStatus: 'error',
          backendDetail: `Backend exited (code ${code ?? 'unknown'}). Auto-restarting (${this.backendRestarts}/${MAX_AUTO_RESTARTS})...`,
        });
        this.backendRestartTimer = setTimeout(() => {
          void this.startBackend();
        }, delayMs);
      } else {
        this.emitStatus({
          backendStatus: 'error',
          backendDetail: `Backend stopped unexpectedly (code ${code ?? 'unknown'}). ${lastStderr.trim()}`,
        });
      }
    });

    // Wait up to 12 seconds for FastAPI health endpoint
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      if (this.isShuttingDown || this.backendProc !== proc) return false;
      if (await probeHttpOk(healthUrl, 700)) {
        this.backendRestarts = 0;
        this.emitStatus({
          backendStatus: 'running',
          backendDetail: `Local AI backend ready on 127.0.0.1:${this.opts.backendPort}.`,
        });
        return true;
      }
      await new Promise((r) => setTimeout(r, 350));
    }

    this.emitStatus({
      backendStatus: 'error',
      backendDetail: 'Timed out waiting for local AI backend startup.',
    });
    return false;
  }

  async startLlamaServer(): Promise<boolean> {
    if (this.isShuttingDown) return false;

    const binaryPath = this.resolveLlamaBinaryPath();
    if (!binaryPath) {
      this.emitStatus({
        llamaStatus: 'missing_binary',
        llamaDetail:
          'Bundled llama.cpp inference binary (llama-server.exe) is missing. Run `npm run fetch:runtime` in development or reinstall Aira.',
      });
      return false;
    }

    const active = getActiveModelFilePath(this.opts.userDataDir);
    if (!active) {
      this.emitStatus({
        llamaStatus: 'no_model',
        llamaDetail: 'No verified GGUF model is installed yet. Download one in AI Setup.',
        llamaModelId: null,
        llamaModelName: null,
      });
      return false;
    }

    // Stop any previous model cleanly before launching the new one
    this.stopLlamaServer();

    const cfg = loadRuntimeConfig(this.opts.userDataDir);
    this.llamaWantRunning = true;
    this.emitStatus({
      llamaStatus: 'starting',
      llamaDetail: `Loading ${active.model.name} on local CPU (${cfg.threads} threads)...`,
      llamaModelId: active.model.id,
      llamaModelName: active.model.name,
    });

    const args = [
      '-m',
      active.filePath,
      '--host',
      '127.0.0.1',
      '--port',
      String(this.opts.llamaPort),
      '-c',
      String(cfg.contextSize),
      '-t',
      String(cfg.threads),
      '--no-webui',
    ];

    const proc = spawn(binaryPath, args, {
      cwd: path.dirname(binaryPath),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    this.llamaProc = proc;
    let lastStderr = '';
    proc.stderr?.on('data', (buf: Buffer) => {
      lastStderr = buf.toString('utf-8').slice(-320);
    });

    proc.on('exit', (code) => {
      if (this.llamaProc === proc) {
        this.llamaProc = null;
      }
      if (this.isShuttingDown || !this.llamaWantRunning) {
        this.emitStatus({
          llamaStatus: 'stopped',
          llamaDetail: 'Local AI engine stopped.',
        });
        return;
      }

      if (this.llamaRestarts < MAX_AUTO_RESTARTS) {
        this.llamaRestarts += 1;
        const delayMs = this.llamaRestarts * 2500;
        this.emitStatus({
          llamaStatus: 'error',
          llamaDetail: `Local AI engine crashed (code ${code ?? 'unknown'}). Recovering (${this.llamaRestarts}/${MAX_AUTO_RESTARTS})...`,
        });
        this.llamaRestartTimer = setTimeout(() => {
          void this.startLlamaServer();
        }, delayMs);
      } else {
        this.emitStatus({
          llamaStatus: 'error',
          llamaDetail: `Local AI engine failed to stay running (code ${code ?? 'unknown'}). ${lastStderr.trim()}`,
        });
      }
    });

    // Wait up to 35 seconds for GGUF model weights to load into RAM on modest CPUs
    const healthUrl = `http://127.0.0.1:${this.opts.llamaPort}/health`;
    const deadline = Date.now() + 35000;

    while (Date.now() < deadline) {
      if (this.isShuttingDown || this.llamaProc !== proc) return false;
      if (await probeHttpOk(healthUrl, 900)) {
        this.llamaRestarts = 0;
        this.emitStatus({
          llamaStatus: 'running',
          llamaDetail: `${active.model.name} ready on CPU (${cfg.threads} threads).`,
          llamaModelId: active.model.id,
          llamaModelName: active.model.name,
        });
        return true;
      }
      await new Promise((r) => setTimeout(r, 450));
    }

    this.emitStatus({
      llamaStatus: 'error',
      llamaDetail: 'Timed out loading the local AI model into memory.',
    });
    return false;
  }

  stopLlamaServer(): void {
    this.llamaWantRunning = false;
    if (this.llamaRestartTimer) {
      clearTimeout(this.llamaRestartTimer);
      this.llamaRestartTimer = null;
    }
    if (this.llamaProc) {
      const proc = this.llamaProc;
      this.llamaProc = null;
      killProcessTree(proc);
    }
    this.emitStatus({
      llamaStatus: 'stopped',
      llamaDetail: 'Local AI engine stopped (memory freed).',
    });
  }

  private startHealthMonitor(): void {
    if (this.healthTimer) return;
    this.healthTimer = setInterval(async () => {
      if (this.isShuttingDown) return;

      if (this.llamaWantRunning && this.status.llamaStatus === 'running') {
        const ok = await probeHttpOk(`http://127.0.0.1:${this.opts.llamaPort}/health`, 1500);
        if (!ok && !this.llamaProc) {
          void this.startLlamaServer();
        }
      }
    }, 15000);
  }

  shutdownAll(): void {
    this.isShuttingDown = true;
    this.backendWantRunning = false;
    this.llamaWantRunning = false;

    if (this.healthTimer) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
    if (this.backendRestartTimer) {
      clearTimeout(this.backendRestartTimer);
      this.backendRestartTimer = null;
    }
    if (this.llamaRestartTimer) {
      clearTimeout(this.llamaRestartTimer);
      this.llamaRestartTimer = null;
    }

    killProcessTree(this.llamaProc);
    this.llamaProc = null;

    killProcessTree(this.backendProc);
    this.backendProc = null;
  }
}
