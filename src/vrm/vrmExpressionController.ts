import type { VRM, VRMExpressionPresetName } from '@pixiv/three-vrm';
import type { CompanionExpression, CompanionState } from '../types/companion';

export type ManagedExpressionName =
  | 'happy'
  | 'angry'
  | 'sad'
  | 'surprised'
  | 'relaxed'
  | 'blink'
  | 'aa'
  | 'ih'
  | 'ou';

export const MANAGED_EXPRESSIONS: readonly ManagedExpressionName[] = [
  'happy',
  'angry',
  'sad',
  'surprised',
  'relaxed',
  'blink',
  'aa',
  'ih',
  'ou',
] as const;

export type ExpressionWeightMap = Record<ManagedExpressionName, number>;

export function createZeroExpressionWeights(): ExpressionWeightMap {
  return {
    happy: 0,
    angry: 0,
    sad: 0,
    surprised: 0,
    relaxed: 0,
    blink: 0,
    aa: 0,
    ih: 0,
    ou: 0,
  };
}

/**
 * Computes target VRM expression weights from the companion's state & personality expression.
 * Pure function so it can be unit-tested cleanly without WebGL.
 */
export function computeTargetExpressionWeights(
  state: CompanionState,
  expression: CompanionExpression,
  elapsedSec: number,
  isBlinking: boolean,
): ExpressionWeightMap {
  const weights = createZeroExpressionWeights();

  // State-level overrides take precedence for dedicated emotional/activity states
  if (state === 'SLEEPING' || expression === 'sleeping') {
    weights.blink = 1.0;
    weights.relaxed = 0.45;
    return weights;
  }

  // Expression weights mapped to VRM 1.0 / normalized VRM 0.x presets
  switch (expression) {
    case 'happy':
      weights.happy = 0.82;
      break;
    case 'smug':
      weights.relaxed = 0.52;
      weights.happy = 0.34;
      break;
    case 'surprised':
      weights.surprised = 0.85;
      break;
    case 'annoyed':
      weights.angry = 0.58;
      break;
    case 'angry':
      weights.angry = 0.85;
      break;
    case 'sad':
      weights.sad = 0.82;
      break;
    case 'confused':
      weights.surprised = 0.28;
      weights.sad = 0.22;
      break;
    case 'thinking':
      weights.relaxed = 0.25;
      break;
    case 'talking':
      weights.happy = 0.22;
      break;
    case 'neutral':
    default:
      if (state === 'HAPPY') {
        weights.happy = 0.8;
      } else if (state === 'SAD') {
        weights.sad = 0.8;
      } else if (state === 'ANGRY') {
        weights.angry = 0.85;
      } else if (state === 'SURPRISED') {
        weights.surprised = 0.85;
      } else if (state === 'LISTENING') {
        weights.relaxed = 0.18;
      }
      break;
  }

  // Subtle procedural mouth movement while in TALKING state (lip-sync arrives in Phase 4)
  if (state === 'TALKING' || expression === 'talking') {
    const syllableWave = Math.max(0, Math.sin(elapsedSec * 11.5));
    const secondaryWave = Math.max(0, Math.sin(elapsedSec * 7.2 + 1.3));
    weights.aa = Number((syllableWave * 0.48).toFixed(3));
    weights.ih = Number((secondaryWave * 0.24).toFixed(3));
    weights.ou = Number((Math.max(0, Math.cos(elapsedSec * 8.4)) * 0.18).toFixed(3));
  }

  // Natural blinking (slightly softened when smiling tightly or surprised)
  if (isBlinking && weights.surprised < 0.5) {
    weights.blink = 1.0;
  }

  return weights;
}

/**
 * Smoothly blends and applies facial expressions onto a loaded VRM's ExpressionManager.
 */
export class VrmExpressionController {
  private current: ExpressionWeightMap = createZeroExpressionWeights();

  reset(): void {
    this.current = createZeroExpressionWeights();
  }

  update(
    vrm: VRM,
    state: CompanionState,
    expression: CompanionExpression,
    elapsedSec: number,
    deltaSec: number,
    isBlinking: boolean,
  ): void {
    const manager = vrm.expressionManager;
    if (!manager) return;

    const target = computeTargetExpressionWeights(state, expression, elapsedSec, isBlinking);

    // Faster smoothing for blinks and mouth motion, softer for emotional expressions
    const emotionFactor = 1 - Math.exp(-9 * deltaSec);
    const fastFactor = 1 - Math.exp(-24 * deltaSec);

    for (const key of MANAGED_EXPRESSIONS) {
      const factor = key === 'blink' || key === 'aa' || key === 'ih' || key === 'ou'
        ? fastFactor
        : emotionFactor;

      const nextVal = this.current[key] + (target[key] - this.current[key]) * factor;
      this.current[key] = Math.abs(nextVal) < 0.002 ? 0 : nextVal;

      // Only apply presets that exist on the loaded VRM model
      if (manager.getExpression(key as VRMExpressionPresetName)) {
        manager.setValue(key as VRMExpressionPresetName, this.current[key]);
      }
    }
  }
}
