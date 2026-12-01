import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clampCharacterScale,
  DEFAULT_CHARACTER_SETTINGS,
  importVrmFile,
  loadCharacterSettings,
  readVrmFileBytes,
  removeImportedCharacter,
  updateCharacterSettings,
} from '../electron/characterStore';

function createMinimalValidGlbBuffer(): Buffer {
  // Minimal 24-byte buffer with valid 'glTF' GLB magic header for storage validation tests
  const buf = Buffer.alloc(24, 0);
  buf.write('glTF', 0, 'ascii');
  buf.writeUInt32LE(2, 4); // glTF version 2
  buf.writeUInt32LE(24, 8); // total length
  return buf;
}

describe('electron/characterStore', () => {
  let tempRoot: string;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aira-char-store-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('returns default fallback settings when no settings file exists yet', () => {
    const settings = loadCharacterSettings(tempRoot);
    expect(settings).toEqual(DEFAULT_CHARACTER_SETTINGS);
  });

  it('rejects non-.vrm files and files without a valid GLB header', () => {
    const txtPath = path.join(tempRoot, 'notes.txt');
    fs.writeFileSync(txtPath, 'not a vrm');
    expect(() => importVrmFile(tempRoot, txtPath)).toThrow(/\.vrm/i);

    const badVrmPath = path.join(tempRoot, 'corrupt.vrm');
    fs.writeFileSync(badVrmPath, Buffer.from('NOT_A_GLB_HEADER_1234567890'));
    expect(() => importVrmFile(tempRoot, badVrmPath)).toThrow(/GLB/i);
  });

  it('imports, persists, reads back, updates settings, and removes a VRM character cleanly', () => {
    const samplePath = path.join(tempRoot, 'AiraSample.vrm');
    const sampleBytes = createMinimalValidGlbBuffer();
    fs.writeFileSync(samplePath, sampleBytes);

    const storeDir = path.join(tempRoot, 'userData');
    const { settings, imported } = importVrmFile(storeDir, samplePath);

    expect(imported.name).toBe('AiraSample');
    expect(settings.avatarMode).toBe('vrm');
    expect(settings.activeCharacterId).toBe(imported.id);
    expect(settings.characters).toHaveLength(1);

    // Reload from disk to confirm persistence
    const reloaded = loadCharacterSettings(storeDir);
    expect(reloaded.activeCharacterId).toBe(imported.id);
    expect(reloaded.avatarMode).toBe('vrm');

    // Read stored bytes
    const storedBytes = readVrmFileBytes(storeDir, imported.id);
    expect(storedBytes.equals(sampleBytes)).toBe(true);

    // Update scale & render quality and verify clamping
    const updated = updateCharacterSettings(storeDir, {
      scale: 2.5,
      renderQuality: 'low',
    });
    expect(updated.scale).toBe(1.4);
    expect(updated.renderQuality).toBe('low');

    // Remove imported model -> falls back safely
    const afterRemove = removeImportedCharacter(storeDir, imported.id);
    expect(afterRemove.characters).toHaveLength(0);
    expect(afterRemove.activeCharacterId).toBeNull();
    expect(afterRemove.avatarMode).toBe('fallback');
  });

  it('prevents path traversal when reading character model bytes', () => {
    expect(() => readVrmFileBytes(tempRoot, '../secret')).toThrow(/Invalid character identifier/i);
  });

  it('clamps character scale inside safe bounds', () => {
    expect(clampCharacterScale(0.2)).toBe(0.7);
    expect(clampCharacterScale(1.15)).toBe(1.15);
    expect(clampCharacterScale(3.0)).toBe(1.4);
  });
});
