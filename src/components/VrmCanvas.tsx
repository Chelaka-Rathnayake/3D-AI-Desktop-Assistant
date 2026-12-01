import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type {
  CompanionExpression,
  CompanionState,
  FacingDirection,
  RenderQuality,
  VrmRuntimeInfo,
} from '../types/companion';
import { getQualityPreset } from '../vrm/qualityPresets';
import { applyProceduralPose, computeProceduralPose } from '../vrm/vrmAnimator';
import { VrmExpressionController } from '../vrm/vrmExpressionController';
import {
  disposeVrmAsset,
  loadVrmFromBytes,
  type LoadedVrmAsset,
} from '../vrm/vrmLoader';

interface VrmCanvasProps {
  characterId: string;
  characterName: string;
  reloadNonce: number;
  scale: number;
  renderQuality: RenderQuality;
  state: CompanionState;
  facing: FacingDirection;
  expression: CompanionExpression;
  isBlinking: boolean;
  gazeX: number;
  gazeY: number;
  onLoadingChange: (loading: boolean) => void;
  onLoaded: (info: VrmRuntimeInfo) => void;
  onLoadError: (message: string) => void;
  onWebGLUnavailable: (reason: string) => void;
}

const CANVAS_WIDTH = 224;
const CANVAS_HEIGHT = 244;

export const VrmCanvas: React.FC<VrmCanvasProps> = ({
  characterId,
  characterName,
  reloadNonce,
  scale,
  renderQuality,
  state,
  facing,
  expression,
  isBlinking,
  gazeX,
  gazeY,
  onLoadingChange,
  onLoaded,
  onLoadError,
  onWebGLUnavailable,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const assetRef = useRef<LoadedVrmAsset | null>(null);
  const expressionCtrlRef = useRef<VrmExpressionController>(new VrmExpressionController());

  // Keep dynamic animation inputs in refs so the render loop never restarts on state changes
  const animPropsRef = useRef({
    scale,
    renderQuality,
    state,
    facing,
    expression,
    isBlinking,
    gazeX,
    gazeY,
  });
  animPropsRef.current = {
    scale,
    renderQuality,
    state,
    facing,
    expression,
    isBlinking,
    gazeX,
    gazeY,
  };

  const callbacksRef = useRef({
    onLoadingChange,
    onLoaded,
    onLoadError,
    onWebGLUnavailable,
  });
  callbacksRef.current = {
    onLoadingChange,
    onLoaded,
    onLoadError,
    onWebGLUnavailable,
  };

  // Initialize lightweight Three.js transparent WebGLRenderer (recreated only if antialias preset changes)
  const preset = getQualityPreset(renderQuality);
  const useAntialias = preset.antialias;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: useAntialias,
        powerPreference: 'low-power',
        preserveDrawingBuffer: false,
      });
    } catch (error) {
      callbacksRef.current.onWebGLUnavailable(
        error instanceof Error ? error.message : 'WebGL context could not be initialized.',
      );
      return undefined;
    }

    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = false;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, getQualityPreset(animPropsRef.current.renderQuality).maxDpr));
    renderer.setSize(CANVAS_WIDTH, CANVAS_HEIGHT, false);

    const scene = new THREE.Scene();

    // Camera framed for full-body 1.56-unit humanoid standing on y = 0
    const camera = new THREE.PerspectiveCamera(27, CANVAS_WIDTH / CANVAS_HEIGHT, 0.1, 20);
    camera.position.set(0, 0.92, 3.65);
    camera.lookAt(0, 0.80, 0);

    // Lightweight 2-light toon-friendly setup (no shadows, low GPU cost for Intel UHD 620)
    const hemiLight = new THREE.HemisphereLight(0xf6f9ff, 0x2a3154, 1.35);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
    keyLight.position.set(1.2, 2.2, 2.5);
    scene.add(keyLight);

    sceneRef.current = scene;
    rendererRef.current = renderer;
    cameraRef.current = camera;

    // Re-attach existing loaded VRM if renderer rebuilt for quality change
    if (assetRef.current) {
      scene.add(assetRef.current.rootGroup);
    }

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      callbacksRef.current.onWebGLUnavailable('WebGL graphics context was lost.');
    };
    canvas.addEventListener('webglcontextlost', handleContextLost, false);

    let rafId = 0;
    let lastFrameTime = performance.now();
    const startTime = lastFrameTime;

    const renderLoop = (now: number) => {
      rafId = window.requestAnimationFrame(renderLoop);

      // Pause 3D rendering while window/tab is hidden to save CPU/GPU & battery
      if (document.hidden) {
        lastFrameTime = now;
        return;
      }

      const currentPreset = getQualityPreset(animPropsRef.current.renderQuality);
      const minFrameInterval = 1000 / currentPreset.targetFps;
      const elapsedSinceLast = now - lastFrameTime;

      if (elapsedSinceLast < minFrameInterval) {
        return;
      }

      const deltaSec = Math.min(0.1, elapsedSinceLast / 1000);
      lastFrameTime = now;

      const asset = assetRef.current;
      if (asset) {
        const props = animPropsRef.current;
        const elapsedSec = (now - startTime) / 1000;

        // Apply live user scale smoothly
        const targetScale = asset.baseScale * props.scale;
        if (Math.abs(asset.rootGroup.scale.x - targetScale) > 0.001) {
          asset.rootGroup.scale.setScalar(targetScale);
        }

        const pose = computeProceduralPose(
          props.state,
          props.expression,
          props.facing,
          elapsedSec,
          props.gazeX,
          props.gazeY,
        );

        applyProceduralPose(asset.vrm, asset.rootGroup, pose, deltaSec);
        expressionCtrlRef.current.update(
          asset.vrm,
          props.state,
          props.expression,
          elapsedSec,
          deltaSec,
          props.isBlinking,
        );

        asset.vrm.update(deltaSec);
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(renderLoop);

    return () => {
      window.cancelAnimationFrame(rafId);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      if (assetRef.current && sceneRef.current) {
        sceneRef.current.remove(assetRef.current.rootGroup);
      }
      renderer.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
    };
  }, [useAntialias]);

  // Update DPR cleanly when quality changes between presets with identical antialias
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const currentPreset = getQualityPreset(renderQuality);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, currentPreset.maxDpr));
    renderer.setSize(CANVAS_WIDTH, CANVAS_HEIGHT, false);
  }, [renderQuality]);

  // Load or reload the active VRM model bytes from Electron main process
  useEffect(() => {
    let cancelled = false;

    const loadActiveModel = async () => {
      if (!window.companionAPI?.readVrmModelBytes) {
        callbacksRef.current.onLoadError('VRM file loading requires the Electron desktop app.');
        return;
      }

      callbacksRef.current.onLoadingChange(true);

      // Remove and dispose any previous model cleanly to prevent GPU memory leaks
      if (assetRef.current) {
        if (sceneRef.current) {
          sceneRef.current.remove(assetRef.current.rootGroup);
        }
        disposeVrmAsset(assetRef.current);
        assetRef.current = null;
        expressionCtrlRef.current.reset();
      }

      try {
        const bytes = await window.companionAPI.readVrmModelBytes(characterId);
        if (cancelled) return;

        const loaded = await loadVrmFromBytes(bytes, characterName);
        if (cancelled) {
          disposeVrmAsset(loaded);
          return;
        }

        loaded.rootGroup.scale.setScalar(loaded.baseScale * animPropsRef.current.scale);
        assetRef.current = loaded;
        if (sceneRef.current) {
          sceneRef.current.add(loaded.rootGroup);
        }

        callbacksRef.current.onLoadingChange(false);
        callbacksRef.current.onLoaded(loaded.info);
      } catch (error) {
        if (cancelled) return;
        callbacksRef.current.onLoadingChange(false);
        callbacksRef.current.onLoadError(
          error instanceof Error ? error.message : 'Failed to parse the selected VRM file.',
        );
      }
    };

    void loadActiveModel();

    return () => {
      cancelled = true;
    };
  }, [characterId, characterName, reloadNonce]);

  // Final cleanup of loaded VRM when VrmCanvas unmounts completely
  useEffect(() => {
    return () => {
      if (assetRef.current) {
        disposeVrmAsset(assetRef.current);
        assetRef.current = null;
      }
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={CANVAS_WIDTH}
      height={CANVAS_HEIGHT}
      className="vrm-canvas"
      aria-label={`${characterName} 3D VRM companion`}
    />
  );
};

export default VrmCanvas;
