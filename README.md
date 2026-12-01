# Aira — AI Humanoid Desktop Companion (Phase 2 — 3D VRM Humanoid)

> **Note:** `Aira` is a configurable temporary project name. You can rename the companion at any time by editing [`config/app.config.json`](config/app.config.json).

An open-source, zero-budget anime humanoid desktop companion for Windows 10/11 built with **Electron**, **React**, **TypeScript**, **Vite**, **Three.js**, and **`@pixiv/three-vrm`**, engineered to run smoothly on modest integrated-graphics laptops (e.g., Intel Core i5-8265U / Intel UHD Graphics 620 / 12 GB RAM).

---

## Features (Phase 1 + Phase 2)

- **Real 3D VRM Humanoid Renderer**: Loads both **VRM 0.x** and **VRM 1.0** `.vrm` anime character models directly inside the transparent Windows desktop overlay using Three.js and `@pixiv/three-vrm`.
- **Modular Procedural Animation & Expression System**: Supports all 13 companion states (`IDLE`, `WALKING`, `REACTING`, `DRAGGING`, `THINKING`, `TALKING`, `LISTENING`, `HAPPY`, `SAD`, `ANGRY`, `CONFUSED`, `SURPRISED`, `SLEEPING`) with natural breathing, blinking, cursor head/eye tracking, articulated walking stride, and smooth VRM blendshape/expression interpolation.
- **Character Import & Settings Panel (`⚙`)**:
  - Import `.vrm` files from your computer via the native Windows file picker (stored locally in your Electron `userData` folder).
  - Switch between multiple imported VRM characters, reload the active model, or switch back to the ultra-light **2D SVG fallback avatar** anytime.
  - Adjust character scale (`70%` – `140%`) and rendering quality (`Low` / `Balanced` / `High`), persisted automatically across restarts.
  - Inspect embedded VRM metadata (model title, VRM version, bone/expression counts, and license summary) and preview all emotional/animation states.
- **Automatic Graceful Fallback**: Starts cleanly with the lightweight Phase 1 2D SVG avatar if no VRM model is imported yet, and automatically falls back if a `.vrm` file fails to load or WebGL becomes unavailable.
- **Full Desktop Overlay Integration**: Transparent frameless window, smart click-through on empty pixels, click reactions & witty speech bubbles, smooth dragging clamped to usable desktop work areas, horizontal taskbar strolling with automatic edge turns, always-on-top toggle, Windows System Tray menu, and **`Ctrl + Shift + H`** hide/restore shortcut.

---

## Prerequisites

- **Windows 10 / 11**
- **Node.js** (v20+ recommended; tested with v24.x) and **npm**

---

## Installation & Running

1. Install dependencies:

   ```bash
   npm install
   ```

2. Run in development mode (Vite hot-reload + Electron desktop overlay):

   ```bash
   npm run dev
   ```

3. Or build and launch the production bundle locally:

   ```bash
   npm start
   ```

---

## How to Import a 3D VRM Character

1. Launch Aira (`npm run dev` or `npm start`).
2. Hover over the companion and click the **`⚙`** button on the bottom control dock (or right-click the **System Tray icon → Character Settings**).
3. Click **`+ Import .vrm`** and select any `.vrm` file on your PC.
4. Aira validates the file, copies it locally into your app profile (`%APPDATA%\ai-humanoid-desktop-companion\character-data\models\`), and renders it immediately in 3D.
5. Use the **Scale** slider, **Render Quality** selector, and **Animation & Mood Preview** chips to test expressions and poses, or click **2D Fallback** anytime to return to the ultra-light SVG avatar.

### Supported VRM Requirements

- **Format**: Standard `.vrm` binary (glTF 2.0 GLB) — supports both **VRM 0.x** and **VRM 1.0**.
- **Rig**: Standard VRM humanoid bone hierarchy (hips, spine, chest, neck, head, arms, legs; optional eye/shoulder/spring bones).
- **Expressions**: Standard VRM expression presets (`happy`/`joy`, `angry`, `sad`/`sorrow`, `surprised`, `relaxed`/`fun`, `blink`, `aa`, `ih`, `ou`). Missing expressions are skipped gracefully without errors.
- **Recommended Size for Intel UHD 620**: Under 25 MB and under ~30,000 triangles for best frame pacing (hard safety cap: 120 MB).

### Obtaining Legally Usable Free VRM Models (License Notes)

Aira does **not** bundle third-party proprietary models in this repository. Always check a model's license before redistributing or using it commercially (Aira displays the model's embedded VRM metadata inside **Character & 3D Settings**):

1. **VRoid Studio (Optional Free Tool by pixiv)** — Beginner-friendly anime character creator (no Blender required; exports `.vrm` directly):
   - Specific pixiv sample models explicitly marked **CC0** waive copyright completely (free for personal, commercial, and redistribution use).
   - Standard VRoid Studio preset models/assets are **not CC0** (pixiv retains base copyright), though pixiv's terms broadly permit personal and commercial use of exported characters (subject to VRoid terms—do not redistribute raw presets to build a competing character creator).
2. **VRoid Hub (`hub.vroid.com`)** — Large library of free community VRM models:
   - Licenses are set **per model** by each creator. Filter for models that allow download and verify each model's **Commercial Use**, **Modification**, and **Redistribution** flags before using.
3. **Official VRM Specification / `three-vrm` Sample Models** — Great for local developer testing:
   - `VRM1_Constraint_Twist_Sample.vrm` in [`pixiv/three-vrm`](https://github.com/pixiv/three-vrm) (`packages/three-vrm/examples/models/`)
   - `Seed-san.vrm` in [`vrm-c/vrm-specification`](https://github.com/vrm-c/vrm-specification) (`samples/Seed-san/vrm/`) — **Note:** Seed-san is governed by the **VRM Public License 1.0 / VirtualCast terms**, *not* CC0. Always verify its embedded metadata before any redistribution or commercial use.

---

## Performance Settings (Optimized for Intel UHD 620)

| Preset | Target FPS | Max DPR | Antialiasing | Best For |
| --- | --- | --- | --- | --- |
| **Low** | 24 FPS | `1.0x` | Off | Battery life / heavy multitasking |
| **Balanced** *(Default)* | 30 FPS | `1.25x` | On | Everyday use on Intel Core i5-8265U + UHD 620 |
| **High** | 45 FPS | `1.75x` | On | Crisper edges when plugged in |

Additional built-in optimizations:
- **Lazy-loaded 3D engine**: Three.js and `@pixiv/three-vrm` are code-split and only loaded when 3D VRM mode is active.
- **Zero shadow maps & zero heavy post-processing**: Uses a lightweight 2-light setup (`HemisphereLight` + `DirectionalLight`) with `powerPreference: 'low-power'`.
- **Automatic pause when hidden**: Rendering pauses completely when the companion is hidden to the System Tray.
- **Proper GPU resource disposal**: Switching or reloading VRM models calls `VRMUtils.deepDispose` to prevent texture/geometry memory leaks.

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts Vite dev server and launches the Electron overlay |
| `npm run build` | Builds both the code-split React/Three.js renderer (`dist/`) and Electron main/preload (`dist-electron/`) |
| `npm start` | Builds the project and launches Electron |
| `npm run typecheck` | Runs TypeScript checks for both renderer and Electron processes |
| `npm test` | Runs the Vitest unit test suite |

---

## Project Structure

```text
├── config/
│   └── app.config.json               # Configurable app name, window, movement & shortcut settings
├── electron/
│   ├── bounds.ts                     # Pure desktop work-area clamping & horizontal step math
│   ├── characterStore.ts             # VRM validation, local storage & persisted character settings
│   ├── config.ts                     # Runtime configuration loader with safe fallbacks
│   ├── main.ts                       # Electron main process, transparent window, IPC, tray & shortcut
│   ├── preload.ts                    # Context-isolated secure IPC bridge (window.companionAPI)
│   └── trayIcon.ts                   # Programmatic 32x32 PNG tray emblem
├── src/
│   ├── components/
│   │   ├── AnimeAvatar.tsx           # Lightweight 2D SVG fallback humanoid
│   │   ├── CharacterSettingsPanel.tsx# Compact VRM import, character switcher, scale & quality UI
│   │   ├── ControlDock.tsx           # Minimal hover dock (Walk/Stop, Settings, Pin, Hide, Exit)
│   │   ├── SpeechBubble.tsx          # Dark futuristic translucent speech/thought bubble
│   │   └── VrmCanvas.tsx             # Lazy-loaded transparent Three.js + three-vrm renderer
│   ├── config/
│   │   └── appConfig.ts              # Renderer config loader
│   ├── data/
│   │   └── personalityLines.ts       # Independent personality line bank (separate from renderer)
│   ├── state/
│   │   └── companionStateMachine.ts  # 13-state companion state machine
│   ├── styles/
│   │   └── companion.css             # Dark futuristic theme & compact settings styling
│   ├── types/
│   │   └── companion.ts              # Shared TypeScript definitions
│   ├── vrm/
│   │   ├── qualityPresets.ts         # Intel UHD 620 hardware rendering presets
│   │   ├── vrmAnimator.ts            # Procedural humanoid animation for all 13 states (VRM 0.x & 1.0)
│   │   ├── vrmExpressionController.ts# Smooth VRM expression/blendshape & blink controller
│   │   └── vrmLoader.ts              # GLTFLoader + VRMLoaderPlugin parser, auto-framing & disposal
│   ├── App.tsx                       # Overlay orchestration, click-through, drag & walking loop
│   └── main.tsx                      # React entry point
├── tests/                            # Vitest unit tests
├── DEVELOPMENT_STATUS.md             # Live phase tracker, completed features & next steps
└── README.md
```

---

## Dependencies & Zero-Budget Compliance

- **Runtime**: `react`, `react-dom`, `three` (MIT), `@pixiv/three-vrm` (MIT)
- **Development**: `electron`, `vite`, `@vitejs/plugin-react`, `typescript`, `@types/three`, `vitest`, `concurrently`, `wait-on`, `cross-env`
- All dependencies are strictly free and open-source.
