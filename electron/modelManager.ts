import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { computeRecommendedThreads } from './hardware';
import { type CatalogModel, findCatalogModel, MODEL_CATALOG } from './modelCatalog';
import os from 'node:os';

export interface RuntimeConfig {
  activeModelId: string | null;
  autoStartRuntime: boolean;
  contextSize: number;
  threads: number;
  setupCompleted: boolean;
  launchAtStartup: boolean;
}

export interface RuntimeConfigPatch {
  activeModelId?: string | null;
  autoStartRuntime?: boolean;
  contextSize?: number;
  threads?: number;
  setupCompleted?: boolean;
  launchAtStartup?: boolean;
}

export interface ManagedModelInfo extends CatalogModel {
  installed: boolean;
  filePath: string | null;
  actualSizeBytes: number;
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

const RUNTIME_CONFIG_FILE = 'runtime-config.json';
const MODELS_SUBDIR = 'models';
const GGUF_MAGIC = Buffer.from('GGUF', 'ascii');

export function getDefaultRuntimeConfig(): RuntimeConfig {
  return {
    activeModelId: null,
    autoStartRuntime: true,
    contextSize: 4096,
    threads: computeRecommendedThreads(os.cpus().length),
    setupCompleted: false,
    launchAtStartup: false,
  };
}

export function getModelsDirectory(userDataDir: string): string {
  return path.join(userDataDir, MODELS_SUBDIR);
}

function getRuntimeConfigPath(userDataDir: string): string {
  return path.join(userDataDir, RUNTIME_CONFIG_FILE);
}

export function getModelFilePath(userDataDir: string, model: CatalogModel): string {
  return path.join(getModelsDirectory(userDataDir), model.fileName);
}

export function hasValidGgufHeader(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const header = Buffer.alloc(4);
      const bytesRead = fs.readSync(fd, header, 0, 4, 0);
      return bytesRead === 4 && header.equals(GGUF_MAGIC);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export async function verifyGgufFile(
  filePath: string,
  expectedSha256?: string,
): Promise<{ ok: boolean; reason?: string; actualSha256?: string }> {
  if (!fs.existsSync(filePath)) {
    return { ok: false, reason: 'Model file does not exist.' };
  }

  if (!hasValidGgufHeader(filePath)) {
    return { ok: false, reason: 'Downloaded file is missing a valid GGUF header.' };
  }

  if (expectedSha256) {
    const actual = await computeFileSha256(filePath);
    if (actual.toLowerCase() !== expectedSha256.toLowerCase()) {
      return {
        ok: false,
        actualSha256: actual,
        reason: 'SHA-256 checksum mismatch — file may be corrupted or incomplete.',
      };
    }
    return { ok: true, actualSha256: actual };
  }

  return { ok: true };
}

export function loadRuntimeConfig(userDataDir: string): RuntimeConfig {
  const defaults = getDefaultRuntimeConfig();
  const cfgPath = getRuntimeConfigPath(userDataDir);

  if (!fs.existsSync(cfgPath)) {
    return defaults;
  }

  try {
    const raw = fs.readFileSync(cfgPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<RuntimeConfig>;
    let activeModelId =
      typeof parsed.activeModelId === 'string' && findCatalogModel(parsed.activeModelId)
        ? parsed.activeModelId
        : null;

    // Ensure the active model still exists on disk
    if (activeModelId) {
      const model = findCatalogModel(activeModelId)!;
      if (!fs.existsSync(getModelFilePath(userDataDir, model))) {
        activeModelId = null;
      }
    }

    return {
      activeModelId,
      autoStartRuntime:
        typeof parsed.autoStartRuntime === 'boolean'
          ? parsed.autoStartRuntime
          : defaults.autoStartRuntime,
      contextSize: Number.isFinite(parsed.contextSize)
        ? Math.min(8192, Math.max(1024, Math.round(Number(parsed.contextSize))))
        : defaults.contextSize,
      threads: Number.isFinite(parsed.threads)
        ? Math.min(8, Math.max(1, Math.round(Number(parsed.threads))))
        : defaults.threads,
      setupCompleted:
        typeof parsed.setupCompleted === 'boolean'
          ? parsed.setupCompleted
          : Boolean(activeModelId),
      launchAtStartup:
        typeof parsed.launchAtStartup === 'boolean'
          ? parsed.launchAtStartup
          : defaults.launchAtStartup,
    };
  } catch {
    return defaults;
  }
}

export function saveRuntimeConfig(
  userDataDir: string,
  patch: RuntimeConfigPatch,
): RuntimeConfig {
  const current = loadRuntimeConfig(userDataDir);
  const next: RuntimeConfig = {
    ...current,
    ...patch,
    contextSize:
      patch.contextSize !== undefined
        ? Math.min(8192, Math.max(1024, Math.round(patch.contextSize)))
        : current.contextSize,
    threads:
      patch.threads !== undefined
        ? Math.min(8, Math.max(1, Math.round(patch.threads)))
        : current.threads,
  };

  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(getRuntimeConfigPath(userDataDir), JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

export function listModelsWithStatus(userDataDir: string): ManagedModelInfo[] {
  return MODEL_CATALOG.map((model) => {
    const filePath = getModelFilePath(userDataDir, model);
    let installed = false;
    let actualSizeBytes = 0;

    if (fs.existsSync(filePath)) {
      try {
        const stat = fs.statSync(filePath);
        if (stat.size > 1024 && hasValidGgufHeader(filePath)) {
          installed = true;
          actualSizeBytes = stat.size;
        }
      } catch {
        installed = false;
      }
    }

    return {
      ...model,
      installed,
      filePath: installed ? filePath : null,
      actualSizeBytes,
    };
  });
}

export function getActiveModelFilePath(userDataDir: string): {
  model: CatalogModel;
  filePath: string;
} | null {
  const cfg = loadRuntimeConfig(userDataDir);
  if (!cfg.activeModelId) return null;
  const model = findCatalogModel(cfg.activeModelId);
  if (!model) return null;
  const filePath = getModelFilePath(userDataDir, model);
  if (!fs.existsSync(filePath) || !hasValidGgufHeader(filePath)) {
    return null;
  }
  return { model, filePath };
}

export async function downloadCatalogModel(
  userDataDir: string,
  modelId: string,
  onProgress: (progress: ModelDownloadProgress) => void,
  signal?: AbortSignal,
): Promise<{ ok: boolean; filePath?: string; error?: string }> {
  const model = findCatalogModel(modelId);
  if (!model) {
    return { ok: false, error: `Unknown model '${modelId}'.` };
  }

  const modelsDir = getModelsDirectory(userDataDir);
  fs.mkdirSync(modelsDir, { recursive: true });

  // Verify free disk space before downloading
  try {
    const stat = fs.statfsSync(modelsDir);
    const freeBytes = Number(stat.bavail) * Number(stat.bsize);
    const requiredBytes = Math.round(model.sizeBytes * 1.15) + 200 * 1024 * 1024;
    if (freeBytes < requiredBytes) {
      const freeGB = (freeBytes / 1073741824).toFixed(2);
      return {
        ok: false,
        error: `Not enough free disk space (${freeGB} GB available). At least ${model.recommendedDiskSpaceGB} GB is recommended.`,
      };
    }
  } catch {
    // Proceed if statfs is unavailable
  }

  const finalPath = getModelFilePath(userDataDir, model);
  const partPath = `${finalPath}.part`;

  // Clean up any stale partial download
  if (fs.existsSync(partPath)) {
    try {
      fs.unlinkSync(partPath);
    } catch {
      // ignore
    }
  }

  try {
    const response = await fetch(model.downloadUrl, {
      redirect: 'follow',
      signal,
      headers: { 'User-Agent': 'Aira-Desktop-Companion/0.4' },
    });

    if (!response.ok || !response.body) {
      return {
        ok: false,
        error: `Download failed with HTTP ${response.status} from Hugging Face.`,
      };
    }

    const headerLen = Number(response.headers.get('content-length') || '0');
    const totalBytes = headerLen > 0 ? headerLen : model.sizeBytes;

    const writer = fs.createWriteStream(partPath);
    const reader = response.body.getReader();

    let downloadedBytes = 0;
    const startTime = Date.now();
    let lastEmitTime = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        if (value) {
          if (!writer.write(Buffer.from(value))) {
            await new Promise<void>((resolve) => writer.once('drain', resolve));
          }
          downloadedBytes += value.byteLength;

          const now = Date.now();
          if (now - lastEmitTime >= 160 || downloadedBytes >= totalBytes) {
            lastEmitTime = now;
            const elapsedSec = Math.max(0.1, (now - startTime) / 1000);
            onProgress({
              modelId,
              phase: 'downloading',
              downloadedBytes,
              totalBytes,
              percent: Math.min(99, Math.round((downloadedBytes / Math.max(1, totalBytes)) * 100)),
              bytesPerSec: Math.round(downloadedBytes / elapsedSec),
            });
          }
        }
      }
    } finally {
      reader.releaseLock();
      await new Promise<void>((resolve, reject) => {
        writer.end((err?: Error | null) => (err ? reject(err) : resolve()));
      });
    }

    onProgress({
      modelId,
      phase: 'verifying',
      downloadedBytes,
      totalBytes,
      percent: 99,
      bytesPerSec: 0,
      detail: 'Verifying GGUF header and SHA-256 checksum...',
    });

    const verification = await verifyGgufFile(partPath, model.sha256);
    if (!verification.ok) {
      if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      const errMsg = verification.reason ?? 'Model verification failed.';
      onProgress({
        modelId,
        phase: 'error',
        downloadedBytes,
        totalBytes,
        percent: 0,
        bytesPerSec: 0,
        detail: errMsg,
      });
      return { ok: false, error: errMsg };
    }

    if (fs.existsSync(finalPath)) {
      fs.unlinkSync(finalPath);
    }
    fs.renameSync(partPath, finalPath);

    saveRuntimeConfig(userDataDir, {
      activeModelId: model.id,
      setupCompleted: true,
    });

    onProgress({
      modelId,
      phase: 'completed',
      downloadedBytes: totalBytes,
      totalBytes,
      percent: 100,
      bytesPerSec: 0,
      detail: 'Model verified and ready.',
    });

    return { ok: true, filePath: finalPath };
  } catch (error) {
    if (fs.existsSync(partPath)) {
      try {
        fs.unlinkSync(partPath);
      } catch {
        // ignore
      }
    }

    const cancelled = error instanceof Error && error.name === 'AbortError';
    const detail = cancelled
      ? 'Download cancelled by user.'
      : error instanceof Error
        ? error.message
        : 'Download failed.';

    onProgress({
      modelId,
      phase: cancelled ? 'cancelled' : 'error',
      downloadedBytes: 0,
      totalBytes: model.sizeBytes,
      percent: 0,
      bytesPerSec: 0,
      detail,
    });

    return { ok: false, error: detail };
  }
}

export function deleteInstalledModel(
  userDataDir: string,
  modelId: string,
): { deleted: boolean; config: RuntimeConfig } {
  const model = findCatalogModel(modelId);
  if (!model) {
    return { deleted: false, config: loadRuntimeConfig(userDataDir) };
  }

  const filePath = getModelFilePath(userDataDir, model);
  let deleted = false;
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
    deleted = true;
  }

  const current = loadRuntimeConfig(userDataDir);
  if (current.activeModelId === modelId) {
    const remaining = listModelsWithStatus(userDataDir).find((m) => m.installed);
    const updated = saveRuntimeConfig(userDataDir, {
      activeModelId: remaining?.id ?? null,
    });
    return { deleted, config: updated };
  }

  return { deleted, config: current };
}
