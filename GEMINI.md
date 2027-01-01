# GEMINI.md - THE LAST FREQUENCY

## Project Overview
Single-player survival and psychological horror game set in Desa Wanasetra, Indonesia (2009), where radio frequencies and local 2009 tech (GSM interference, flickering neon ballast, tangled cassette tapes, noisy generator) drive gameplay. Current target is a polished 15-20 minute Vertical Slice (v1), keeping core logic decoupled from rendering.

## Tech Stack & Environment
- Language: TypeScript (strict mode, no `any`)
- Rendering: Three.js + WebGL + postprocessing
- Collision & Raycast: `three-mesh-bvh` for static world mesh; lightweight AABB/ray-plane for dynamic doors/lockers
- Navigation: Custom nav graph / waypoint grid
- Audio: Web Audio API (spatial panner, low-pass occlusion, radio/GSM filters)
- Persistence: `SaveStorageAdapter` interface (`IndexedDBAdapter` for web; ready for Tauri/Electron FS later)
- UI & Build: HTML + CSS + TS, Vite, Vitest (unit), Playwright (e2e)

## Architecture & Directory Structure
- `src/core/` - GameLoop (fixed dt), SceneManager, EventBus, TimeManager, SaveManager
- `src/platform/` - SaveStorageAdapter, IndexedDBAdapter
- `src/player/` - PlayerController, first-person CameraController, FirstPersonHands, PlayerStateMachine, PlayerStats
- `src/world/` - WorldManager, LevelManager (`load -> initialize -> activate -> deactivate -> dispose`), ResourceRegistry, Interactables
- `src/ai/` - AIController, PerceptionSystem, DecisionSystem, NavigationSystem, EncounterDirector
- `src/gameplay/` - Inventory, ResourceManager, PuzzleManager, ObjectiveManager, DifficultyManager
- `src/audio/` - AudioManager, SpatialAudio, AmbientManager, RadioSystem
- `src/ui/` - HUD, InventoryUI, JournalUI, PauseMenu, SettingsUI (with Accessibility)
- `src/i18n/` - Indonesian and English string tables

## Coding & UI Standards
- Keep core gameplay logic engine-agnostic (no direct `three` imports inside pure state/AI/save/difficulty modules).
- All interactive objects must implement `Interactable` (`canInteract`, `interact`, `getPrompt`).
- Every `SoundEvent` requires explicit `source`: `"player" | "environment" | "listener_mimic"`. AI perception must ignore `"listener_mimic"`.
- Minimal dark muted HUD palette (black, gray, dull green, dirty brown, night blue, dim yellow, dark red for danger). Respect Accessibility settings (subtitles, camera shake, motion blur, horror intensity).
- Keep functions small, strictly typed, and covered by Vitest unit tests for core rules.

## Workflow & Token Efficiency
- Read only files directly needed for the current task (refer to `docs/ARCHITECTURE.md`, `docs/ENGINEERING.md`, `docs/CODING_RULES.md`, `docs/ROADMAP.md` as needed).
- One atomic feature or fix per session; keep diffs minimal and clean.
- Always verify changes with separate commands (no `&&` chaining in PowerShell): `npm test`, `npx tsc --noEmit`, `npm run build`.
- Use Conventional Commits (`feat(...):`, `fix(...):`, `docs:`, `test(...):`).

## Strict Guardrails (Do's & Don'ts)
- DO protect shared Three.js geometry/material/texture via `ResourceRegistry` ref-counting on level dispose.
- DO back up `"main"` save slot before overwriting and validate JSON schema + version on load.
- DO unlock `AudioContext` on first user gesture and throttle footstep AI perception checks.
- DO NOT rebuild the static world BVH every frame or on door toggle.
- DO NOT let Mental Stability trigger instant Game Over (3 zones: 70-100 Calm, 35-69 Shaken, 0-34 Critical).
- DO NOT let Adaptive Difficulty silently alter monster chase speed, damage, collision, or objective positions.
- DO NOT hardcode secrets/API keys, change save schema without version migration, or add unverified dependencies.
