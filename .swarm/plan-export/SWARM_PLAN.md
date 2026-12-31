<!--
AUTO-GENERATED EXPORT/CHECKPOINT SNAPSHOT — DO NOT EDIT
This file is NOT the live plan. It is a derived export artifact.
- The plan ledger is authoritative: SQLite after cutover, JSONL during file-shadow mode.
- .swarm/plan.json and .swarm/plan.md are derived projections.
Regenerated on: save_plan and phase_complete.
-->
# The Last Frequency — Core Foundation
Swarm: default
Phase: 1 [PENDING] | Updated: 2026-12-31T04:41:11.390Z

---
## Execution Profile
- Parallelization: enabled
- Max Concurrent Tasks: 10
- Council Parallel: yes
- Locked: no
- Auto Proceed: no
- Commit After Each Completed Task: no
- Planning Profile: balanced

---
## Phase 1: Project scaffold and engine-agnostic core [PENDING]
- [ ] 1.1: Scaffold Vite + TypeScript strict + Vitest + Playwright config: package.json (name/private/type module, scripts dev/build/preview/test/test:e2e/typecheck, deps three + three-mesh-bvh + postprocessing + howler and devDeps vite/typescript/vitest/@playwright/test/@types/three per user-approved install list), vite.config.ts (library-mode build whose entries are the two core files, plus vitest test config), playwright.config.ts, .gitignore (node_modules, dist, .env). NOTE: tsconfig.json is verifier-owned config blocked for every agent role (#3120) and is created by the human user; it is intentionally outside agent files_touched. [SMALL] (files_touched: [".gitignore","package-lock.json","package.json","playwright.config.ts","vite.config.ts"])
- [ ] 1.2: Implement typed EventBus in src/core/EventBus.ts with GameEventMap for SOUND_EMITTED, PLAYER_STATE_CHANGED, MENTAL_ZONE_CHANGED, INTERACTABLE_USED, PUZZLE_SOLVED, DIFFICULTY_UPDATED and safe on/off/emit/clear APIs returning an idempotent unsubscribe [SMALL] (depends: 1.1) (files_touched: ["src/core/EventBus.ts"])
- [ ] 1.3: Implement fixed-timestep GameLoop in src/core/GameLoop.ts with a delta accumulator, max-frame-delta clamp, max-substep cap, interpolation alpha, and injectable scheduler [SMALL] (depends: 1.1) (files_touched: ["src/core/GameLoop.ts"])
- [ ] 1.4: Add Vitest unit tests in src/tests/unit/core.test.ts covering EventBus unsubscribe safety, typed payload delivery, and GameLoop clamped delta spikes; then run the final checks npm test, npx tsc --noEmit, npm run build [SMALL] (depends: 1.2, 1.3) (files_touched: ["src/tests/unit/core.test.ts"])
