import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type SafeStorageAdapter,
  SecureCredentialStore,
} from '../electron/credentialStore';

function createMockSafeStorage(available: boolean): SafeStorageAdapter {
  return {
    isEncryptionAvailable: () => available,
    // Deterministic reversible XOR obfuscation solely for unit testing non-plaintext storage
    encryptString: (plainText: string) => {
      const buf = Buffer.from(plainText, 'utf-8');
      for (let i = 0; i < buf.length; i++) buf[i] = buf[i] ^ 0x5a;
      return buf;
    },
    decryptString: (encrypted: Buffer) => {
      const buf = Buffer.from(encrypted);
      for (let i = 0; i < buf.length; i++) buf[i] = buf[i] ^ 0x5a;
      return buf.toString('utf-8');
    },
  };
}

describe('electron/credentialStore (BYOK safeStorage)', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aira-cred-store-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('encrypts, retrieves, replaces, and deletes API keys without ever storing plaintext on disk', () => {
    const store = new SecureCredentialStore(tempDir, createMockSafeStorage(true));
    const secret = 'sk-test-super-secret-value-123456';

    const status1 = store.setKey('openai', secret);
    expect(status1.encryptionAvailable).toBe(true);
    expect(status1.stored.openai).toBe(true);
    expect(status1.stored.gemini).toBe(false);

    // Ensure plaintext secret is NOT present anywhere in the stored file
    const rawFile = fs.readFileSync(path.join(tempDir, 'aira-credentials.enc.json'), 'utf-8');
    expect(rawFile).not.toContain(secret);

    // Main-process internal decryption works
    expect(store.getDecryptedKey('openai')).toBe(secret);

    // Status object never contains secret values
    expect(JSON.stringify(store.getStatus())).not.toContain(secret);

    // Replace existing key
    const replaced = 'sk-test-new-secret-999999';
    store.setKey('openai', replaced);
    expect(store.getDecryptedKey('openai')).toBe(replaced);

    // Delete key
    const statusAfterDelete = store.deleteKey('openai');
    expect(statusAfterDelete.stored.openai).toBe(false);
    expect(store.getDecryptedKey('openai')).toBeNull();
  });

  it('refuses to store credentials in plaintext when OS safeStorage encryption is unavailable', () => {
    const store = new SecureCredentialStore(tempDir, createMockSafeStorage(false));
    expect(store.isEncryptionAvailable()).toBe(false);
    expect(() => store.setKey('anthropic', 'sk-ant-test-key')).toThrow(/plaintext/i);
    expect(fs.existsSync(path.join(tempDir, 'aira-credentials.enc.json'))).toBe(false);
  });
});
