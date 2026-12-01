import type { VRM, VRMHumanBoneName } from '@pixiv/three-vrm';
import type {
  CompanionExpression,
  CompanionState,
  FacingDirection,
} from '../types/companion';

export type BoneEulerTuple = [number, number, number];

export interface ProceduralPose {
  rootOffsetY: number;
  facingYaw: number;
  bones: Partial<Record<VRMHumanBoneName, BoneEulerTuple>>;
}

const ANIMATED_BONES: readonly VRMHumanBoneName[] = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'leftEye',
  'rightEye',
  'leftShoulder',
  'rightShoulder',
  'leftUpperArm',
  'leftLowerArm',
  'rightUpperArm',
  'rightLowerArm',
  'leftUpperLeg',
  'leftLowerLeg',
  'rightUpperLeg',
  'rightLowerLeg',
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Computes anatomically smooth procedural humanoid rotations in VRM 1.0 (+Z forward)
 * right-handed bone space. Pure function for straightforward unit testing.
 */
export function computeProceduralPose(
  state: CompanionState,
  expression: CompanionExpression,
  facing: FacingDirection,
  elapsedSec: number,
  gazeX: number,
  gazeY: number,
): ProceduralPose {
  const breath = Math.sin(elapsedSec * 2.1);
  const slowSway = Math.sin(elapsedSec * 0.9);
  const clampedGazeX = clamp(gazeX, -1, 1);
  const clampedGazeY = clamp(gazeY, -1, 1);

  // Subtle facing angle: when walking, turn 3/4 toward movement direction so she looks lively
  let facingYaw = facing === 'right' ? 0.14 : -0.14;
  if (state === 'WALKING') {
    facingYaw = facing === 'right' ? 0.72 : -0.72;
  }

  // Natural relaxed standing A-pose base (avoids robotic T-pose)
  const bones: Partial<Record<VRMHumanBoneName, BoneEulerTuple>> = {
    hips: [0, slowSway * 0.03, slowSway * 0.015],
    spine: [breath * 0.018, 0, -slowSway * 0.012],
    chest: [breath * 0.022, 0, 0],
    neck: [clampedGazeY * 0.08, clampedGazeX * 0.12, 0],
    head: [
      clampedGazeY * 0.12 + breath * 0.015,
      clampedGazeX * 0.22 + Math.sin(elapsedSec * 0.55) * 0.04,
      Math.sin(elapsedSec * 0.7) * 0.025,
    ],
    leftEye: [clampedGazeY * 0.09, clampedGazeX * 0.12, 0],
    rightEye: [clampedGazeY * 0.09, clampedGazeX * 0.12, 0],
    leftShoulder: [0, 0, -0.06],
    rightShoulder: [0, 0, 0.06],
    leftUpperArm: [0.06, 0.04, -1.16 + breath * 0.025],
    leftLowerArm: [0, 0.18, -0.14],
    rightUpperArm: [0.06, -0.04, 1.16 - breath * 0.025],
    rightLowerArm: [0, -0.18, 0.14],
    leftUpperLeg: [0, 0, 0.03],
    leftLowerLeg: [0.04, 0, 0],
    rightUpperLeg: [0, 0, -0.03],
    rightLowerLeg: [0.04, 0, 0],
  };

  let rootOffsetY = breath * 0.006;

  switch (state) {
    case 'WALKING': {
      const cycle = elapsedSec * 6.4;
      const stride = Math.sin(cycle);
      const liftLeft = Math.max(0, Math.cos(cycle));
      const liftRight = Math.max(0, -Math.cos(cycle));

      rootOffsetY = Math.abs(Math.sin(cycle)) * 0.032;

      bones.hips = [0.03, -stride * 0.08, stride * 0.035];
      bones.spine = [0.04, stride * 0.07, -stride * 0.025];
      bones.chest = [0.02, stride * 0.05, 0];
      bones.head = [
        -0.02 + clampedGazeY * 0.06,
        clampedGazeX * 0.16 - facingYaw * 0.25,
        stride * 0.03,
      ];

      // Alternating stride (negative X = leg forward, positive X = knee bend backward)
      bones.leftUpperLeg = [-stride * 0.36, 0, 0.02];
      bones.leftLowerLeg = [0.08 + liftLeft * 0.42, 0, 0];
      bones.rightUpperLeg = [stride * 0.36, 0, -0.02];
      bones.rightLowerLeg = [0.08 + liftRight * 0.42, 0, 0];

      // Counter-swinging arms
      bones.leftUpperArm = [stride * 0.28, 0.05, -1.14];
      bones.leftLowerArm = [-0.14 - Math.max(0, -stride) * 0.18, 0.22, -0.12];
      bones.rightUpperArm = [-stride * 0.28, -0.05, 1.14];
      bones.rightLowerArm = [-0.14 - Math.max(0, stride) * 0.18, -0.22, 0.12];
      break;
    }

    case 'REACTING': {
      const bounce = Math.abs(Math.sin(elapsedSec * 7.5));
      rootOffsetY = bounce * 0.038;

      if (expression === 'annoyed') {
        bones.head = [0.05, -0.14, 0.12];
        bones.leftUpperArm = [-0.25, 0.25, -0.92];
        bones.leftLowerArm = [0, 0.55, -0.45];
        bones.rightUpperArm = [-0.25, -0.25, 0.92];
        bones.rightLowerArm = [0, -0.55, 0.45];
      } else if (expression === 'surprised') {
        bones.spine = [-0.08, 0, 0];
        bones.leftUpperArm = [-0.32, 0.12, -0.82];
        bones.leftLowerArm = [-0.35, 0.2, -0.2];
        bones.rightUpperArm = [-0.32, -0.12, 0.82];
        bones.rightLowerArm = [-0.35, -0.2, 0.2];
      } else {
        bones.head = [-0.04, Math.sin(elapsedSec * 5) * 0.14, 0.1];
        bones.rightUpperArm = [-0.24, -0.12, 0.85];
        bones.rightLowerArm = [-0.32, -0.25, 0.35];
      }
      break;
    }

    case 'DRAGGING': {
      const dangle = Math.sin(elapsedSec * 7.2);
      rootOffsetY = 0.04 + Math.sin(elapsedSec * 3.5) * 0.012;
      bones.hips = [0.06, 0, dangle * 0.08];
      bones.spine = [-0.04, 0, -dangle * 0.05];
      bones.head = [-0.06, 0, -dangle * 0.1];
      bones.leftUpperArm = [-0.18, 0, -0.58 + dangle * 0.08];
      bones.leftLowerArm = [-0.2, 0.2, -0.2];
      bones.rightUpperArm = [-0.18, 0, 0.58 + dangle * 0.08];
      bones.rightLowerArm = [-0.2, -0.2, 0.2];
      bones.leftUpperLeg = [0.16 + dangle * 0.16, 0, 0.08];
      bones.leftLowerLeg = [0.34, 0, 0];
      bones.rightUpperLeg = [0.16 - dangle * 0.16, 0, -0.08];
      bones.rightLowerLeg = [0.34, 0, 0];
      break;
    }

    case 'THINKING': {
      bones.spine = [0.03, -0.05, 0.03];
      bones.head = [-0.07, 0.14, 0.16];
      bones.leftEye = [-0.08, 0.12, 0];
      bones.rightEye = [-0.08, 0.12, 0];
      // Right arm lifted thoughtfully toward chin/chest
      bones.rightUpperArm = [-0.55, -0.35, 0.78];
      bones.rightLowerArm = [-0.35, -1.15, 0.42];
      bones.leftUpperArm = [0.08, 0.1, -1.14];
      bones.leftLowerArm = [0, 0.3, -0.2];
      break;
    }

    case 'TALKING': {
      const gesture = Math.sin(elapsedSec * 4.4);
      const nod = Math.sin(elapsedSec * 5.8) * 0.045;
      bones.spine = [0.02 + breath * 0.015, gesture * 0.04, 0];
      bones.head = [nod + clampedGazeY * 0.08, clampedGazeX * 0.18 + gesture * 0.06, gesture * 0.04];
      bones.leftUpperArm = [-0.22 + gesture * 0.08, 0.16, -0.96];
      bones.leftLowerArm = [-0.18, 0.45 + gesture * 0.12, -0.28];
      bones.rightUpperArm = [-0.22 - gesture * 0.08, -0.16, 0.96];
      bones.rightLowerArm = [-0.18, -0.45 + gesture * 0.12, 0.28];
      break;
    }

    case 'LISTENING': {
      bones.spine = [0.06, 0, 0];
      bones.head = [0.03 + clampedGazeY * 0.1, clampedGazeX * 0.22, -0.11];
      bones.leftUpperArm = [0.08, 0.08, -1.18];
      bones.rightUpperArm = [0.08, -0.08, 1.18];
      break;
    }

    case 'HAPPY': {
      const cheer = Math.abs(Math.sin(elapsedSec * 4.2));
      rootOffsetY = cheer * 0.028;
      bones.spine = [-0.04, Math.sin(elapsedSec * 2.1) * 0.05, 0];
      bones.head = [-0.05, Math.sin(elapsedSec * 2.8) * 0.1, Math.sin(elapsedSec * 2.8) * 0.08];
      bones.leftUpperArm = [-0.22, 0.15, -0.88 - cheer * 0.12];
      bones.leftLowerArm = [-0.25, 0.42, -0.24];
      bones.rightUpperArm = [-0.22, -0.15, 0.88 + cheer * 0.12];
      bones.rightLowerArm = [-0.25, -0.42, 0.24];
      break;
    }

    case 'SAD': {
      const slowBreath = Math.sin(elapsedSec * 1.3);
      rootOffsetY = -0.015 + slowBreath * 0.004;
      bones.spine = [0.1, 0, 0];
      bones.chest = [0.06, 0, 0];
      bones.head = [0.22, 0, 0.06];
      bones.leftShoulder = [0.08, 0, -0.14];
      bones.rightShoulder = [0.08, 0, 0.14];
      bones.leftUpperArm = [0.12, 0.14, -1.24];
      bones.rightUpperArm = [0.12, -0.14, 1.24];
      break;
    }

    case 'ANGRY': {
      bones.spine = [0.05, 0, 0];
      bones.head = [0.08, -0.08, -0.06];
      bones.leftShoulder = [0, 0, 0.04];
      bones.rightShoulder = [0, 0, -0.04];
      bones.leftUpperArm = [-0.34, 0.35, -0.85];
      bones.leftLowerArm = [-0.15, 0.95, -0.4];
      bones.rightUpperArm = [-0.34, -0.35, 0.85];
      bones.rightLowerArm = [-0.15, -0.95, 0.4];
      break;
    }

    case 'CONFUSED': {
      bones.head = [-0.03, 0.1, 0.26];
      bones.neck = [0, 0.05, 0.08];
      bones.leftShoulder = [0, 0, 0.08];
      bones.rightShoulder = [0, 0, -0.08];
      bones.leftUpperArm = [-0.16, 0.1, -0.96];
      bones.leftLowerArm = [-0.2, 0.35, -0.2];
      bones.rightUpperArm = [-0.16, -0.1, 0.96];
      bones.rightLowerArm = [-0.2, -0.35, 0.2];
      break;
    }

    case 'SURPRISED': {
      rootOffsetY = 0.022;
      bones.spine = [-0.09, 0, 0];
      bones.head = [-0.08, 0, 0];
      bones.leftUpperArm = [-0.35, 0.15, -0.74];
      bones.leftLowerArm = [-0.4, 0.25, -0.2];
      bones.rightUpperArm = [-0.35, -0.15, 0.74];
      bones.rightLowerArm = [-0.4, -0.25, 0.2];
      break;
    }

    case 'SLEEPING': {
      const napBreath = Math.sin(elapsedSec * 1.1);
      rootOffsetY = -0.012 + napBreath * 0.008;
      bones.spine = [0.08 + napBreath * 0.02, 0, 0];
      bones.neck = [0.12, 0, 0.05];
      bones.head = [0.24 + napBreath * 0.03, 0, 0.12];
      bones.leftUpperArm = [0.06, 0.04, -1.25];
      bones.rightUpperArm = [0.06, -0.04, 1.25];
      break;
    }

    case 'IDLE':
    default:
      break;
  }

  return {
    rootOffsetY,
    facingYaw,
    bones,
  };
}

/**
 * Applies a ProceduralPose smoothly onto a VRM humanoid skeleton, automatically
 * accounting for VRM 0.x vs VRM 1.0 normalized bone coordinate axes.
 */
export function applyProceduralPose(
  vrm: VRM,
  rootGroup: import('three').Group,
  pose: ProceduralPose,
  deltaSec: number,
): void {
  const smooth = 1 - Math.exp(-10 * deltaSec);
  const isVrm0 = vrm.meta?.metaVersion === '0';
  // VRM 0.x normalized bones face -Z prior to VRMUtils.rotateVRM0, flipping X & Z signs
  const xzSign = isVrm0 ? -1 : 1;

  // Smooth root height bob and facing yaw on the wrapper group
  rootGroup.position.y += (pose.rootOffsetY - rootGroup.position.y) * smooth;
  rootGroup.rotation.y += (pose.facingYaw - rootGroup.rotation.y) * smooth;

  const humanoid = vrm.humanoid;
  if (!humanoid) return;

  for (const boneName of ANIMATED_BONES) {
    const node = humanoid.getNormalizedBoneNode(boneName);
    if (!node) continue;

    const target = pose.bones[boneName] ?? [0, 0, 0];
    const tx = target[0] * xzSign;
    const ty = target[1];
    const tz = target[2] * xzSign;

    node.rotation.x += (tx - node.rotation.x) * smooth;
    node.rotation.y += (ty - node.rotation.y) * smooth;
    node.rotation.z += (tz - node.rotation.z) * smooth;
  }
}
