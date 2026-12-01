import { describe, expect, it } from 'vitest';
import {
  createInitialMachineSnapshot,
  getDefaultExpressionForState,
  transitionCompanionState,
} from '../src/state/companionStateMachine';
import { ALL_COMPANION_STATES } from '../src/types/companion';
import { getQualityPreset } from '../src/vrm/qualityPresets';
import { computeProceduralPose } from '../src/vrm/vrmAnimator';
import { computeTargetExpressionWeights } from '../src/vrm/vrmExpressionController';

describe('VRM animation & expression integration', () => {
  it('computes valid finite poses for all 13 companion states', () => {
    for (const state of ALL_COMPANION_STATES) {
      const expression = getDefaultExpressionForState(state);
      const pose = computeProceduralPose(state, expression, 'left', 1.25, 0.3, -0.2);

      expect(Number.isFinite(pose.rootOffsetY)).toBe(true);
      expect(Number.isFinite(pose.facingYaw)).toBe(true);
      expect(pose.bones.leftUpperArm).toBeDefined();
      expect(pose.bones.rightUpperArm).toBeDefined();
      expect(pose.bones.head).toBeDefined();
    }
  });

  it('alternates upper legs and faces walk direction during WALKING', () => {
    const leftPose = computeProceduralPose('WALKING', 'neutral', 'left', 0.25, 0, 0);
    const rightPose = computeProceduralPose('WALKING', 'neutral', 'right', 0.25, 0, 0);

    expect(leftPose.facingYaw).toBeLessThan(0);
    expect(rightPose.facingYaw).toBeGreaterThan(0);

    const leftLegX = leftPose.bones.leftUpperLeg?.[0] ?? 0;
    const rightLegX = leftPose.bones.rightUpperLeg?.[0] ?? 0;
    // Left and right upper legs swing in opposite directions while walking
    expect(leftLegX * rightLegX).toBeLessThanOrEqual(0);
  });

  it('maps personality expressions and emotional states to expected VRM weights', () => {
    const happy = computeTargetExpressionWeights('HAPPY', 'happy', 1.0, false);
    expect(happy.happy).toBeGreaterThan(0.5);

    const annoyed = computeTargetExpressionWeights('REACTING', 'annoyed', 1.0, false);
    expect(annoyed.angry).toBeGreaterThan(0.4);

    const sleeping = computeTargetExpressionWeights('SLEEPING', 'sleeping', 1.0, false);
    expect(sleeping.blink).toBe(1);

    const talking = computeTargetExpressionWeights('TALKING', 'talking', 0.14, false);
    expect(talking.aa + talking.ih + talking.ou).toBeGreaterThan(0);

    const blinking = computeTargetExpressionWeights('IDLE', 'neutral', 1.0, true);
    expect(blinking.blink).toBe(1);
  });

  it('supports transitioning cleanly into all Phase 2 emotional states', () => {
    let snap = createInitialMachineSnapshot(false);
    snap = transitionCompanionState(snap, { type: 'SET_STATE', state: 'THINKING' });
    expect(snap.state).toBe('THINKING');
    expect(snap.expression).toBe('thinking');

    snap = transitionCompanionState(snap, { type: 'SET_STATE', state: 'SLEEPING' });
    expect(snap.state).toBe('SLEEPING');
    expect(snap.expression).toBe('sleeping');
  });

  it('caps DPR and FPS appropriately for integrated GPU presets', () => {
    const low = getQualityPreset('low');
    const balanced = getQualityPreset('balanced');
    const high = getQualityPreset('high');

    expect(low.maxDpr).toBeLessThanOrEqual(balanced.maxDpr);
    expect(balanced.maxDpr).toBeLessThanOrEqual(high.maxDpr);
    expect(balanced.targetFps).toBe(30);
  });
});
