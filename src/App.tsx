import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AnimeAvatar } from './components/AnimeAvatar';
import { CharacterSettingsPanel } from './components/CharacterSettingsPanel';
import { ControlDock } from './components/ControlDock';
import { SpeechBubble } from './components/SpeechBubble';

const VrmCanvas = lazy(() => import('./components/VrmCanvas'));
import { DEFAULT_CONFIG, resolveAppConfig } from './config/appConfig';
import {
  getPersonalityCategoryForState,
  pickPersonalityLine,
  type PersonalityCategory,
} from './data/personalityLines';
import {
  createInitialMachineSnapshot,
  transitionCompanionState,
  type CompanionMachineSnapshot,
} from './state/companionStateMachine';
import type {
  AppConfig,
  CharacterSettings,
  CompanionExpression,
  CompanionState,
  RenderQuality,
  SpeechMessage,
  VrmRuntimeInfo,
} from './types/companion';

const DRAG_THRESHOLD_PX = 5;
const REACTION_DURATION_MS = 1800;
const SPEECH_AUTO_DISMISS_MS = 5200;

const DEFAULT_CHARACTER_SETTINGS: CharacterSettings = {
  avatarMode: 'fallback',
  activeCharacterId: null,
  scale: 1.0,
  renderQuality: 'balanced',
  characters: [],
};

export const App: React.FC = () => {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [machine, setMachine] = useState<CompanionMachineSnapshot>(() =>
    createInitialMachineSnapshot(DEFAULT_CONFIG.movement.defaultAutonomousWalk),
  );
  const [awarenessActive, setAwarenessActive] = useState<boolean>(false);
  const [awarenessDnd, setAwarenessDnd] = useState<boolean>(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState<boolean>(DEFAULT_CONFIG.window.alwaysOnTop);
  const [speech, setSpeech] = useState<SpeechMessage | null>(null);
  const [isBlinking, setIsBlinking] = useState<boolean>(false);
  const [isHovering, setIsHovering] = useState<boolean>(false);
  const [gaze, setGaze] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Phase 2: VRM character & settings state
  const [charSettings, setCharSettings] = useState<CharacterSettings>(DEFAULT_CHARACTER_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [settingsSide, setSettingsSide] = useState<'left' | 'right'>('left');
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [isLoadingVrm, setIsLoadingVrm] = useState<boolean>(false);
  const [vrmInfo, setVrmInfo] = useState<VrmRuntimeInfo | null>(null);
  const [vrmError, setVrmError] = useState<string | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(false);

  const machineRef = useRef(machine);
  machineRef.current = machine;

  const alwaysOnTopRef = useRef(alwaysOnTop);
  alwaysOnTopRef.current = alwaysOnTop;

  const configRef = useRef(config);
  configRef.current = config;

  const speechTimerRef = useRef<number | null>(null);
  const reactionTimerRef = useRef<number | null>(null);
  const speechIdRef = useRef<number>(1);
  const hoverCountRef = useRef<number>(0);
  const isDraggingRef = useRef<boolean>(false);
  const walkStepPendingRef = useRef<boolean>(false);

  const activeVrmCharacter =
    charSettings.characters.find((c) => c.id === charSettings.activeCharacterId) ?? null;

  const shouldRenderVrm =
    charSettings.avatarMode === 'vrm' &&
    activeVrmCharacter !== null &&
    !webglUnavailable;

  const speakText = useCallback(
    (
      text: string,
      tone: 'normal' | 'thought' = 'normal',
      durationMs = SPEECH_AUTO_DISMISS_MS,
    ) => {
      const clean = text.trim();
      if (!clean) return;
      if (speechTimerRef.current !== null) {
        window.clearTimeout(speechTimerRef.current);
      }
      const nextId = speechIdRef.current++;
      setSpeech({
        id: nextId,
        text: clean,
        tone,
      });

      speechTimerRef.current = window.setTimeout(() => {
        setSpeech((prev) => (prev?.id === nextId ? null : prev));
        speechTimerRef.current = null;
      }, durationMs);
    },
    [],
  );

  const speak = useCallback(
    (
      category: PersonalityCategory,
      tone: 'normal' | 'thought' = 'normal',
      durationMs = SPEECH_AUTO_DISMISS_MS,
    ) => {
      speakText(pickPersonalityLine(category), tone, durationMs);
    },
    [speakText],
  );

  const dismissSpeech = useCallback(() => {
    if (speechTimerRef.current !== null) {
      window.clearTimeout(speechTimerRef.current);
      speechTimerRef.current = null;
    }
    setSpeech(null);
  }, []);

  const updateClickThrough = useCallback(() => {
    const shouldIgnore = hoverCountRef.current <= 0 && !isDraggingRef.current;
    window.companionAPI?.setIgnoreMouseEvents(shouldIgnore);
  }, []);

  const handleInteractiveEnter = useCallback(() => {
    hoverCountRef.current += 1;
    setIsHovering(true);
    updateClickThrough();
  }, [updateClickThrough]);

  const handleInteractiveLeave = useCallback(() => {
    hoverCountRef.current = Math.max(0, hoverCountRef.current - 1);
    if (hoverCountRef.current === 0 && !isDraggingRef.current) {
      setIsHovering(false);
    }
    updateClickThrough();
  }, [updateClickThrough]);

  // Reset mouse pass-through if window loses focus while not dragging
  useEffect(() => {
    const handleBlur = () => {
      if (!isDraggingRef.current) {
        hoverCountRef.current = 0;
        setIsHovering(false);
        window.companionAPI?.setIgnoreMouseEvents(true);
      }
    };
    window.addEventListener('blur', handleBlur);
    return () => window.removeEventListener('blur', handleBlur);
  }, []);

  // Load runtime configuration + persisted character settings on startup
  useEffect(() => {
    let active = true;

    resolveAppConfig().then((loaded) => {
      if (!active) return;
      setConfig(loaded);
      setAlwaysOnTop(loaded.window.alwaysOnTop);
      setMachine(createInitialMachineSnapshot(loaded.movement.defaultAutonomousWalk));
      document.title = `${loaded.appName} — ${loaded.appSubtitle}`;
    });

    if (window.companionAPI?.getCharacterSettings) {
      window.companionAPI
        .getCharacterSettings()
        .then((saved) => {
          if (active && saved) {
            setCharSettings(saved);
          }
        })
        .catch(() => {
          // Keep fallback settings if persisted file is unreadable
        });
    }

    const greetTimer = window.setTimeout(() => {
      if (active) {
        speak('greeting', 'normal', 5600);
      }
    }, 550);

    return () => {
      active = false;
      window.clearTimeout(greetTimer);
    };
  }, [speak]);

  // Keep Electron tray menu synchronized with renderer state
  useEffect(() => {
    window.companionAPI?.syncState({
      isWalking: machine.state === 'WALKING',
      alwaysOnTop,
    });
  }, [machine.state, alwaysOnTop]);

  const handleToggleWalk = useCallback(() => {
    setMachine((prev) => {
      const next = transitionCompanionState(prev, { type: 'TOGGLE_WALK' });
      speak(next.state === 'WALKING' ? 'startWalk' : 'stopWalk', 'normal', 3800);
      return next;
    });
  }, [speak]);

  const handleToggleAlwaysOnTop = useCallback(async () => {
    const nextValue = !alwaysOnTopRef.current;
    if (window.companionAPI?.setAlwaysOnTop) {
      const applied = await window.companionAPI.setAlwaysOnTop(nextValue);
      setAlwaysOnTop(applied);
    } else {
      setAlwaysOnTop(nextValue);
    }
  }, []);

  const setSettingsOpenSafe = useCallback(
    async (open: boolean) => {
      if (window.companionAPI?.setSettingsPanelOpen) {
        const res = await window.companionAPI.setSettingsPanelOpen(open);
        setSettingsSide(res.side);
        setSettingsOpen(res.open);
      } else {
        setSettingsOpen(open);
      }

      if (!open) {
        // Clear any stale hover count from the unmounted settings panel
        hoverCountRef.current = 0;
        setIsHovering(false);
        updateClickThrough();
      }
    },
    [updateClickThrough],
  );

  const handleOpenChat = useCallback(() => {
    window.companionAPI?.openChatWindow();
  }, []);

  const handleToggleSettings = useCallback(() => {
    void setSettingsOpenSafe(!settingsOpen);
  }, [setSettingsOpenSafe, settingsOpen]);

  const handleHide = useCallback(() => {
    void setSettingsOpenSafe(false).then(() => {
      window.companionAPI?.hideWindow();
    });
  }, [setSettingsOpenSafe]);

  const handleExit = useCallback(() => {
    window.companionAPI?.quitApp();
  }, []);

  // --- Phase 2: Character import, selection, reload, scale & quality handlers ---
  const handleImportVrm = useCallback(async () => {
    if (!window.companionAPI?.importVrmModel) {
      setVrmError('VRM import requires running inside the Electron desktop app.');
      return;
    }

    setVrmError(null);
    const result = await window.companionAPI.importVrmModel();
    if (result.canceled) return;

    if (result.error || !result.settings) {
      setVrmError(result.error ?? 'Could not import the selected VRM file.');
      return;
    }

    setWebglUnavailable(false);
    setCharSettings(result.settings);
    setReloadNonce((n) => n + 1);
  }, []);

  const handleSelectCharacter = useCallback(async (characterId: string) => {
    setVrmError(null);
    setWebglUnavailable(false);
    if (window.companionAPI?.updateCharacterSettings) {
      const updated = await window.companionAPI.updateCharacterSettings({
        activeCharacterId: characterId,
        avatarMode: 'vrm',
      });
      setCharSettings(updated);
    } else {
      setCharSettings((prev) => ({
        ...prev,
        activeCharacterId: characterId,
        avatarMode: 'vrm',
      }));
    }
  }, []);

  const handleReloadCharacter = useCallback(() => {
    setVrmError(null);
    setWebglUnavailable(false);
    setReloadNonce((n) => n + 1);
  }, []);

  const handleUseFallback = useCallback(async () => {
    setVrmError(null);
    setVrmInfo(null);
    if (window.companionAPI?.updateCharacterSettings) {
      const updated = await window.companionAPI.updateCharacterSettings({
        avatarMode: 'fallback',
      });
      setCharSettings(updated);
    } else {
      setCharSettings((prev) => ({ ...prev, avatarMode: 'fallback' }));
    }
    speak('fallbackRestored', 'normal', 4000);
  }, [speak]);

  const handleRemoveCharacter = useCallback(async (characterId: string) => {
    setVrmError(null);
    if (window.companionAPI?.removeImportedCharacter) {
      const updated = await window.companionAPI.removeImportedCharacter(characterId);
      setCharSettings(updated);
      if (updated.avatarMode === 'fallback') {
        setVrmInfo(null);
      }
    }
  }, []);

  const handleScaleChange = useCallback(async (scale: number) => {
    setCharSettings((prev) => ({ ...prev, scale }));
    if (window.companionAPI?.updateCharacterSettings) {
      const updated = await window.companionAPI.updateCharacterSettings({ scale });
      setCharSettings(updated);
    }
  }, []);

  const handleQualityChange = useCallback(async (renderQuality: RenderQuality) => {
    setCharSettings((prev) => ({ ...prev, renderQuality }));
    if (window.companionAPI?.updateCharacterSettings) {
      const updated = await window.companionAPI.updateCharacterSettings({ renderQuality });
      setCharSettings(updated);
    }
  }, []);

  const handlePreviewState = useCallback(
    (nextState: CompanionState) => {
      setMachine((prev) => transitionCompanionState(prev, { type: 'SET_STATE', state: nextState }));
      const category = getPersonalityCategoryForState(nextState);
      if (category) {
        speak(category, 'normal', 4200);
      } else if (nextState === 'WALKING') {
        speak('startWalk', 'normal', 3500);
      }
    },
    [speak],
  );

  const handleVrmLoaded = useCallback(
    (info: VrmRuntimeInfo) => {
      setVrmInfo(info);
      setVrmError(null);
      speak('vrmLoaded', 'normal', 4200);
      window.companionAPI?.reportSmokeTestStatus({
        ok: true,
        detail: `Loaded VRM "${info.title}" (${info.vrmVersion}, ${info.humanoidBoneCount} bones, ${info.availableExpressions.length} expressions).`,
      });
    },
    [speak],
  );

  const handleVrmLoadError = useCallback(
    (message: string) => {
      setVrmInfo(null);
      setVrmError(message);
      speak('vrmError', 'normal', 4800);
      window.companionAPI?.reportSmokeTestStatus({
        ok: false,
        detail: message,
      });

      // Automatically fall back to the lightweight 2D avatar so the companion stays usable
      if (window.companionAPI?.updateCharacterSettings) {
        void window.companionAPI
          .updateCharacterSettings({ avatarMode: 'fallback' })
          .then(setCharSettings);
      } else {
        setCharSettings((prev) => ({ ...prev, avatarMode: 'fallback' }));
      }
    },
    [speak],
  );

  const handleWebGLUnavailable = useCallback(
    (reason: string) => {
      setWebglUnavailable(true);
      setVrmError(reason);
      setVrmInfo(null);
      speak('vrmError', 'normal', 4800);
      window.companionAPI?.reportSmokeTestStatus({
        ok: false,
        detail: `WebGL unavailable: ${reason}`,
      });
    },
    [speak],
  );

  // Listen to System Tray menu actions
  useEffect(() => {
    if (!window.companionAPI?.onTrayAction) return undefined;

    return window.companionAPI.onTrayAction((action) => {
      if (action === 'toggle-walk') {
        handleToggleWalk();
      } else if (action === 'toggle-always-on-top') {
        void handleToggleAlwaysOnTop();
      } else if (action === 'open-character-settings') {
        void setSettingsOpenSafe(true);
      } else if (action === 'open-chat') {
        handleOpenChat();
      } else if (action === 'shown') {
        speak('returnFromHide', 'normal', 4000);
      }
    });
  }, [handleToggleWalk, handleToggleAlwaysOnTop, handleOpenChat, setSettingsOpenSafe, speak]);

  // Listen to Phase 3 AI Brain live state events (THINKING -> TALKING -> EMOTIONAL REPLY -> IDLE)
  useEffect(() => {
    if (!window.companionAPI?.onCompanionAiEvent) return undefined;

    const validStates: ReadonlySet<string> = new Set([
      'IDLE',
      'WALKING',
      'REACTING',
      'DRAGGING',
      'THINKING',
      'TALKING',
      'LISTENING',
      'HAPPY',
      'SAD',
      'ANGRY',
      'CONFUSED',
      'SURPRISED',
      'SLEEPING',
    ]);
    const validExpressions: ReadonlySet<string> = new Set([
      'neutral',
      'happy',
      'smug',
      'surprised',
      'annoyed',
      'sad',
      'angry',
      'confused',
      'thinking',
      'sleeping',
      'talking',
    ]);

    return window.companionAPI.onCompanionAiEvent((aiEvent) => {
      if (reactionTimerRef.current !== null) {
        window.clearTimeout(reactionTimerRef.current);
        reactionTimerRef.current = null;
      }

      if (aiEvent.type === 'thinking') {
        setMachine((prev) => ({
          ...prev,
          state: 'THINKING',
          expression: 'thinking',
          wasWalkingBeforeInterrupt:
            prev.state === 'WALKING' || prev.wasWalkingBeforeInterrupt,
        }));
        return;
      }

      if (aiEvent.type === 'talking') {
        setMachine((prev) => ({
          ...prev,
          state: 'TALKING',
          expression: 'talking',
          wasWalkingBeforeInterrupt:
            prev.state === 'WALKING' || prev.wasWalkingBeforeInterrupt,
        }));
        return;
      }

      if (aiEvent.type === 'reply') {
        if (aiEvent.bubbleText) {
          speakText(aiEvent.bubbleText, 'normal', 6400);
        }

        const nextState = (
          aiEvent.companionState && validStates.has(aiEvent.companionState)
            ? aiEvent.companionState
            : 'HAPPY'
        ) as CompanionState;
        const nextExpr = (
          aiEvent.companionExpression && validExpressions.has(aiEvent.companionExpression)
            ? aiEvent.companionExpression
            : 'neutral'
        ) as CompanionExpression;

        setMachine((prev) => ({
          ...prev,
          state: nextState,
          expression: nextExpr,
        }));

        // Naturally return to IDLE (or resume WALKING) after displaying the emotional reaction
        reactionTimerRef.current = window.setTimeout(() => {
          setMachine((prev) => ({
            ...prev,
            state: prev.wasWalkingBeforeInterrupt ? 'WALKING' : 'IDLE',
            expression: 'neutral',
          }));
          reactionTimerRef.current = null;
        }, 4600);
        return;
      }

      if (aiEvent.type === 'idle') {
        setMachine((prev) => ({
          ...prev,
          state: prev.wasWalkingBeforeInterrupt ? 'WALKING' : 'IDLE',
          expression: 'neutral',
        }));
        return;
      }

      if (aiEvent.type === 'presence') {
        const nextState = (
          aiEvent.companionState && validStates.has(aiEvent.companionState)
            ? aiEvent.companionState
            : 'IDLE'
        ) as CompanionState;
        const nextExpr = (
          aiEvent.companionExpression && validExpressions.has(aiEvent.companionExpression)
            ? aiEvent.companionExpression
            : 'neutral'
        ) as CompanionExpression;

        setMachine((prev) => {
          // Never interrupt active conversation, dragging, or walking with a passive context shift
          if (
            prev.state === 'TALKING' ||
            prev.state === 'THINKING' ||
            prev.state === 'DRAGGING' ||
            (prev.state === 'WALKING' && nextState !== 'SLEEPING' && nextState !== 'LISTENING')
          ) {
            return prev;
          }
          return {
            ...prev,
            state: nextState,
            expression: nextExpr,
          };
        });

        // For brief passive reactions (not SLEEPING/IDLE), gently relax back to IDLE
        if (nextState !== 'SLEEPING' && nextState !== 'IDLE' && nextState !== 'LISTENING') {
          if (reactionTimerRef.current !== null) {
            window.clearTimeout(reactionTimerRef.current);
          }
          reactionTimerRef.current = window.setTimeout(() => {
            setMachine((prev) => ({
              ...prev,
              state: prev.wasWalkingBeforeInterrupt ? 'WALKING' : 'IDLE',
              expression: 'neutral',
            }));
            reactionTimerRef.current = null;
          }, 3600);
        }
        return;
      }

      if (aiEvent.type === 'proactive') {
        if (aiEvent.bubbleText) {
          speakText(aiEvent.bubbleText, 'normal', 5600);
        }
        const nextState = (
          aiEvent.companionState && validStates.has(aiEvent.companionState)
            ? aiEvent.companionState
            : 'HAPPY'
        ) as CompanionState;
        const nextExpr = (
          aiEvent.companionExpression && validExpressions.has(aiEvent.companionExpression)
            ? aiEvent.companionExpression
            : 'happy'
        ) as CompanionExpression;

        setMachine((prev) => {
          if (prev.state === 'TALKING' || prev.state === 'THINKING' || prev.state === 'DRAGGING') {
            return prev;
          }
          return { ...prev, state: nextState, expression: nextExpr };
        });

        if (reactionTimerRef.current !== null) {
          window.clearTimeout(reactionTimerRef.current);
        }
        reactionTimerRef.current = window.setTimeout(() => {
          setMachine((prev) => ({
            ...prev,
            state: prev.wasWalkingBeforeInterrupt ? 'WALKING' : 'IDLE',
            expression: 'neutral',
          }));
          reactionTimerRef.current = null;
        }, 4800);
      }
    });
  }, [speakText]);

  // Subscribe to Phase 6 Context Awareness live indicator (opt-in)
  useEffect(() => {
    let active = true;
    void window.companionAPI?.contextGetOverview?.().then((ov) => {
      if (!active || !ov) return;
      setAwarenessActive(Boolean(ov.monitoringActive));
      setAwarenessDnd(Boolean(ov.settings.doNotDisturb));
    });
    const unsub = window.companionAPI?.onContextOverview?.((ov) => {
      setAwarenessActive(Boolean(ov.monitoringActive));
      setAwarenessDnd(Boolean(ov.settings.doNotDisturb));
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, []);

  // Horizontal desktop walking loop (throttled for modest CPU / Intel UHD 620)
  useEffect(() => {
    if (machine.state !== 'WALKING') {
      return undefined;
    }

    const tickMs = config.movement.tickIntervalMs;
    const stepPx = (config.movement.walkSpeedPxPerSec * tickMs) / 1000;

    const timer = window.setInterval(async () => {
      if (walkStepPendingRef.current || isDraggingRef.current) return;
      if (machineRef.current.state !== 'WALKING') return;

      const dirMultiplier = machineRef.current.facing === 'right' ? 1 : -1;
      const deltaX = stepPx * dirMultiplier;

      if (!window.companionAPI?.stepHorizontalWalk) {
        return;
      }

      walkStepPendingRef.current = true;
      try {
        const result = await window.companionAPI.stepHorizontalWalk(deltaX);
        if (result.hitEdge) {
          setMachine((prev) =>
            transitionCompanionState(prev, {
              type: 'HIT_EDGE',
              edge: result.hitEdge!,
            }),
          );
          if (Math.random() < 0.35) {
            speak('edgeTurn', 'normal', 3000);
          }
        }
      } finally {
        walkStepPendingRef.current = false;
      }
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [machine.state, config.movement.tickIntervalMs, config.movement.walkSpeedPxPerSec, speak]);

  // Natural periodic eye blinking
  useEffect(() => {
    let blinkTimeout: number;
    let openTimeout: number;

    const scheduleBlink = () => {
      const nextDelay = 2800 + Math.random() * 3400;
      blinkTimeout = window.setTimeout(() => {
        setIsBlinking(true);
        openTimeout = window.setTimeout(() => {
          setIsBlinking(false);
          scheduleBlink();
        }, 135);
      }, nextDelay);
    };

    scheduleBlink();
    return () => {
      window.clearTimeout(blinkTimeout);
      window.clearTimeout(openTimeout);
    };
  }, []);

  // Occasional subtle idle thought bubble (infrequent so it never feels annoying)
  useEffect(() => {
    if (machine.state !== 'IDLE') return undefined;

    const timer = window.setInterval(() => {
      if (machineRef.current.state === 'IDLE' && !isDraggingRef.current && !settingsOpen) {
        speak('idleThought', 'thought', 4500);
      }
    }, 55000);

    return () => window.clearInterval(timer);
  }, [machine.state, settingsOpen, speak]);

  // Cleanup active timers on unmount
  useEffect(() => {
    return () => {
      if (speechTimerRef.current !== null) window.clearTimeout(speechTimerRef.current);
      if (reactionTimerRef.current !== null) window.clearTimeout(reactionTimerRef.current);
    };
  }, []);

  // Character pointer interaction: click to react OR drag to reposition anywhere on desktop
  const handleCharacterPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();

      const startScreenX = event.screenX;
      const startScreenY = event.screenY;
      let lastScreenX = startScreenX;
      let lastScreenY = startScreenY;
      let moved = false;

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const totalDist = Math.hypot(
          moveEvent.screenX - startScreenX,
          moveEvent.screenY - startScreenY,
        );

        if (!moved && totalDist >= DRAG_THRESHOLD_PX) {
          moved = true;
          isDraggingRef.current = true;
          window.companionAPI?.setIgnoreMouseEvents(false);
          setMachine((prev) => transitionCompanionState(prev, { type: 'DRAG_START' }));
          speak('dragStart', 'normal', 2600);
        }

        if (moved) {
          const dx = moveEvent.screenX - lastScreenX;
          const dy = moveEvent.screenY - lastScreenY;
          lastScreenX = moveEvent.screenX;
          lastScreenY = moveEvent.screenY;

          if (dx !== 0 || dy !== 0) {
            void window.companionAPI?.moveWindowBy(dx, dy);
          }
        }
      };

      const handlePointerUp = () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);

        if (moved) {
          isDraggingRef.current = false;
          setMachine((prev) => transitionCompanionState(prev, { type: 'DRAG_END' }));
          speak('dragEnd', 'normal', 3200);
          updateClickThrough();
          return;
        }

        // Clean single click interaction -> expressive reaction + witty speech bubble
        const now = Date.now();
        let nextClickCount = 1;
        setMachine((prev) => {
          const next = transitionCompanionState(prev, { type: 'CLICK', timestamp: now });
          nextClickCount = next.recentClickCount;
          return next;
        });

        speak(nextClickCount >= 4 ? 'rapidPoke' : 'click', 'normal', 4600);

        // If the local AI backend + LLM are online, upgrade the desktop bubble with an AI quip
        if (window.companionAPI?.aiDesktopReact) {
          void window.companionAPI
            .aiDesktopReact({
              trigger: nextClickCount >= 4 ? 'rapid_poke' : 'click',
              click_count: nextClickCount,
            })
            .then((res) => {
              if (res.ok && res.data?.text) {
                speakText(res.data.text, 'normal', 5200);
              }
            })
            .catch(() => {
              // Keep local Phase 1/2 personality line cleanly when backend is offline
            });
        }

        if (reactionTimerRef.current !== null) {
          window.clearTimeout(reactionTimerRef.current);
        }
        reactionTimerRef.current = window.setTimeout(() => {
          setMachine((prev) => transitionCompanionState(prev, { type: 'REACTION_END' }));
          reactionTimerRef.current = null;
        }, REACTION_DURATION_MS);
      };

      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
    },
    [speak, updateClickThrough],
  );

  // Normalized cursor gaze (-1..1) used by both 3D VRM head/eye tracking and 2D SVG fallback
  const handleCharacterMouseMove = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const eyeCenterY = rect.top + rect.height * 0.28;

    const normX = Math.max(-1, Math.min(1, (event.clientX - centerX) / (rect.width / 2)));
    const normY = Math.max(-1, Math.min(1, (event.clientY - eyeCenterY) / (rect.height / 2)));

    setGaze({ x: normX, y: normY });
  }, []);

  const handleCharacterMouseLeave = useCallback(() => {
    setGaze({ x: 0, y: 0 });
    handleInteractiveLeave();
  }, [handleInteractiveLeave]);

  const shortcutLabel = configRef.current.shortcuts.toggleVisibility.replace(
    'CommandOrControl',
    'Ctrl',
  );

  // Convert normalized gaze (-1..1) to SVG pupil pixel offsets for the 2D fallback avatar
  const svgFacingFlip = machine.facing === 'right' ? -1 : 1;
  const svgGazeX = gaze.x * 2.5 * svgFacingFlip;
  const svgGazeY = gaze.y * 1.8;

  return (
    <main
      className={`companion-layout ${settingsOpen ? `companion-layout--expanded companion-layout--side-${settingsSide}` : ''}`}
    >
      {settingsOpen && (
        <div className="settings-column">
          <CharacterSettingsPanel
            settings={charSettings}
            currentState={machine.state}
            vrmInfo={vrmInfo}
            isLoadingVrm={isLoadingVrm}
            errorMessage={vrmError}
            webglUnavailable={webglUnavailable}
            onClose={() => void setSettingsOpenSafe(false)}
            onImportVrm={handleImportVrm}
            onSelectCharacter={handleSelectCharacter}
            onReloadCharacter={handleReloadCharacter}
            onUseFallback={handleUseFallback}
            onRemoveCharacter={handleRemoveCharacter}
            onScaleChange={handleScaleChange}
            onQualityChange={handleQualityChange}
            onPreviewState={handlePreviewState}
            onInteractiveEnter={handleInteractiveEnter}
            onInteractiveLeave={handleInteractiveLeave}
          />
        </div>
      )}

      <div className="companion-stage">
        <SpeechBubble
          message={speech}
          appName={config.appName}
          onDismiss={dismissSpeech}
          onInteractiveEnter={handleInteractiveEnter}
          onInteractiveLeave={handleInteractiveLeave}
        />

        <div
          className={`character-hitbox ${machine.state === 'DRAGGING' ? 'character-hitbox--dragging' : ''}`}
          onPointerDown={handleCharacterPointerDown}
          onMouseEnter={handleInteractiveEnter}
          onMouseMove={handleCharacterMouseMove}
          onMouseLeave={handleCharacterMouseLeave}
          role="button"
          tabIndex={0}
          aria-label={`Interact with ${config.appName}. Click to talk or drag to move.`}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              const now = Date.now();
              setMachine((prev) => transitionCompanionState(prev, { type: 'CLICK', timestamp: now }));
              speak('click');
            }
          }}
        >
          {awarenessActive && (
            <button
              type="button"
              className={`awareness-pill ${awarenessDnd ? 'awareness-pill--dnd' : ''}`}
              title={
                awarenessDnd
                  ? 'Context Awareness Active (Do Not Disturb) — Click to pause'
                  : 'Context Awareness Active (Metadata only) — Click to pause'
              }
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                void window.companionAPI?.contextUpdateSettings({ paused: true });
              }}
            >
              <span className="awareness-pill__dot" />
              <span>{awarenessDnd ? 'DND' : 'Aware'}</span>
            </button>
          )}
          {isLoadingVrm && shouldRenderVrm && (
            <div className="vrm-loading-badge" role="status">
              Loading 3D model...
            </div>
          )}

          {shouldRenderVrm && activeVrmCharacter ? (
            <Suspense
              fallback={
                <div className="vrm-loading-badge" role="status">
                  Initializing 3D...
                </div>
              }
            >
              <VrmCanvas
                characterId={activeVrmCharacter.id}
                characterName={activeVrmCharacter.name}
                reloadNonce={reloadNonce}
                scale={charSettings.scale}
                renderQuality={charSettings.renderQuality}
                state={machine.state}
                facing={machine.facing}
                expression={machine.expression}
                isBlinking={isBlinking}
                gazeX={gaze.x}
                gazeY={gaze.y}
                onLoadingChange={setIsLoadingVrm}
                onLoaded={handleVrmLoaded}
                onLoadError={handleVrmLoadError}
                onWebGLUnavailable={handleWebGLUnavailable}
              />
            </Suspense>
          ) : (
            <AnimeAvatar
              state={machine.state}
              facing={machine.facing}
              expression={machine.expression}
              isBlinking={isBlinking}
              gazeX={svgGazeX}
              gazeY={svgGazeY}
              scale={charSettings.scale}
              appName={config.appName}
            />
          )}
        </div>

        <ControlDock
          isWalking={machine.state === 'WALKING'}
          alwaysOnTop={alwaysOnTop}
          settingsOpen={settingsOpen}
          visible={isHovering || settingsOpen || machine.state === 'REACTING'}
          shortcutLabel={shortcutLabel}
          onToggleWalk={handleToggleWalk}
          onOpenChat={handleOpenChat}
          onToggleSettings={handleToggleSettings}
          onToggleAlwaysOnTop={handleToggleAlwaysOnTop}
          onHide={handleHide}
          onExit={handleExit}
          onInteractiveEnter={handleInteractiveEnter}
          onInteractiveLeave={handleInteractiveLeave}
        />
      </div>
    </main>
  );
};
