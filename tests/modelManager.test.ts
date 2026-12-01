import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  computeRecommendedThreads,
  type HardwareProfile,
  recommendModelForHardware,
} from '../electron/hardware';
import { MODEL_CATALOG } from '../electron/modelCatalog';
import {
  deleteInstalledModel,
  getModelsDirectory,
  hasValidGgufHeader,
  listModelsWithStatus,
  loadRuntimeConfig,
  saveRuntimeConfig,
  verifyGgufFile,
} from '../electron/modelManager';

describe('electron/hardware & modelManager', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aira-model-mgr-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('recommends Qwen 2.5 1.5B on 12 GB RAM laptops and Qwen 2.5 0.5B on 4-6 GB RAM laptops', () => {
    const laptop12GB: HardwareProfile = {
      cpuModel: 'Intel Core i5-8265U',
      logicalCores: 8,
      totalRamGB: 11.88,
      freeRamGB: 4.0,
      freeDiskGB: 20.0,
      recommendedThreads: 4,
      platform: 'win32',
      arch: 'x64',
    };

    const rec12 = recommendModelForHardware(laptop12GB, MODEL_CATALOG);
    expect(rec12.recommendedModelId).toBe('qwen2.5-1.5b-instruct-q4_k_m');
    expect(rec12.compatibleModelIds).toHaveLength(3);

    const lowRam6GB: HardwareProfile = {
      ...laptop12GB,
      totalRamGB: 6.0,
      freeDiskGB: 1.5,
    };
    const rec6 = recommendModelForHardware(lowRam6GB, MODEL_CATALOG);
    expect(rec6.recommendedModelId).toBe('qwen2.5-0.5b-instruct-q4_k_m');
    expect(rec6.compatibleModelIds).toEqual(['qwen2.5-0.5b-instruct-q4_k_m']);

    const lowDisk: HardwareProfile = {
      ...laptop12GB,
      freeDiskGB: 0.3,
    };
    const recNoDisk = recommendModelForHardware(lowDisk, MODEL_CATALOG);
    expect(recNoDisk.recommendedModelId).toBeNull();
  });

  it('computes safe CPU thread count leaving headroom for Windows and 3D rendering', () => {
    expect(computeRecommendedThreads(2)).toBe(2);
    expect(computeRecommendedThreads(8)).toBe(4);
    expect(computeRecommendedThreads(16)).toBe(6);
  });

  it('verifies GGUF magic header and SHA-256 checksum cleanly', async () => {
    const validPath = path.join(tempDir, 'good.gguf');
    const content = Buffer.concat([Buffer.from('GGUF', 'ascii'), Buffer.alloc(2048, 7)]);
    fs.writeFileSync(validPath, content);
    const expectedHash = crypto.createHash('sha256').update(content).digest('hex');

    expect(hasValidGgufHeader(validPath)).toBe(true);
    const ok = await verifyGgufFile(validPath, expectedHash);
    expect(ok.ok).toBe(true);

    const badHash = await verifyGgufFile(validPath, '0'.repeat(64));
    expect(badHash.ok).toBe(false);
    expect(badHash.reason).toMatch(/SHA-256/i);

    const badHeaderPath = path.join(tempDir, 'bad.gguf');
    fs.writeFileSync(badHeaderPath, Buffer.from('NOT_GGUF_DATA_123456'));
    expect(hasValidGgufHeader(badHeaderPath)).toBe(false);
    const badHeader = await verifyGgufFile(badHeaderPath);
    expect(badHeader.ok).toBe(false);
  });

  it('persists runtime config, detects installed GGUF files, and removes models cleanly', () => {
    const firstModel = MODEL_CATALOG[0];
    const modelsDir = getModelsDirectory(tempDir);
    fs.mkdirSync(modelsDir, { recursive: true });

    const modelPath = path.join(modelsDir, firstModel.fileName);
    fs.writeFileSync(modelPath, Buffer.concat([Buffer.from('GGUF', 'ascii'), Buffer.alloc(4096, 1)]));

    saveRuntimeConfig(tempDir, {
      activeModelId: firstModel.id,
      threads: 4,
      contextSize: 2048,
      setupCompleted: true,
    });

    const loaded = loadRuntimeConfig(tempDir);
    expect(loaded.activeModelId).toBe(firstModel.id);
    expect(loaded.threads).toBe(4);

    const listed = listModelsWithStatus(tempDir);
    const found = listed.find((m) => m.id === firstModel.id);
    expect(found?.installed).toBe(true);

    const removed = deleteInstalledModel(tempDir, firstModel.id);
    expect(removed.deleted).toBe(true);
    expect(removed.config.activeModelId).toBeNull();
  });
});
