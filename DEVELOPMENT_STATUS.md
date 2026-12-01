# Development Status

## Current Phase
- **Phase 2 — Real 3D Humanoid Character** (Completed & Verified)

## Verified Checks (Phase 2)
- `npm run typecheck`: Passed (0 errors across renderer & Electron TypeScript configs)
- `npm test`: Passed (5 test suites, 21/21 unit tests passing via Vitest — covering bounds clamping, state machine transitions, personality responses, VRM storage/validation, and procedural 3D pose/expression mapping)
- `npm run build`: Passed cleanly with code-split chunks (`index` 81 kB gzipped; lazy `VrmCanvas` 18.3 kB, `three-vrm` 37.7 kB, `three` 144.1 kB gzipped; zero warnings)
- `.\node_modules\.bin\electron.cmd . --smoke-test`: Passed (`[SMOKE_TEST_OK] Aira overlay window loaded cleanly.`, exit code 0) — verified transparent overlay & 2D fallback mode
- `.\node_modules\.bin\electron.cmd . --smoke-test-vrm=<VRM1_Constraint_Twist_Sample.vrm>`: Passed (`[VRM_SMOKE_OK] Loaded VRM "VRM1_Constraint_Twist_Sample" (1.0, 54 bones, 18 expressions).`, exit code 0) — verified real 10.27 MB VRM 1.0 binary import, parsing, humanoid rig detection, expression detection, and transparent WebGL rendering inside Electron

---

## Completed Features

### Phase 1 — Desktop Prototype
- [x] Project scaffolding with Electron, React, TypeScript, and Vite
- [x] Centralized configurable identity & settings (`config/app.config.json`)
- [x] Transparent, frameless, always-on-top Windows desktop overlay window (`electron/main.ts`)
- [x] DPI-safe window positioning (`setBounds`) and desktop work-area clamping above the taskbar (`electron/bounds.ts`)
- [x] Smart mouse click-through on transparent overlay regions (`setIgnoreMouseEvents`)
- [x] Context-isolated preload IPC bridge (`electron/preload.ts`)
- [x] Lightweight original SVG anime-style female humanoid (`src/components/AnimeAvatar.tsx`)
- [x] Idle & walking animations, horizontal desktop movement, dragging, click reactions, speech bubbles
- [x] Minimal floating control dock, programmatic Windows System Tray icon/menu, and `Ctrl+Shift+H` shortcut

### Phase 2 — Real 3D Humanoid Character
- [x] Installed and integrated `three` (`^0.187.0`), `@pixiv/three-vrm` (`^3.6.0`), and `@types/three`
- [x] Secure local VRM file import via Electron native file dialog + GLB magic header validation (`electron/characterStore.ts`)
- [x] Local persistence of imported characters, active avatar mode, scale, and render quality in Electron `userData`
- [x] Modular VRM loader supporting VRM 0.x & VRM 1.0 (`src/vrm/vrmLoader.ts`) with vertex/skeleton optimization, auto-height framing, VRM metadata extraction, and `VRMUtils.deepDispose` GPU cleanup
- [x] Expanded companion state machine (`src/state/companionStateMachine.ts`) supporting all 13 states: `IDLE`, `WALKING`, `REACTING`, `DRAGGING`, `THINKING`, `TALKING`, `LISTENING`, `HAPPY`, `SAD`, `ANGRY`, `CONFUSED`, `SURPRISED`, `SLEEPING`
- [x] Procedural 3D humanoid bone animator (`src/vrm/vrmAnimator.ts`) handling breathing, walking stride, head/eye cursor tracking, and all 13 states with automatic VRM 0.x vs VRM 1.0 normalized-bone axis handling
- [x] Smooth VRM facial expression & blink controller (`src/vrm/vrmExpressionController.ts`) connected to Aira's independent personality logic
- [x] Lazy-loaded transparent WebGL renderer (`src/components/VrmCanvas.tsx`) tuned for Intel UHD Graphics 620 (`Low` 24 FPS / `Balanced` 30 FPS / `High` 45 FPS, capped DPR, no shadows, auto-pause when hidden, WebGL context-loss fallback)
- [x] Compact **Character & 3D Settings** popover (`src/components/CharacterSettingsPanel.tsx`) accessible from the dock (`⚙`) and System Tray
- [x] Preserved 2D SVG avatar as an automatic & manual fallback with updated expression support
- [x] Unit tests for character storage/validation and VRM pose/expression integration + real Electron VRM 1.0 load verification

---

## Remaining Tasks (Roadmap)

- [ ] **Phase 3 — AI Integration**: Python + FastAPI backend, provider-independent LLM interface (Ollama local default), personality engine, conversation context management, minimal chat panel, and SQLite memory system with full user privacy controls.
- [ ] **Phase 4 — Voice**: Local Whisper-compatible STT, Piper TTS, microphone controls, voice interruption, listening/talking states, and audio-driven lip sync.
- [ ] **Phase 5 — Computer Automation**: Allowlisted tool execution system, app launcher, file search, confirmation prompts for sensitive actions, action logging, and emergency stop.
- [ ] **Phase 6 — Independent Behaviour**: Autonomous idle planner, mood management, contextual reactions, and user-controlled proactive greetings.
- [ ] **Phase 7 — Optimization & Release**: Intel UHD 620 profiling, Windows installer packaging, startup option, error hardening, license audit, and GitHub release.

---

## Known Bugs & Limitations (Phase 2)

1. **No Bundled Third-Party VRM Model**: To strictly respect asset licenses and keep the repository lightweight, no third-party `.vrm` model is bundled. Aira launches with the 2D SVG fallback until the user imports a `.vrm` file via `⚙ → + Import .vrm`.
2. **Procedural 3D Animations Only**: Walking, idling, and emotional motions currently use smooth procedural humanoid bone animation rather than external `.vrma` / Mixamo mocap clips. External animation clip loading can be layered onto `vrmAnimator` later if desired.
3. **Procedural Talking Mouth Motion**: The `TALKING` state currently uses rhythmic procedural `aa`/`ih`/`ou` blendshapes as a preview; true audio-driven lip synchronization arrives in Phase 4.
4. **Scripted Personality Responses**: Speech bubbles still use the local personality line bank (`src/data/personalityLines.ts`) until the FastAPI + Ollama AI brain arrives in Phase 3.
5. **Single-Monitor Horizontal Walking**: Horizontal walking clamps to whichever monitor the companion is currently on (she can still be dragged onto secondary monitors).

---

## Required Dependencies

### Runtime (Installed via `npm install`)
- `react`, `react-dom`
- `three` (`^0.187.0`)
- `@pixiv/three-vrm` (`^3.6.0`)

### Development & Testing
- `electron`, `vite`, `@vitejs/plugin-react`, `typescript`, `@types/three`, `vitest`, `concurrently`, `wait-on`, `cross-env`

---

## Next Implementation Step

Begin **Phase 3 — AI Integration**:
1. Create a lightweight Python + FastAPI local backend (`backend/`) with a provider-independent LLM interface (Ollama local default, configurable for external providers later with no hardcoded keys).
2. Separate personality prompting/configuration from provider calls so Aira keeps her witty, independent persona and returns structured emotion hints that drive Phase 2's VRM expressions and states.
3. Add SQLite persistence for conversation history, user preferences, and user-approved memories (viewable, deletable, clearable, toggleable) alongside a compact, unobtrusive chat panel.
