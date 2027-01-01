# ARCHITECTURE.md - THE LAST FREQUENCY

## 1. Prinsip & Alur Data (Data Flow)
Logika inti tidak boleh mengimpor `three` secara langsung (kecuali adapter/controller rendering tipis). Alur satu tick game:

1. `InputManager` membaca keyboard/mouse -> membentuk command ternormalisasi.
2. `GameLoop` menjalankan fixed timestep update untuk `core`, `player`, `gameplay`, `ai`.
3. `EventBus` menyalurkan event lintas sistem (`SoundEvent`, `ObjectiveUpdated`, `MentalZoneChanged`, `SaveRequested`).
4. `SpatialAudio` dan `AIController.Perception` memfilter `SoundEvent` berdasarkan `source` (`player` | `environment` | `listener_mimic`).
5. `SceneManager` / `WorldManager` menyinkronkan state logika ke objek Three.js (transform, animasi, lampu neon, postprocessing).
6. `UI` membaca snapshot state read-only untuk merender HUD minimal dan subtitle.

## 2. Struktur Folder & Fungsi

```text
src/
├── core/        # GameLoop (fixed dt), SceneManager, EventBus, TimeManager, SaveManager
├── platform/    # SaveStorageAdapter interface + IndexedDBAdapter (stub DesktopFSAdapter)
├── player/      # PlayerController, CameraController, PlayerStateMachine, PlayerStats, InteractionController
├── world/       # WorldManager, LevelManager, Environment, Lighting, Interactables, ResourceRegistry
├── ai/          # AIController, PerceptionSystem, DecisionSystem, NavigationSystem, EncounterDirector
├── gameplay/    # Inventory, ResourceManager, PuzzleManager, ObjectiveManager, DifficultyManager
├── audio/       # AudioManager, SpatialAudio, AmbientManager, RadioSystem
├── ui/          # HUD, InventoryUI, JournalUI, PauseMenu, SettingsUI, AccessibilityState
├── i18n/        # Kamus ID & EN untuk UI, subtitle, dokumen investigasi
└── tests/       # unit/ (Vitest, pure TS), e2e/ (Playwright, smoke test alur UI)
```

## 3. Shared World Layout & Peta
- `world/AreaLayout.ts` menjadi sumber koordinat tunggal untuk Radio Station, Desa Wanasetra, Hutan Terlarang, Fasilitas ECHO, jalur, bangunan, dan landmark.
- `world/WorldBuilder.ts` membangun terrain, jalan, vegetasi, serta struktur yang dapat dimasuki; mesh statis dikirim ke collision BVH satu kali saat dunia dibuat.
- `ui/WorldMap.ts` merender geometri dari layout yang sama sebagai peta SVG. Area dan landmark baru ditampilkan setelah ditemukan; posisi pemain dan objektif aktif diperbarui saat peta terbuka.
- Penemuan peta disimpan sebagai boolean di `worldState`. `worldLayoutVersion` terpisah dari versi skema save, sehingga save v1 lama dapat diproyeksikan dari koordinat linear lama tanpa mengubah kontrak save.

## 4. Lifecycle Level & Manajemen Memori
Setiap level di `world/LevelManager` wajib mengikuti siklus:
`load() -> initialize() -> activate() -> deactivate() -> dispose()`

- **Shared Asset Ref-Tracking (`ResourceRegistry`):** Geometry, material, dan texture bersama dicatat dengan reference counter agar tidak ikut ter-dispose saat berpindah dari Radio Station ke rumah terdekat.
- **Static vs Dynamic Collision:**
  - `three-mesh-bvh` hanya dibangun sekali untuk geometri statis (dinding, lantai, tangga, atap).
  - Pintu, locker, dan penghalang sementara memakai collider dinamis ringan (AABB/ray-plane) yang ikut dibaca raycast kamera, LOS AI, dan oklusi audio tanpa rebuild BVH dunia.

## 5. Titik Integrasi Antar Modul
- **`EventBus`:** Kanal tunggal decouple untuk `SOUND_EMITTED`, `PLAYER_STATE_CHANGED`, `MENTAL_ZONE_CHANGED`, `INTERACTABLE_USED`, `PUZZLE_SOLVED`, `DIFFICULTY_UPDATED`.
- **`SaveManager` <-> `SaveStorageAdapter`:** Serialisasi state dilakukan melalui `toSaveSnapshot()` / `fromSaveSnapshot()` pada masing-masing manajer (`PlayerStats`, `Inventory`, `ObjectiveManager`, `WorldManager`, `DifficultyManager`).
- **`AudioManager` <-> `EncounterDirector`:** `EncounterDirector` memicu peringatan diegetic (interferensi GSM `tut-tut-tut`, kedip lampu neon) sebelum memindahkan status The Listener ke ancaman aktif.
