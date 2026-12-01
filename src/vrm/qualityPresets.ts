import type { RenderQuality } from '../types/companion';

export interface QualityPreset {
  id: RenderQuality;
  label: string;
  description: string;
  maxDpr: number;
  targetFps: number;
  antialias: boolean;
}

/**
 * Hardware-friendly WebGL rendering presets tuned for integrated graphics
 * such as Intel Core i5-8265U / Intel UHD Graphics 620.
 */
export const QUALITY_PRESETS: Record<RenderQuality, QualityPreset> = {
  low: {
    id: 'low',
    label: 'Low',
    description: '24 FPS · 1.0x DPR · Lowest CPU/GPU use',
    maxDpr: 1.0,
    targetFps: 24,
    antialias: false,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    description: '30 FPS · 1.25x DPR · Recommended for UHD 620',
    maxDpr: 1.25,
    targetFps: 30,
    antialias: true,
  },
  high: {
    id: 'high',
    label: 'High',
    description: '45 FPS · 1.75x DPR · Crisper edges',
    maxDpr: 1.75,
    targetFps: 45,
    antialias: true,
  },
};

export function getQualityPreset(quality: RenderQuality): QualityPreset {
  return QUALITY_PRESETS[quality] ?? QUALITY_PRESETS.balanced;
}
