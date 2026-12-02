# Aira — Self-Contained AI Humanoid Desktop Companion (Windows)

> **Note:** `Aira` is a configurable temporary project name. Rename the companion in [`config/app.config.json`](config/app.config.json) and customize her persona inside **Chat & Brain → Personality**.

A standalone, zero-budget 3D anime humanoid AI desktop companion for Windows 10/11 designed for everyday users on modest integrated-graphics laptops (e.g., Intel Core i5-8265U / Intel UHD Graphics 620 / 12 GB RAM).

**End-user goal:** Download Aira → Install Aira → Open Aira → Complete optional in-app AI model setup → Talk to Aira — with **no separate Ollama, Python, Node.js, Git, or terminal setup required**.

---

## Self-Contained AI Engine Architecture

| Component | Technology | License | Role |
| --- | --- | --- | --- |
| **Desktop Shell & Overlay** | Electron + React + TypeScript + Vite | MIT | Transparent click-through desktop companion + Chat/Setup window + Process Manager |
| **3D Humanoid Renderer** | Three.js + `@pixiv/three-vrm` | MIT | VRM 0.x / 1.0 character rendering, 13-state procedural animations, facial expressions + 2D SVG fallback |
| **Bundled Local AI Runtime** | `ggml-org/llama.cpp` (`llama-server.exe` Windows CPU x64) | **MIT** | Hidden local inference server (`127.0.0.1:8766`) managed by Electron; isolated process so inference crashes never crash Aira |
| **Packaged AI Backend** | Python FastAPI + SQLite packaged via **PyInstaller** (`aira-backend.exe`) | MIT / GPLv2 w/ bootloader exception | Hidden local API (`127.0.0.1:8765`) handling personality, emotional inertia, conversations, privacy guard, and SQLite memory with zero system Python required |
| **On-Demand Local Models** | Curated **Apache-2.0** quantized GGUF models downloaded in-app | **Apache-2.0** | Stored in `%APPDATA%` outside install dir; verified with GGUF header + SHA-256 checksum |
| **Windows Installer** | `electron-builder` (NSIS) | MIT | Packages Electron + bundled `llama-server.exe` + bundled `aira-backend.exe`; preserves user models & memories across updates |

### Why This Architecture?
- **No external dependencies for end users**: `llama-server.exe` and `aira-backend.exe` are bundled inside `resources/` and automatically started/monitored/restarted/shut down invisibly (`windowsHide: true`) by Electron's [`EmbeddedRuntimeManager`](electron/runtimeManager.ts).
- **Process isolation & crash recovery**: Running `llama-server.exe` outside Electron's main process prevents native ABI breakage and ensures an OOM or model error never crashes Aira's desktop overlay.
- **Provider-independent**: Built-in `local_embedded` (`llama.cpp`) is the default, while optional **Ollama** and **OpenAI-compatible** providers remain pluggable in **Personality → Active Provider**.
- **Update-safe user data**: Downloaded `.gguf` models, imported `.vrm` characters, SQLite database (`aira_memory.db`), and settings are stored strictly in Electron's `userData` folder (`%APPDATA%\ai-humanoid-desktop-companion\`), outside the program installation folder (`deleteAppDataOnUninstall: false`).

---

## Curated Local Models (100% Apache-2.0 Commercial-Safe)

Models are **not** bundled inside the installer (keeping the installer compact). Instead, Aira's in-app **Models & Setup** tab inspects your CPU, RAM, and free disk space, recommends a safe model, asks explicit permission (showing exact size and `huggingface.co` source URL), downloads with live progress, verifies **GGUF magic header + SHA-256 checksum**, starts the built-in engine automatically, and offers a 1-click **Run Test Conversation**:

| Model | File Size | Min Total RAM | Est. Runtime RAM | License | Notes |
| --- | --- | --- | --- | --- | --- |
| **Qwen 2.5 0.5B Instruct (`Q4_K_M`)** | 469 MB | 4 GB | ~0.9 GB | **Apache-2.0** | Ultra-light, fastest download & CPU replies |
| **Qwen 2.5 1.5B Instruct (`Q4_K_M`)** *(Recommended)* | 1.04 GB | 8 GB | ~1.7 GB | **Apache-2.0** | Best balance of coding help, personality & CPU speed on 8–12 GB laptops |
| **SmolLM2 1.7B Instruct (`Q4_K_M`)** | 1.01 GB | 8 GB | ~1.7 GB | **Apache-2.0** | Conversational alternative by HuggingFaceTB |

> **License transparency note:** `Qwen2.5-3B-Instruct` was intentionally excluded from the default catalog because it uses the non-commercial *Qwen Research License* rather than Apache-2.0.

### Observed Local CPU Benchmark (Intel Core i5-8265U / 11.88 GB RAM / Integrated UHD 620)
Live side-by-side CPU benchmark using bundled `llama-server.exe` (`-c 4096 -t 4`) across a 4-turn identity, tool-calling, multi-step media, and recall test:

| Model (`Q4_K_M`, Apache-2.0) | Cold Startup | Peak RAM | Avg Speed | Single Tool JSON | Multi-Step Media Plan | Recommendation |
| --- | --- | --- | --- | --- | --- | --- |
| **Qwen 2.5 0.5B Instruct** | `3.35s` | `551.6 MB` | `31.16 tok/s` | Malformed syntax | Failed (hallucinated YouTube as app) | Keep for **4 GB RAM / ultra-low-memory** fallback only |
| **Qwen 2.5 1.5B Instruct** *(Default)* | `3.28s` | `1,758.5 MB` (~1.72 GB) | `12.08 tok/s` | **Exact JSON** | **Exact 2-step `open_url` + YouTube `search_web`** | **Best overall local default** for 8–12 GB laptops |

- **Hardware recommendation**: On an Intel Core i5-8265U with 12 GB RAM, **`Qwen 2.5 1.5B Instruct (Q4_K_M)`** at `4096` context is the sweet spot—accurate tool formatting, much stronger natural banter, ~1.72 GB RAM footprint, and responsive `~12 tok/s` live streaming. Larger 3B+ models run noticeably slower on 15W mobile CPUs without a dedicated GPU, while `0.5B` remains installed as an ultra-lightweight fallback. For complex multi-file coding or deep reasoning, users can connect Gemini, OpenAI, or Claude in **Providers**.

---

## Developer Setup & Building the Windows Installer

### 1. Prerequisites (Developers Only — End Users Need None of These)
- Windows 10 / 11
- Node.js (v20+) & npm
- Python (3.11+)

### 2. Install Development Dependencies

```bash
npm install
python -m venv backend\.venv
.\backend\.venv\Scripts\pip.exe install -r backend\requirements.txt pyinstaller
```

### 3. Fetch Bundled `llama.cpp` Runtime & Package Standalone Backend

```bash
# Downloads official MIT ggml-org/llama.cpp Windows x64 CPU llama-server.exe + DLLs
npm run fetch:runtime

# Packages FastAPI backend into build-resources/backend/aira-backend/aira-backend.exe
npm run build:backend
```

### 4. Run in Development or Build the Windows NSIS Installer

```bash
# Development mode (Electron auto-manages backend & local llama-server.exe)
npm run dev

# Build full standalone Windows NSIS installer -> release/Aira-Setup-0.4.0.exe
npm run dist:win
```

### Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Runs Vite + Electron (Electron auto-starts local backend & built-in `llama-server.exe`) |
| `npm run fetch:runtime` | Downloads MIT `ggml-org/llama.cpp` Windows CPU binaries into `build-resources/runtime/` |
| `npm run build:backend` | Builds standalone `aira-backend.exe` via PyInstaller into `build-resources/backend/` |
| `npm run build` | Builds React/Three.js renderer (`dist/`) and Electron main/preload (`dist-electron/`) |
| `npm run dist:win` | Builds full Windows NSIS installer (`release/Aira-Setup-0.4.0.exe`) |
| `npm run typecheck` | Runs TypeScript checks for renderer & Electron |
| `npm test` | Runs Vitest unit tests (40 tests across 9 suites) |
| `npm run test:backend` | Runs Python pytest suite (18 backend, provider, privacy, tool-calling, proactive & A–J tests) |

---

## Intelligence 2.0 — Conversational Reasoning & Multi-Step Orchestration

- **Structured Intent & Continuity Planner (`backend/app/planner.py`)**: Classifies each turn (`conversation`, `open_application`, `file_folder`, `browser_navigation`, `web_search`, `play_media`, `multi_step`, `follow_up`, `clarification`, `correction`), prevents treating full natural-language sentences as application names, and resolves follow-ups and pending intentions (e.g., *"I want to listen to a song"* → *"Perfect by Ed Sheeran"*; *"Open Edge"* → *"Search for Laravel tutorials"*; *"Actually, Shape of You instead"*).
- **Persistent Working State & Verified Action Feedback**: SQLite tracks per-conversation working state (`preferred_user_name`, `pending_intent`, `last_opened_app`, `last_media_query`, `last_action_summary`) and ingests verified step outcomes from Electron (`POST /api/conversations/{id}/action-feedback`) so Aira never falsely claims unverified actions or music playback succeeded.
- **Sequential Multi-Step Plan Execution**: Electron's `SafeAutomationManager` executes up to 5 allowlisted steps sequentially, pauses cleanly for explicit confirmation when required, resumes remaining steps upon approval, stops immediately on failure, and supports Google & YouTube browser searches (`search_web` with `engine: "google" | "youtube"`).
- **Per-Message Provider Diagnostics & Graceful Quota Handoff**: Every assistant reply displays which provider and model handled it (`Gemini · gemini-2.5-flash` or `Local AI · Qwen 2.5 1.5B`). If a cloud provider hits quota (`429`), Aira preserves history & working state and offers a 1-click **Switch to Local AI & Continue** without duplicating turns or falsely equating local and cloud reasoning depth.
- **Anti-Repetition Personality Discipline**: Preserves Aira's playful, witty, independent tone without asking repetitive project questions or forcing unnecessary follow-up questions after simple desktop actions.

---

## Situational Awareness & Proactive Companion (Phase 6 — Opt-In)

Aira includes an optional, privacy-first **Context Awareness Engine** (`Chat → Context`) that lets her notice basic local desktop context and react naturally without interrupting you.

### How It Works (Metadata Only)
- **Foreground Application Metadata** (`electron/context/windowsForeground.ts`): Uses a single lightweight hidden Win32 helper (`GetForegroundWindow` + `GetWindowThreadProcessId` + `ProcessName` + `GetWindowRect`/`GetMonitorInfo`, `~2ms` per 4-second poll, ~0% idle CPU) to detect only the active executable name (e.g., `VS Code`, `Microsoft Edge`, `Steam`, `Zoom`), its general category (`coding`, `browser`, `game`, `meeting`, etc.), active duration, and whether it is fullscreen.
- **OS Idle & Return Detection**: Uses Electron's native `powerMonitor.getSystemIdleTime()` (Win32 `GetLastInputInfo`, zero keystroke capture) to detect `active`, `briefly_idle`, `away`, and `USER_RETURNED`.
- **Anti-Annoyance Controls**: Configurable interaction frequency (`Low` / `Medium` / `High`), minimum cooldown, per-event cooldown, adaptive backoff when dismissed, **Quiet Hours** (supports overnight windows like `22:00–08:00`), **Do Not Disturb**, automatic **Fullscreen suppression**, and **Meeting app suppression**.
- **Desktop Presence & Active Indicator**: Gently maps context events to existing VRM states (`HAPPY`/`SURPRISED` on return, `SLEEPING` when away, `CONFUSED`/curious on new apps, `REACTING` for games, `LISTENING` when Chat opens) with a 12-second anti-jitter throttle and a clear **Aware / DND** indicator pill on the desktop overlay (click to pause immediately).

### Mandatory Privacy Model
- **Opt-In by Default**: Disabled (`enabled: false`) until explicitly turned on in **Chat → Context**, and pauseable in 1 click.
- **Strictly Never Collected**: No window titles, no keystrokes, no screenshots, no clipboard contents, no browser URLs or page contents, and no microphone input.
- **Local-Only & Separate from Automation**: Contextual history stays strictly in local RAM (clearable anytime with **Clear History**), is never uploaded or used to train models, never silently calls external cloud APIs (`allowExternalAiForProactive: false` by default), never auto-saves activity to long-term memory, and **never triggers Desktop Automation actions**.

---

## Safe Windows Desktop Automation (Phase 5)

Aira can perform controlled Windows desktop actions through a **strict 6-action allowlist** executed exclusively by Electron's main process (`SafeAutomationManager`). The LLM **never** executes PowerShell, CMD, Python, or arbitrary shell commands—it only proposes structured JSON tool actions that Electron validates against user permissions.

### Supported Actions
1. **`open_application`** — Dynamically discovers installed Windows apps (`Calculator`, `Notepad`, `Visual Studio Code`, `Google Chrome`, `Microsoft Edge`, Start Menu shortcuts, and user-added custom `.exe`/`.lnk` apps) with zero hardcoded developer paths.
2. **`open_folder`** — Opens `Downloads`, `Documents`, `Desktop`, `Pictures`, `Music`, `Videos`, or any user-approved folder in File Explorer.
3. **`open_file`** — Opens non-executable files inside approved folders using their default Windows app (blocks `.exe`, `.bat`, `.cmd`, `.ps1`, `.vbs`, `.msi`, `.js`, etc., and requires confirmation by default and always for sensitive files like `.env` or `.db`).
4. **`search_files`** — Read-only bounded filename search inside user-approved directories with clickable results and abort/cancel support.
5. **`open_url`** — Opens strictly validated `http:`/`https:` URLs in the default browser (blocks `javascript:`, `file:`, `data:`, `vbscript:`, etc.).
6. **`search_web`** — Opens a Google search query in the default browser.

### Automation Permissions UI (`Chat → Actions`)
- Master **Enable / Disable Desktop Automation** toggle and red **Emergency Stop** button (immediately aborts active searches and cancels all pending confirmations).
- Per-capability **Allow** and **Confirm** toggles for all 6 actions.
- **Pending Confirmations** review queue (both inline in Chat bubbles and in the `Actions` tab) with **Approve & Run** / **Cancel**.
- **Approved Directories** manager (`+ Add Folder`) and **Recognized / Custom Applications** manager (`+ Add App`, filter, and quick launch).
- Persistent **Action Log** showing every executed, pending, denied, cancelled, and failed action with timestamps and a **Clear Log** control.

---

## Multi-Provider AI Hub (Bring Your Own Key — Optional)

Aira uses its **free built-in Local AI (`llama.cpp`)** by default. Inside **Chat (`💬`) → Providers**, users can optionally connect their own API keys for official providers and hot-switch without restarting Aira:

1. **Local AI (Default)** — Free, private, offline via bundled `llama-server.exe`.
2. **OpenAI API** — Official `api.openai.com/v1` (`Authorization: Bearer`, live `/models` discovery + streaming SSE).
3. **Google Gemini Developer API** — Official `generativelanguage.googleapis.com/v1beta` (`x-goog-api-key` HTTP header, never in URLs; live `/models` discovery + SSE streaming).
4. **Anthropic Claude API** — Official `api.anthropic.com/v1/messages` (`x-api-key` + `anthropic-version: 2023-06-01`, live `/models` discovery + SSE streaming).
5. **Custom Provider** — Any OpenAI-compatible HTTP endpoint (LM Studio, vLLM, Groq, OpenRouter, etc.).

### BYOK Security, Cost & Identity Guarantees
- **OS-Encrypted Credential Storage**: API keys are encrypted via **Electron `safeStorage` (Windows DPAPI)** inside Electron's main process (`aira-credentials.enc.json`). Keys are **never** returned to the React renderer, **never** logged, **never** saved in SQLite, and **never** transmitted to any Aira-owned server. If OS encryption is unavailable, Aira refuses to store keys in plaintext.
- **Explicit Cost & Privacy Disclosure**: Before storing an external key, Aira clearly discloses that external providers may bill per token (separately from consumer subscriptions like ChatGPT Plus, Gemini Advanced, or Claude Pro) and process conversations under their own privacy policies.
- **Consistent Identity Across Providers**: Personality traits, simulated emotional state, conversation history, and user-approved SQLite memories remain completely provider-independent.
- **Graceful Fallback (No Silent External Switching)**: If an external provider fails (invalid key, insufficient credits, rate limit, unsupported model, or offline network), Aira surfaces a clear error and offers a 1-click **Switch Back to Free Local AI** button—never silently sending private local chats to an external API.

---

## Privacy, Memory & Security

- **Local-only networking by default**: `aira-backend.exe` binds to `127.0.0.1:8765`; `llama-server.exe` binds to `127.0.0.1:8766`.
- **Transparent external connections**: The only outbound connection during setup is the permission-gated model download from `huggingface.co` (exact URL shown before downloading).
- **User-approved SQLite memory**: Aira never silently saves every message; sensitive credentials (passwords, API keys, JWT/GitHub tokens, private keys, payment numbers) are blocked automatically.
- **No arbitrary shell execution**: The AI never runs PowerShell, CMD, or arbitrary commands; desktop actions are strictly limited to Electron's 6 allowlisted, permission-checked handlers (`shell: false`).
