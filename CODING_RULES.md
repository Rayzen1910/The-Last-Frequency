# CODING_RULES.md - THE LAST FREQUENCY

## 1. Konvensi Penamaan
- File & class: `PascalCase` (`PlayerStateMachine.ts`, `SaveManager.ts`).
- Fungsi, method, variabel: `camelCase` (`calculateDifficulty`, `canInteract`).
- Konstanta & enum/state literal: `UPPER_SNAKE_CASE` (`PLAYER_FSM`, `MENTAL_ZONES`).
- ID konten (level, clue, item, i18n key): `lower_snake_case` (`radio_station`, `cassette_tangled_01`).

## 2. Pola Wajib vs Anti-Patterns
- **Wajib:**
  - Pisahkan logika inti (`player/`, `gameplay/`, `ai/`, `core/SaveManager`) dari objek Three.js.
  - Gunakan `EventBus` untuk komunikasi lintas sistem.
  - Gunakan `three-mesh-bvh` untuk collision/raycast statis; jangan rebuild BVH tiap frame.
  - Pastikan setiap `SoundEvent` memiliki `source` eksplisit.
  - Bungkus semua teks UI dan subtitle melalui layer `i18n` (ID & EN).
- **Dilarang (Anti-Patterns):**
  - Menaruh logika FSM di file input, physics, atau animasi.
  - Mengubah kecepatan kejar monster, damage, atau collision melalui `DifficultyManager`.
  - Memanggil `dispose()` pada asset shared tanpa melewati `ResourceRegistry`.
  - Memakai `any` untuk melewati type-check TypeScript.
  - Memanggil IndexedDB langsung di luar `IndexedDBAdapter`.

## 3. Isolasi Konteks & Workflow AI Agent
- **1 fitur / 1 tugas atomik per sesi chat baru** agar konteks tetap ramping.
- Baca hanya file yang relevan dengan tugas saat ini.
- Wajib jalankan verifikasi terpisah setelah perubahan: `npm test`, `npx tsc --noEmit`, `npm run build` (tanpa `&&` di PowerShell).

## 4. Standar Atomic Commits (Conventional Commits)
- `feat(player): add panic sidestep stamina and cooldown rules`
- `feat(ai): ignore listener_mimic sound events in perception`
- `fix(save): fall back to backup slot on corrupt json`
- `docs: add phase 0 blueprint documentation`
- `test(gameplay): cover adaptive difficulty clamp bounds`
