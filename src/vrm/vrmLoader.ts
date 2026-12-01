import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { VrmRuntimeInfo } from '../types/companion';

export interface LoadedVrmAsset {
  vrm: VRM;
  rootGroup: THREE.Group;
  baseScale: number;
  info: VrmRuntimeInfo;
}

const TARGET_MODEL_HEIGHT = 1.56;

export function extractVrmRuntimeInfo(vrm: VRM, fallbackTitle: string): VrmRuntimeInfo {
  const meta = vrm.meta;
  let title = fallbackTitle;
  let authors: string[] = [];
  let vrmVersion: '0.x' | '1.0' | 'unknown' = 'unknown';
  let licenseSummary = 'Check VRM metadata';

  if (meta) {
    if (meta.metaVersion === '1') {
      vrmVersion = '1.0';
      title = meta.name?.trim() || fallbackTitle;
      authors = Array.isArray(meta.authors) ? meta.authors.filter(Boolean) : [];
      const commercial = meta.commercialUsage ?? 'unspecified';
      const redist = meta.allowRedistribution ? 'Redistribution allowed' : 'No redistribution';
      licenseSummary = `VRM 1.0 · Commercial: ${commercial} · ${redist}`;
    } else if (meta.metaVersion === '0') {
      vrmVersion = '0.x';
      title = meta.title?.trim() || fallbackTitle;
      authors = meta.author ? [meta.author] : [];
      const license = meta.licenseName ?? 'Other';
      const commercial = meta.commercialUssageName ?? 'Unspecified';
      licenseSummary = `VRM 0.x · License: ${license} · Commercial: ${commercial}`;
    }
  }

  const availableExpressions = vrm.expressionManager
    ? vrm.expressionManager.expressions.map((expr) => expr.expressionName)
    : [];

  let humanoidBoneCount = 0;
  if (vrm.humanoid) {
    humanoidBoneCount = Object.keys(vrm.humanoid.humanBones ?? {}).length;
  }

  return {
    title,
    authors,
    vrmVersion,
    licenseSummary,
    availableExpressions,
    humanoidBoneCount,
  };
}

/**
 * Loads a VRM binary buffer using GLTFLoader + VRMLoaderPlugin, optimizes
 * geometry/skeletons for integrated GPUs, normalizes facing & height, and returns
 * a ready-to-render group.
 */
export async function loadVrmFromBytes(
  bytes: Uint8Array,
  fallbackTitle: string,
): Promise<LoadedVrmAsset> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));

  // Copy into a clean ArrayBuffer slice to avoid SharedArrayBuffer / offset issues
  const arrayBuffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;

  const gltf = await new Promise<import('three/examples/jsm/loaders/GLTFLoader.js').GLTF>(
    (resolve, reject) => {
      loader.parse(arrayBuffer, '', resolve, reject);
    },
  );

  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) {
    throw new Error('The file loaded as glTF, but no valid VRM humanoid data was found.');
  }

  // Lightweight GPU optimizations for Intel UHD 620
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);

  // Ensure VRM 0.x models face +Z toward the camera, matching VRM 1.0
  VRMUtils.rotateVRM0(vrm);

  // Disable frustum culling on skinned meshes so limbs never vanish at overlay edges,
  // and disable shadow casting/receiving to stay lightweight.
  vrm.scene.traverse((obj) => {
    obj.frustumCulled = false;
    obj.castShadow = false;
    obj.receiveShadow = false;
  });

  // Auto-normalize height and place feet cleanly on y = 0
  vrm.scene.updateMatrixWorld(true);
  const bbox = new THREE.Box3().setFromObject(vrm.scene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  bbox.getSize(size);
  bbox.getCenter(center);

  const measuredHeight = size.y > 0.1 ? size.y : TARGET_MODEL_HEIGHT;
  const baseScale = TARGET_MODEL_HEIGHT / measuredHeight;

  const rootGroup = new THREE.Group();
  rootGroup.name = 'AiraVrmRoot';
  vrm.scene.position.set(-center.x, -bbox.min.y, -center.z);
  rootGroup.add(vrm.scene);
  rootGroup.scale.setScalar(baseScale);

  const info = extractVrmRuntimeInfo(vrm, fallbackTitle);

  return {
    vrm,
    rootGroup,
    baseScale,
    info,
  };
}

/**
 * Releases all GPU geometries, materials, textures, and VRM scene resources cleanly.
 */
export function disposeVrmAsset(asset: LoadedVrmAsset | null): void {
  if (!asset) return;
  try {
    VRMUtils.deepDispose(asset.vrm.scene);
  } catch {
    // Fallback manual traversal if deepDispose encounters an already-disposed resource
    asset.vrm.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          mat?.dispose();
        }
      }
    });
  }
}
