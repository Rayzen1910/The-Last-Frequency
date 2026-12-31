# Context
Swarm: default

## Decisions
- Core boundary: `src/core/` stays pure TypeScript (no `three` imports). Rendering adapters own Three.js.
- Phase 1 scaffold installs only the verified dependency allowlist: `vite`, `typescript`, `vitest`, `three`, `three-mesh-bvh`, `@types/three`, `@playwright/test`.
- Graphics stack reference (user-provided repos):
  - https://github.com/mrdoob/three.js.git -> npm `three` (already in allowlist)
  - https://github.com/pmndrs/postprocessing.git -> npm `postprocessing` — user explicitly approved installing it now (override of the Phase 1 allowlist), to be used by the later rendering/post-processing layer. Core `src/core/` still must not import `three` or `postprocessing`.
  - https://github.com/gkjohnson/three-mesh-bvh.git -> npm `three-mesh-bvh` (already in allowlist; static-world collision/raycast, later world layer)
  - https://github.com/goldfire/howler.js.git -> npm `howler` — user explicitly approved installing it now (audio layer; Web Audio wrapper). Core `src/core/` still must not import it.
- BLOCKER (guardrail AUTHORITY_VERIFIER_CONFIG #3120): `tsconfig*.json` is verifier-owned config protected for every agent role; neither coder nor architect can write `tsconfig.json`. The human user must create it (exact content supplied in chat).

## SME Cache

## Patterns
<!-- opencode-swarm:context:activity:start -->
## Agent Activity

| Tool | Calls | Success | Failed | Avg Duration |
|------|-------|---------|--------|--------------|
| read | 196 | 196 | 0 | 58ms |
| shell | 90 | 90 | 0 | 2083ms |
| grep | 60 | 60 | 0 | 104ms |
| execute | 43 | 43 | 0 | 180ms |
| glob | 29 | 29 | 0 | 128ms |
| write | 16 | 16 | 0 | 23ms |
| declare_scope | 13 | 13 | 0 | 30ms |
| repo_map | 7 | 7 | 0 | 18ms |
| task | 7 | 7 | 0 | 361ms |
| save_plan | 6 | 6 | 0 | 134ms |
| search | 6 | 6 | 0 | 9ms |
| get_approved_plan | 5 | 5 | 0 | 22ms |
| edit | 5 | 5 | 0 | 75ms |
| skill | 2 | 2 | 0 | 46ms |
| get_qa_gate_profile | 2 | 2 | 0 | 4ms |
| approve_plan_critic | 1 | 1 | 0 | 37ms |
| syntax_check | 1 | 1 | 0 | 39ms |
| pre_check_batch | 1 | 1 | 0 | 185ms |
<!-- opencode-swarm:context:activity:end -->
