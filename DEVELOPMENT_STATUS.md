# Development Status

## Current Phase
- **Phase 6 — Situational Awareness & Proactive Companion** (Completed & Verified on branch `safe-windows-desktop-automation`; Interactive `WinSta0\Default` Live Foreground Switch Check, Clean-PC Installer Verification, & Live Paid Cloud API Key Verification Pending)

## Verified Checks (Phase 6)
- `npm run typecheck`: Passed (`0` errors across renderer & Electron TypeScript configs)
- `npm test`: Passed (**9 Vitest suites, 40/40 unit tests passing** — including `tests/contextAwareness.test.ts` covering opt-in default disabled state, paused state, metadata-only app classification, foreground changes, coding/long-coding/game/browser/meeting detection, brief & away idle + return detection, quiet hours (overnight & daytime), fullscreen suppression, Do Not Disturb, cooldown throttling, adaptive dismissal backoff, separate settings persistence, and instant history clearing)
- `.\backend\.venv\Scripts\pytest.exe -c backend/pytest.ini -v`: Passed (**18/18 Python tests passing** in `3.81s` — including `backend/tests/test_proactive.py` verifying zero external cloud API calls when `allow_external_ai=False`, non-repeating contextual personality variation, local AI proactive generation, and zero automatic writes to SQLite long-term memory)
- `npm run build`: Passed cleanly (`dist/` + `dist-electron/` compiled with zero warnings/errors)
- Electron runtime smoke test (`.\node_modules\.bin\electron.cmd . --smoke-test`): Passed (`[SMOKE_TEST_OK] Aira overlay window loaded cleanly.`, exit code `0`)
- **Real Windows Sensor Verification & Honest Environment Limitation**:
  - Compiled `WindowsForegroundDetector` (persistent hidden Win32 C# P/Invoke helper) starts cleanly (`~786ms`), polls in **`2.0–3.3ms`**, returns strictly `{ processName, isFullscreen }` (no window titles, URLs, or keystrokes), and terminates cleanly on pause/shutdown.
  - Electron `powerMonitor.getSystemIdleTime()` returned live OS idle seconds (`1s`) inside Electron on Windows 11.
  - **Honest limitation**: This automated CLI environment executes on an isolated Windows Desktop object (`WinSta0\exebox-...`) rather than the user's interactive `WinSta0\Default` desktop, so `GetForegroundWindow()` returns `0` inside the runner. Interactive foreground app-switch verification (`VS Code`, `Edge`, fullscreen games) should be confirmed by running `npm run dev` on the normal Windows desktop.

### Verified Checks (Intelligence 2.0 — Preserved)
- `npm run typecheck`: Passed (`0` errors across renderer & Electron TypeScript configs)
- `npm test`: Passed (**8 Vitest suites, 35/35 unit tests passing** — including multi-step `executeActionPlan` / `confirmPendingPlanStep` / stop-on-error / YouTube search URL validation in `tests/automation.test.ts`)
- **Mocked Multi-Turn & Provider Test Suite** (`.\backend\.venv\Scripts\pytest.exe -c backend/pytest.ini -v`): Passed (**17/17 Python tests passing** in `3.72s`) — explicitly covers all **Scenarios A–J** in `backend/tests/test_intelligence_2_0.py`:
  - **A**: User identity + preferred nickname extraction & retention (`Chela` / `Chelaka Rathnayake`)
  - **B & C**: Notepad & Calculator single-step launching + verified action feedback into SQLite working state
  - **D**: Pending media intention (*"I want to listen to a song"* → clarification → *"Perfect by Ed Sheeran"* → YouTube search)
  - **E**: Multi-step media plan (*"Open YouTube and play Perfect by Ed Sheeran"* → `open_url` + YouTube `search_web`, never treated as an app name)
  - **F**: Open VS Code → coding follow-up retaining VS Code & user nickname context with zero false tool calls
  - **G**: Mid-conversation switch from Gemini (`429` quota error) → Local AI preserving history, working state, distinct per-message provider diagnostics, and zero duplicate user messages in SQLite
  - **H**: Unrelated casual question after a desktop action with anti-project-spam prompt enforcement
  - **I**: Multi-step instructions (*"Open Notepad and open Calculator"*) + browser follow-up (*"Open Edge"* → *"Search for Laravel tutorials"*)
  - **J**: Mid-conversation corrections (*"Actually, Shape of You instead"*, *"Wait, open Calculator instead"*)
- **Live Local CPU Model Benchmark (`llama-server.exe`, `-c 4096 -t 4`, Intel Core i5-8265U / 11.88 GB RAM)**:
  - `Qwen 2.5 0.5B Instruct (Q4_K_M)`: `3.35s` startup, `551.6 MB` RAM, `31.16 tok/s`, **failed** JSON tool syntax & hallucinated YouTube as an app, forgot nickname after 3 turns
  - `Qwen 2.5 1.5B Instruct (Q4_K_M)` (downloaded & SHA-256 verified): `3.28s` startup, `1,758.5 MB` RAM (~1.72 GB), `12.08 tok/s`, **passed** exact JSON `[tool:...]` & 2-step `[plan:...]` generation; active local default upgraded to `1.5B` at `4096` context while preserving `0.5B`
- **Live End-to-End Pipeline Check against Live `Qwen 2.5 1.5B`**: Verified FastAPI + SQLite + live `llama-server.exe` across Identity (A), Pending Song Clarification & Follow-up (D), and Recall (H); caught and fixed prompt function-echoing and nickname clarity in `personality.py` & `tools.py`
- `npm run build` & Electron runtime smoke test (`.\node_modules\.bin\electron.cmd . --smoke-test`): Passed (`[SMOKE_TEST_OK] Aira overlay window loaded cleanly.`, exit code `0`)
- **Honest Note on Live Cloud APIs**: Gemini/OpenAI/Anthropic multi-turn handoff (Scenario G) was verified with mocked official HTTP/SSE adapters; live cloud calls require user-supplied BYOK keys.

### Verified Checks (Phase 5 — Preserved)
- `npm run typecheck`: Passed (`0` errors across renderer & Electron TypeScript configs)
- `npm test`: Passed (**8 Vitest suites, 34/34 unit tests passing** — including `tests/automation.test.ts` covering URL protocol filtering, dynamic Windows app discovery & alias matching, approved-directory containment & traversal blocking, executable extension blocking, sensitive-file forced confirmation, confirmation approval/cancellation, Emergency Stop, permission denial, and persistent action logs)
- `.\backend\.venv\Scripts\pytest.exe -c backend/pytest.ini -v`: Passed (**15/15 Python tests passing** in `1.91s` — including `backend/tests/test_tools.py` verifying structured `[tool:{...}]` JSON parsing/stripping, rejection of forbidden actions like `run_shell`/`powershell`/`delete_file`, safe deterministic fallback for small local models, and clean SSE streaming without leaking raw tool JSON)
- Real Windows OS Integration Verification (`verify_windows_automation.cjs` against compiled `dist-electron/automation/automationManager.js`): Passed all 8 live checks:
  1. Dynamically discovered **67 Windows applications** on this PC (`Calculator`, `Notepad`, `Microsoft Edge`, Start Menu apps, etc.) with zero hardcoded paths
  2. Actually launched Windows **Notepad** (`C:\WINDOWS\System32\notepad.exe`, `shell: false`), verified live process spawn, and cleaned up cleanly
  3. Searched a real temporary approved directory and matched `aira-phase5-sample.txt`
  4. Enforced confirmation on `open_file`, opened the real `.txt` file after approval, and cleaned up cleanly
  5. Rejected invalid app name (`NonExistentAppXYZ999`) with a clean error message
  6. Blocked unapproved system file path (`C:\Windows\win.ini`)
  7. Blocked execution when capability permission was disabled (`status: denied`)
  8. Cancelled pending confirmation cleanly without launching
- `npm run build`: Passed cleanly (`dist/` + `dist-electron/` compiled with zero warnings/errors)
- Electron runtime smoke test (`.\node_modules\.bin\electron.cmd . --smoke-test`): Passed (`[SMOKE_TEST_OK] Aira overlay window loaded cleanly.`, exit code `0`)

### Verified Checks (Phase 3.6 — Preserved)
- `npm run typecheck`: Passed (`0` errors across renderer & Electron TypeScript configs)
- `npm test`: Passed (**7 Vitest suites, 29/29 unit tests passing** — including `tests/credentialStore.test.ts` verifying encrypted storage, zero plaintext on disk, fail-closed rejection when `safeStorage` is unavailable, key replacement, and deletion)
- `.\backend\.venv\Scripts\pytest.exe -c backend/pytest.ini -v`: Passed (**9/9 Python tests passing** in `2.93s` — covering OpenAI, Google Gemini, Anthropic Claude, and Custom OpenAI-compatible adapters with mocked official HTTP/SSE responses, invalid keys, credit/quota/rate-limit/model errors, live model filtering, hot provider switching preserving SQLite memory & Aira's personality system prompt, `can_fallback_to_local` signaling, and zero API key bytes inside SQLite)
- `npm run build`: Passed cleanly with code-split chunks (`ChatApp` 11.20 kB gzipped; zero warnings)
- Electron runtime smoke test (`.\node_modules\.bin\electron.cmd . --smoke-test`): Passed (`[SMOKE_TEST_OK] Aira overlay window loaded cleanly.`, exit code `0`)
- **Honest Note on Live External API Testing**: All external provider adapters (OpenAI, Google Gemini, Anthropic Claude, Custom OpenAI-compatible) were verified against mocked official HTTP/SSE responses (`httpx.MockTransport`). Live end-to-end calls against paid OpenAI/Gemini/Anthropic servers require user-supplied credentials and have not been run with live keys here.

### Previous Self-Contained Engine Benchmarks (Preserved)
- `npm run typecheck`: Passed (`0` errors across renderer & Electron TypeScript configs)
- `npm test`: Passed (**6 Vitest suites, 27/27 tests passing** — bounds clamping, side-by-side settings layout, state machine, personality lines, VRM store/validation, VRM animation/expressions, hardware recommendation, GGUF header & SHA-256 verification)
- `.\backend\.venv\Scripts\pytest.exe -c backend/pytest.ini -v`: Passed (**5/5 Python tests passing** in `1.70s`)
- `npm run fetch:runtime`: Passed — downloaded official MIT `llama-b12887-bin-win-cpu-x64.zip` (`24.3 MB`) and extracted `llama-server.exe` + CPU backend DLLs into `build-resources/runtime/`
- `npm run build:backend`: Passed — PyInstaller `6.22.3` built standalone `build-resources/backend/aira-backend/aira-backend.exe` (`console=False`)
- End-to-End Self-Contained Local Inference Benchmark (Intel Core i5-8265U / 11.88 GB RAM / zero Ollama / zero system Python):
  - Verified `Qwen2.5-0.5B-Instruct (Q4_K_M)` GGUF header + exact SHA-256 checksum
  - Booted standalone `aira-backend.exe` (`77.7 MB` RAM) + bundled `llama-server.exe` (`540.3 MB` RAM) in `10.61s`
  - Confirmed `/api/health` (`provider: local_embedded`, `ok: true`), SQLite memory injection (`memories_used: 1`), real CPU-generated reply (`200 OK`), and clean process tree termination

## Pending Clean-Environment Verification (Required Before Claiming Production Self-Contained Distribution)
Per Requirement 9, the following checks must be executed on a **clean Windows 10/11 PC or Windows Sandbox** with **no Python, Ollama, or Node.js installed**:
- [ ] Run `release/Aira-Setup-0.4.0.exe` and verify clean installation
- [ ] Launch Aira from Start Menu / Desktop shortcut with zero visible terminals
- [ ] Verify `aira-backend.exe` starts automatically and reports online
- [ ] Download a GGUF model through **Models & Setup**, verify progress bar + SHA-256 check + automatic `llama-server.exe` startup
- [ ] Run a live chat conversation & verify SQLite memory persistence
- [ ] Quit Aira and verify zero lingering `llama-server.exe` or `aira-backend.exe` processes in Task Manager
- [ ] Restart Windows and verify startup setting + preserved models, conversations, and memories

---

## Completed Features

### Phase 1 — Desktop Prototype
- [x] Transparent frameless Windows overlay, click-through, DPI-safe positioning, horizontal walking, dragging, speech bubbles, System Tray, `Ctrl+Shift+H` shortcut.

### Phase 2 — Real 3D Humanoid Character
- [x] Three.js + `@pixiv/three-vrm` VRM 0.x/1.0 loader, local file import & persistence, 13-state procedural humanoid animator, facial expressions, side-by-side Character & 3D Settings (`⚙`), Intel UHD 620 quality presets, and 2D SVG fallback.

### Phase 3 — AI Brain, Personality, Memory & Self-Contained Local Engine
- [x] Local FastAPI backend + SQLite persistence (conversations, summaries, user-approved memories, settings, emotional state) + credential privacy blocker
- [x] Provider-independent LLM layer (`local_embedded` default + optional `ollama` and `openai_compatible` adapters)
- [x] Independent configurable personality & persistent 8-emotion inertia engine wired to live VRM states (`THINKING` → `TALKING` → emotional reaction + desktop speech bubble)
- [x] Dedicated Chat, Models & Setup, Memory, and Personality window (`💬`) keeping Aira visible on desktop
- [x] Hardware detector (`electron/hardware.ts`) inspecting CPU, RAM, and free disk space
- [x] Verified **Apache-2.0** GGUF model catalog (`electron/modelCatalog.ts`) and in-app **Model Manager** (`electron/modelManager.ts`) with progress tracking, cancel support, GGUF header + SHA-256 verification, switching, and deletion
- [x] Hidden child-process lifecycle manager (`electron/runtimeManager.ts`) for bundled `llama-server.exe` + standalone `aira-backend.exe` with health checks, crash recovery, manual Start/Stop engine controls, and process-tree cleanup on exit
- [x] PyInstaller standalone backend packaging (`backend/aira-backend.spec`, `scripts/build-backend.mjs`)
- [x] Reproducible `llama.cpp` Windows CPU runtime fetcher (`scripts/fetch-llama-runtime.mjs`)
- [x] Windows NSIS installer configuration (`electron-builder.yml`) + Windows startup toggle (`app.setLoginItemSettings`)

### Phase 3.6 — Multi-Provider AI Hub (BYOK)
- [x] Individual official provider adapters: `openai_provider.py`, `gemini_provider.py`, `anthropic_provider.py`, `openai_compatible_provider.py`, plus default `local_embedded_provider.py`
- [x] Main-process encrypted BYOK credential store (`electron/credentialStore.ts`) using Electron `safeStorage` (Windows DPAPI) with fail-closed plaintext refusal
- [x] Loopback-only per-request credential header (`X-Aira-Provider-Key`) — zero keys in React renderer, zero keys in logs, zero keys in SQLite
- [x] Official `/models` live discovery + `/api/providers/test` validation endpoints + structured error codes (`invalid_api_key`, `insufficient_credits`, `rate_limit`, `unsupported_model`, `network_unavailable`, `service_unavailable`)
- [x] **AI Provider Hub UI** (`src/chat/ProviderHubTab.tsx`) with 5 provider cards, hot provider switching without restart, explicit cost & privacy transparency disclosures, and 1-click fallback to Free Local AI (never silently switching to external services)
- [x] Automated tests covering all adapters, streaming, errors, provider switching with preserved memory/personality, credential encryption/deletion, and zero SQLite leakage

### Phase 5 — Safe Windows Desktop Automation
- [x] Dynamic Windows application discovery (`electron/automation/appDiscovery.ts`) scanning System32, standard install folders, Start Menu `.lnk` shortcuts, and user-selected custom apps with alias/fuzzy matching (zero hardcoded developer paths)
- [x] Safe file & folder controller (`electron/automation/fileActions.ts`) supporting `Downloads`, `Documents`, `Desktop`, approved folders, non-executable default-app file opening, bounded cancellable file search, path-traversal blocking, and sensitive-file detection
- [x] Safe browser actions (`electron/automation/browserActions.ts`) allowing only `http:`/`https:` URLs and Google searches while blocking `javascript:`, `file:`, `data:`, and other dangerous protocols
- [x] Central `SafeAutomationManager` (`electron/automation/automationManager.ts`) enforcing master switch, per-capability allow/deny & confirmation policies, pending confirmation queue, Emergency Stop, and persistent action log (`automation-permissions.json` & `automation-action-log.json`)
- [x] Structured AI tool-calling (`backend/app/tools.py`, `backend/app/schemas.py`, `backend/app/personality.py`, `backend/app/main.py`) with 6-action allowlist, forbidden shell-action stripping, clean SSE streaming without leaking tool JSON, and deterministic fallback for small local models
- [x] **Automation Permissions UI** (`src/chat/AutomationTab.tsx`) + inline Chat confirmation/result/search-hit cards (`src/chat/ChatApp.tsx`) + VRM expression & speech-bubble reactions

### Intelligence 2.0 — Conversational Reasoning & Multi-Step Tool Orchestration
- [x] Full pipeline audit & root-cause diagnosis prior to changes
- [x] Structured intent planner (`backend/app/planner.py`) with safe app entity filtering, media intent (`open_url` + YouTube `search_web`), pending-intention tracking, follow-up & correction resolution, and user identity/nickname extraction
- [x] Persistent SQLite working state (`working_state_json`), per-message diagnostics (`provider`, `model`, `intent`), duplicate-turn prevention on cloud quota retry, identity-boosted memory retrieval, and `/api/conversations/{id}/action-feedback`
- [x] Sequential multi-step plan orchestration in `SafeAutomationManager` (`executeActionPlan`, `confirmPendingPlanStep`, `cancelPendingPlanStep`) with stop-on-error, pause/resume confirmation, YouTube & Google search builders, and inline multi-step Chat UI cards + provider diagnostic pills
- [x] Graceful cloud-quota → Local AI continuation (**Switch to Local AI & Continue**) preserving context with honest local vs cloud disclosure
- [x] Upgraded local default context window (`2048` → `4096`, max `8192`), `max_tokens: 512`, and live CPU benchmark upgrading active local model to `Qwen 2.5 1.5B Instruct (Q4_K_M)` while preserving `0.5B`
- [x] Comprehensive multi-turn Scenarios A–J test suite (`backend/tests/test_intelligence_2_0.py`) + live `Qwen 2.5 1.5B` verification

### Phase 6 — Situational Awareness & Proactive Companion (Opt-In)
- [x] Metadata-only Windows foreground process & fullscreen detector (`electron/context/windowsForeground.ts`) using a persistent hidden Win32 C# P/Invoke helper (`~2–3ms` per poll, zero window titles/keystrokes/screenshots) + UWP `ApplicationFrameHost` child-process resolution
- [x] Native OS idle & return tracking via Electron `powerMonitor.getSystemIdleTime()` with configurable brief-idle and away thresholds
- [x] Provider-independent Context Awareness Engine (`electron/context/contextEngine.ts`, `appClassifier.ts`) processing `APP_CHANGED`, `USER_IDLE`, `USER_RETURNED`, `GAME_DETECTED`, `CODING_APP_ACTIVE`, `LONG_CODING_SESSION`, `BROWSER_ACTIVE`, `FULLSCREEN_APP_ACTIVE`, and `MEETING_ACTIVE`
- [x] Anti-Annoyance Engine (`electron/context/antiAnnoyance.ts`): frequency presets, minimum & per-event cooldowns, adaptive dismissal backoff, overnight/daytime Quiet Hours, Do Not Disturb, automatic fullscreen & meeting suppression
- [x] Privacy-first backend proactive personality endpoint (`POST /api/proactive`, `backend/app/proactive.py`) with non-repeating contextual variation and strict local-only defaults (`allow_external_ai=False`)
- [x] Dedicated **Context** settings tab (`src/chat/ContextTab.tsx`), clear live **Aware / DND** desktop overlay indicator with 1-click pause (`src/App.tsx`), throttled VRM presence reactions, and separate persisted settings (`context-awareness-settings.json`)
- [x] Automated unit & privacy tests (`tests/contextAwareness.test.ts`, `backend/tests/test_proactive.py`)

---

## Remaining Roadmap

- [ ] Verify live `WinSta0\Default` foreground app switching (`npm run dev` on normal Windows desktop outside isolated CLI runner)
- [ ] Complete clean-Windows (no Python/Ollama/Node.js) installer verification checklist above
- [ ] **Phase 4 — Voice**: Local Whisper-compatible STT, Piper TTS, voice interruption, and audio-driven VRM lip sync
- [x] **Phase 5 — Computer Automation**: Safe allowlisted Windows tools, confirmation prompts, logging, and emergency stop
- [x] **Phase 6 — Independent Behaviour & Situational Awareness**: Opt-in context engine, anti-annoyance proactive companion, VRM presence, and privacy controls
- [ ] **Phase 7 — Optimization & Final Release**: Profiling, application icon/branding, and GitHub release

---

## Known Limitations

1. **Unsigned Installer**: `Aira-Setup-0.4.0.exe` is unsigned (zero-budget), so Windows SmartScreen may show a "More info → Run anyway" prompt until a code-signing certificate is used for commercial release.
2. **CPU Inference Speed on Modest Laptops**: On Intel Core i5-8265U without a dedicated GPU, `Qwen2.5-0.5B` runs fastest (~540 MB RAM) while `Qwen2.5-1.5B` gives better reasoning at slower tokens/sec. Users can switch models, stop the engine to free RAM, or connect an external OpenAI-compatible endpoint anytime.
3. **Clean-PC Verification Pending**: Standalone executables and local CPU inference were verified on the dev machine; a clean Windows Sandbox / VM pass (without Python/Node/Ollama present) is still needed before marking distribution complete.
