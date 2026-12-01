import fs from 'node:fs';
import os from 'node:os';
import type { CatalogModel } from './modelCatalog';

export interface HardwareProfile {
  cpuModel: string;
  logicalCores: number;
  totalRamGB: number;
  freeRamGB: number;
  freeDiskGB: number;
  recommendedThreads: number;
  platform: string;
  arch: string;
}

export interface ModelRecommendation {
  recommendedModelId: string | null;
  reason: string;
  compatibleModelIds: string[];
}

export function computeRecommendedThreads(logicalCores: number): number {
  if (!Number.isFinite(logicalCores) || logicalCores <= 2) return 2;
  // Use half the logical cores (capped at 4-6) so Windows and the 3D overlay stay smooth during inference
  return Math.max(2, Math.min(6, Math.floor(logicalCores / 2)));
}

export function detectHardware(storageDir: string): HardwareProfile {
  const cpus = os.cpus();
  const cpuModel = cpus[0]?.model?.trim() || 'Unknown CPU';
  const logicalCores = Math.max(1, cpus.length);
  const totalRamGB = Number((os.totalmem() / 1073741824).toFixed(2));
  const freeRamGB = Number((os.freemem() / 1073741824).toFixed(2));

  let freeDiskGB = 0;
  try {
    fs.mkdirSync(storageDir, { recursive: true });
    const stat = fs.statfsSync(storageDir);
    freeDiskGB = Number(((Number(stat.bavail) * Number(stat.bsize)) / 1073741824).toFixed(2));
  } catch {
    freeDiskGB = 0;
  }

  return {
    cpuModel,
    logicalCores,
    totalRamGB,
    freeRamGB,
    freeDiskGB,
    recommendedThreads: computeRecommendedThreads(logicalCores),
    platform: process.platform,
    arch: process.arch,
  };
}

/**
 * Selects compatible lightweight quantized models based on detected RAM and available storage.
 * Never recommends a model that exceeds safe memory or disk headroom.
 */
export function recommendModelForHardware(
  hardware: HardwareProfile,
  catalog: readonly CatalogModel[],
): ModelRecommendation {
  const compatible = catalog.filter(
    (model) =>
      hardware.totalRamGB >= model.minTotalRamGB &&
      hardware.freeDiskGB >= model.recommendedDiskSpaceGB,
  );

  if (compatible.length === 0) {
    const smallest = catalog[0];
    return {
      recommendedModelId: null,
      compatibleModelIds: [],
      reason: smallest
        ? `Insufficient free storage or RAM detected (${hardware.totalRamGB} GB RAM, ${hardware.freeDiskGB} GB free disk). At least ${smallest.minTotalRamGB} GB RAM and ${smallest.recommendedDiskSpaceGB} GB free disk are needed.`
        : 'No compatible models found for this hardware.',
    };
  }

  // Prefer Qwen 2.5 1.5B on >=8 GB RAM machines (great balance on i5-8265U / 12 GB RAM),
  // otherwise pick the ultra-light 0.5B model.
  const preferredBalanced = compatible.find((m) => m.id === 'qwen2.5-1.5b-instruct-q4_k_m');
  const chosen =
    hardware.totalRamGB >= 8 && preferredBalanced
      ? preferredBalanced
      : compatible[0];

  const reason =
    chosen.id === 'qwen2.5-1.5b-instruct-q4_k_m'
      ? `Detected ${hardware.totalRamGB} GB RAM and ${hardware.logicalCores} CPU threads (${hardware.freeDiskGB} GB free storage). Qwen 2.5 1.5B (Q4_K_M) gives the best balance of coding help, personality, and responsive CPU speed.`
      : `Detected ${hardware.totalRamGB} GB RAM (${hardware.freeDiskGB} GB free storage). Recommending ${chosen.name} for fast, low-memory CPU inference.`;

  return {
    recommendedModelId: chosen.id,
    reason,
    compatibleModelIds: compatible.map((m) => m.id),
  };
}
