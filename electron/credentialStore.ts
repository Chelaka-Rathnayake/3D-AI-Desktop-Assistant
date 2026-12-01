import fs from 'node:fs';
import path from 'node:path';

export type CredentialProviderId =
  | 'openai'
  | 'gemini'
  | 'anthropic'
  | 'openai_compatible';

export const CREDENTIAL_PROVIDERS: readonly CredentialProviderId[] = [
  'openai',
  'gemini',
  'anthropic',
  'openai_compatible',
] as const;

export interface SafeStorageAdapter {
  isEncryptionAvailable: () => boolean;
  encryptString: (plainText: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
}

export interface CredentialStatusMap {
  encryptionAvailable: boolean;
  stored: Record<CredentialProviderId, boolean>;
}

interface EncryptedStoreFile {
  version: 1;
  keys: Partial<Record<CredentialProviderId, string>>;
}

const CREDENTIALS_FILE = 'aira-credentials.enc.json';

export function isCredentialProviderId(value: unknown): value is CredentialProviderId {
  return (
    value === 'openai' ||
    value === 'gemini' ||
    value === 'anthropic' ||
    value === 'openai_compatible'
  );
}

/**
 * Main-process-only encrypted API key store backed by Electron safeStorage (Windows DPAPI).
 * Never stores plaintext credentials, never writes keys to SQLite, and never returns keys to the renderer.
 */
export class SecureCredentialStore {
  private readonly filePath: string;
  private readonly storage: SafeStorageAdapter;

  constructor(userDataDir: string, storage: SafeStorageAdapter) {
    this.filePath = path.join(userDataDir, CREDENTIALS_FILE);
    this.storage = storage;
  }

  isEncryptionAvailable(): boolean {
    try {
      return Boolean(this.storage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  private readStore(): EncryptedStoreFile {
    if (!fs.existsSync(this.filePath)) {
      return { version: 1, keys: {} };
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<EncryptedStoreFile>;
      if (parsed && parsed.version === 1 && parsed.keys && typeof parsed.keys === 'object') {
        return { version: 1, keys: { ...parsed.keys } };
      }
      return { version: 1, keys: {} };
    } catch {
      return { version: 1, keys: {} };
    }
  }

  private writeStore(data: EncryptedStoreFile): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  }

  /**
   * Returns only boolean presence flags — NEVER exposes secret values or key prefixes.
   */
  getStatus(): CredentialStatusMap {
    const data = this.readStore();
    return {
      encryptionAvailable: this.isEncryptionAvailable(),
      stored: {
        openai: Boolean(data.keys.openai),
        gemini: Boolean(data.keys.gemini),
        anthropic: Boolean(data.keys.anthropic),
        openai_compatible: Boolean(data.keys.openai_compatible),
      },
    };
  }

  setKey(provider: CredentialProviderId, apiKey: string): CredentialStatusMap {
    if (!this.isEncryptionAvailable()) {
      throw new Error(
        'OS-level secure credential storage (Windows DPAPI / Electron safeStorage) is unavailable. Aira refuses to store API keys in plaintext.',
      );
    }

    const trimmed = apiKey.trim();
    if (!trimmed) {
      throw new Error('API key cannot be empty.');
    }
    if (trimmed.length > 512) {
      throw new Error('API key exceeds maximum expected length.');
    }

    const encrypted = this.storage.encryptString(trimmed);
    const data = this.readStore();
    data.keys[provider] = encrypted.toString('base64');
    this.writeStore(data);

    return this.getStatus();
  }

  deleteKey(provider: CredentialProviderId): CredentialStatusMap {
    const data = this.readStore();
    if (provider in data.keys) {
      delete data.keys[provider];
      this.writeStore(data);
    }
    return this.getStatus();
  }

  /**
   * Main-process internal only — never exposed via IPC to any renderer window.
   */
  getDecryptedKey(provider: CredentialProviderId): string | null {
    if (!this.isEncryptionAvailable()) {
      return null;
    }

    const data = this.readStore();
    const encoded = data.keys[provider];
    if (!encoded) return null;

    try {
      const buf = Buffer.from(encoded, 'base64');
      return this.storage.decryptString(buf);
    } catch {
      return null;
    }
  }
}
