# ROADMAP.md - THE LAST FREQUENCY

Urutan prioritas terkunci: **P0 (Blocker) -> P1 (Core Horror) -> P2 (Depth) -> P3 (Polish & Ekspansi)**.

## Phase 0 - Pre-production (Minggu 1-2)
- [x] Finalisasi Master Blueprint v2.0.
- [ ] Init repo Vite + TypeScript strict + Vitest + Playwright + `GEMINI.md` & `docs/`.
- [ ] Siapkan aset rig karakter Arga + 5 animasi inti (`Idle`, `Walk`, `Run`, `Crouch`, `Sidestep`).

## Phase 1 - Core Foundation / P0 (Minggu 3-5)
- [ ] `src/core/EventBus.ts` + `GameLoop.ts` (fixed timestep) + unit test.
- [ ] `src/world/ResourceRegistry.ts` + `LevelManager.ts` (lifecycle 5 tahap).
- [ ] Setup scene Three.js dasar + static collision `three-mesh-bvh` + dynamic door AABB stub.
- [x] `src/player/PlayerStateMachine.ts` + `PlayerController.ts` + `CameraController.ts` (first-person eye camera, mouse-look + BVH collision).
- **Gate:** Arga berjalan mulus tanpa tembus dinding; kamera tidak masuk objek.

## Phase 2 - Survival & Save / P0-P1 (Minggu 6-8)
- [ ] `src/player/PlayerStats.ts` (Health, Stamina, Battery, Mental Stability 3 zona + unit test).
- [ ] `Panic Sidestep` (`Space`: jarak 1.2-1.5m, stamina 35-40%, recovery 0.6-0.8s, cooldown 2s).
- [ ] `src/world/Interactables.ts` (kontrak `Interactable`) + senter.
- [ ] `src/platform/SaveStorageAdapter.ts` + `IndexedDBAdapter.ts` + `SaveManager.ts` (backup + migrasi + unit test).
- **Gate:** Siklus survival dasar & save/load recovery stabil.

## Phase 3 - Monster AI & Audio / P1 (Minggu 9-12)
- [ ] `src/audio/AudioManager.ts` + `SpatialAudio.ts` (`SoundEvent`, oklusi low-pass, unlock user gesture).
- [ ] `src/ai/PerceptionSystem.ts` (filter `listener_mimic` + throttle footstep + unit test).
- [ ] `src/ai/DecisionSystem.ts` + `NavigationSystem.ts` (nav graph + stuck recovery) + `AIController.ts`.
- [ ] `src/ai/EncounterDirector.ts` (warning GSM/neon sebelum ancaman).
- **Gate:** 1 monster konsisten, bebas loop bug, mampu recovery pathfinding.

## Phase 4 - Vertical Slice / P2 (Minggu 13-18)
- [ ] Bangun layout `Radio Station` (Control, Generator, Storage, Safe Room) + 1 rumah terdekat.
- [ ] `src/gameplay/Inventory.ts` (5 kategori, anti-softlock key items) + `ObjectiveManager.ts`.
- [ ] Puzzle 1: Radio Frequency (berbasis kaset pita kusut di Safe Room).
- [ ] Puzzle 2: Generator Tua (memancarkan `SoundEvent` environment radius besar).
- [ ] `src/gameplay/DifficultyManager.ts` (formula skor 0-100 + override manual).
- [ ] `src/ui/*` (HUD minimal, Pause, Settings & Accessibility, i18n ID/EN).
- [ ] Playtest + smoke test Playwright + cek kebocoran memori saat reload level.
- **Gate GO/NO-GO:** Demo 15-20 menit selesai. Evaluasi lanjut Three.js + Tauri/Electron vs Godot/Unreal.

## Phase 5 - Full Production / P3 (Minggu 19-36)
- [ ] Ekspansi Chapter 2-6 (Abandoned Village, Forbidden Forest, Underground Facility, Final Area).
- [ ] 3 Ending (Escape, The Truth, The Listener) & branching choice state penuh.

## Phase 6 - QA & Release / P3 (Minggu 37-44+)
- [ ] Profiling, balancing Adaptive Difficulty, stress test save/load & AI.
- [ ] Build PC (Tauri/Electron) & persiapan rilis Steam.
