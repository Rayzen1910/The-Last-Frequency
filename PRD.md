# PRD.md - THE LAST FREQUENCY (Vertical Slice v1)

## 1. Overview
- **Masalah & Pain Points:** Banyak game horor indie gagal rilis karena scope langsung terlalu besar (6–9 jam), mengandalkan jumpscare murah, physics jittery di ruang sempit, atau AI monster yang terkena feedback loop dari suaranya sendiri.
- **Tujuan Utama:**
  1. Menghadirkan Vertical Slice horor psikologis 15–20 menit yang selesai dimainkan dari awal sampai akhir tanpa softlock.
  2. Menjadikan suara/radio dan tekstur lokal Indonesia tahun 2009 (interferensi GSM, dengung lampu neon, kaset pita kusut, genset berisik) sebagai mekanik gameplay inti.
  3. Menjaga arsitektur logika inti terpisah dari Three.js agar mudah diuji unit test dan siap dievaluasi ulang (Three.js + Tauri/Electron vs Godot/Unreal) sebelum produksi penuh.
- **Target Pengguna:** Pemain PC/laptop penggemar survival/psychological horror naratif dan eksplorasi misteri (bukan penggemar aksi/combat shooter), serta playtester Vertical Slice.
- **Ukuran Keberhasilan (High-Level):** Pemain bisa menuntaskan 1 hub (Radio Station) + 1 rumah terdekat + 2 puzzle (Radio & Genset) + 1 encounter The Listener dalam 15–20 menit tanpa error konsol kritis, tembus dinding, atau kebocoran memori saat reload level.

## 2. Requirements
- **Fungsional (Testable):**
  - Arga bergerak (`WASD`, `Shift` run, `Ctrl` crouch) dengan collision statis berbasis `three-mesh-bvh`, kamera first-person setinggi mata, mouse-look, dan FOV/sensitivitas yang dapat diatur.
  - Interaksi memakai ray pandang dari kamera dan berhenti pada geometri penghalang; senter dan tangan mengikuti orientasi kamera.
  - `Panic Sidestep` (`Space`) menggeser karakter ±1,2–1,5 m dengan biaya stamina 35–40%, recovery 0,6–0,8 dtk, cooldown ±2 dtk, dan memicu `SoundEvent` (`source: "player"`).
  - Semua objek interaktif mematuhi kontrak tunggal `Interactable` (`canInteract`, `interact`, `getPrompt`).
  - `Mental Stability` berjalan dalam 3 zona (70–100 Tenang, 35–69 Terguncang, 0–34 Kritis) tanpa memicu Game Over instan.
  - The Listener merespons `source: "player"` dan `source: "environment"`, tetapi mengabaikan `source: "listener_mimic"`.
  - Save/Load menggunakan abstraksi `SaveStorageAdapter` (IndexedDB di web) lengkap dengan `version`, validasi skema, backup slot, dan pemulihan saat data corrupt.
- **Non-Fungsional:**
  - Target desain performa: min 30 FPS, target 60 FPS @ 1080p (frame budget 16,67 ms), preset Low/Medium/High.
  - Aksesibilitas wajib di Settings: Subtitle, ukuran subtitle, Camera Shake toggle, Motion Blur toggle, penyesuaian warna, Horror Intensity, keybind, dan audio mixer terpisah.
  - Mendukung bahasa Indonesia dan Inggris.
  - Tidak ada error kritis di console saat `load() -> initialize() -> activate() -> deactivate() -> dispose()`.
- **Di Luar Cakupan (Out-of-Scope v1):**
  - Sistem lapar dan haus.
  - Combat / senjata.
  - Chapter 2–6 (Abandoned Village penuh, Forbidden Forest, Underground Facility, 3 ending).
  - Rigid body physics dinamis penuh (Rapier hanya opsi masa depan).
  - Packaging Steam/Tauri/Electron final (dikerjakan pasca-Gate GO/NO-GO).

## 3. Core Features
### 3.1 Player Controller, First-Person Camera & FSM
- Finite State Machine terpisah (`IDLE`, `WALKING`, `RUNNING`, `CROUCHING`, `INTERACTING`, `CLIMBING`, `STUNNED`, `HIDING`, `DEAD`).
- Kamera first-person berada pada eye height berdasar postur, memakai mouse-look yaw/pitch terbatas, sensitivitas dan FOV yang dapat diatur, serta sway opsional yang ringan.
- Gerak pemain memakai collision BVH multi-tinggi; interaksi berangkat dari tengah kamera dan divalidasi terhadap penghalang statis/dinamis.
- Tangan dan senter memakai rig first-person terpisah; animasi third-person tidak digunakan kembali tanpa aset yang sesuai.
- Pintu akses fasilitas memakai kunci, collider AABB dinamis, dan status terbuka yang dipulihkan dari save; lemari stasiun menyediakan state `HIDING`, mematikan senter, dan menyembunyikan pemain dari penglihatan langsung tanpa menonaktifkan deteksi suara.
- Saat tertangkap, pemain menjalani transisi singkat `DEAD` lalu `STUNNED` sebelum pulih di ruang aman; Mental Stability tetap bukan pemicu Game Over.

### 3.2 Survival Attributes & Mental Stability
- **Atribut:** Health, Stamina, Flashlight Battery, Inventory Capacity (grid 5 kategori), Mental Stability.
- **Mental Stability:**
  - `70-100` (Tenang): audio/visual normal, tuning radio stabil.
  - `35-69` (Terguncang): vignette tipis, napas berat, bisikan/statis ringan, jarum radio bergoyang.
  - `0-34` (Kritis): FOV sesekali menyempit, camera shake ringan (hormati setting Accessibility), halusinasi langkah/bisikan palsu yang tidak memicu AI.
- Pemulihan terjadi di Safe Room atau dekat cahaya stabil.

### 3.3 Tekstur Lokal 2009 sebagai Mekanik
- **Interferensi HP GSM (`tut-tut-tut`):** Berbunyi di speaker radio beberapa detik sebelum anomali atau The Listener mendekat.
- **Lampu Neon / TL Berkedip & Dengung Ballast:** Indikator visual/audio daya listrik dan zona bahaya.
- **Kaset Pita Kusut:** Item investigasi yang diputar/dirapikan di Safe Room untuk membuka petunjuk frekuensi.
- **Genset Tua Berisik:** Harus dinyalakan untuk membuka akses, sekaligus memancarkan `SoundEvent` radius besar (`source: "environment"`).

### 3.4 Monster AI (The Listener) & Encounter Director
- 4 lapis: `PERCEPTION` (vision, hearing, distance, last known position), `DECISION` (utility scoring), `BEHAVIOR_FSM` (`Dormant`, `Roaming`, `Investigating`, `Searching`, `Stalking`, `Chasing`, `Retreating`), `NAVIGATION` (custom nav graph + recovery).
- `EncounterDirector` terpisah: memberi indikasi awal sebelum bahaya, tidak selalu spawn di belakang pemain, dan menjaga Safe Room aman tanpa sinyal cerita jelas.

### 3.5 Radio & Generator Puzzles + Inventory
- **Radio Frequency Puzzle:** Mencari frekuensi target berdasarkan catatan/kaset pita kusut.
- **Electrical/Generator Puzzle:** Menghubungkan daya & menyalakan genset yang memicu risiko suara.
- **Inventory Grid:** 5 kategori (`Survival`, `Key Item`, `Investigation`, `Utility`, `Story`); Key Item kebal RNG/hilang permanen agar bebas softlock.

### 3.6 Adaptive Difficulty ("Horor Adil")
- Skor internal 0–100 (`Relaxed` 0–30, `Standard` 31–70, `Intense` 71–100) dihitung berkala (bukan per frame), bisa dioverride ke mode manual.
- **Boleh diubah:** stok resource non-kritis (baterai), tingkat petunjuk puzzle, jeda tekanan antar encounter, peluang recovery.
- **Dilarang diubah diam-diam:** kecepatan kejar monster, damage, collision, posisi objektif, konsistensi cerita.

### 3.7 HUD Minimal, Audio Spatial & Persistence
- Palet gelap kusam (hitam, abu-abu, hijau kusam, cokelat kotor, biru malam, kuning redup, merah tua untuk bahaya).
- HUD menampilkan hanya Objective, Health, Stamina, Battery, Radio Signal.
- Web Audio API dengan `BiquadFilterNode` low-pass untuk oklusi dinding sederhana.

## 4. User Flow
- **A. Memulai Game & Orientasi**
  1. Pemain membuka game, memilih preset/bahasa/accessibility, lalu menekan New Game.
  2. Arga tiba di Radio Station Desa Wanasetra (2009), menerima orientasi kontrol dasar (`WASD`, `E`, `F`, `R`, `Space`).
  3. Pemain masuk Safe Room dan melihat titik simpan serta pemutar kaset.
- **B. Investigasi & Puzzle (Vertical Slice)**
  1. Pemain menjelajahi Control Room, Storage, dan 1 rumah terdekat untuk mengumpulkan catatan & kaset pita kusut.
  2. Pemain memutar kaset di Safe Room dan menyesuaikan frekuensi radio untuk membuka petunjuk akses.
  3. Pemain menyalakan genset tua; suara keras memancing The Listener.
- **C. Encounter & Penyelesaian Slice**
  1. Radio memunculkan interferensi GSM `tut-tut-tut` dan neon berkedip sebelum The Listener tiba.
  2. Pemain bersembunyi atau menggunakan `Panic Sidestep` untuk kabur menuju ruang aman / menyelesaikan objektif akhir slice.
  3. Progres tersimpan otomatis melalui `SaveStorageAdapter`; Vertical Slice berakhir dengan layar transisi/credit demo.

## 5. Architecture
- **Presentation / Rendering Layer:** Three.js + WebGL + postprocessing + HTML/CSS minimal HUD.
- **Core Game Logic Layer (Engine-Agnostic):** `PlayerStateMachine`, `PlayerStats`, `Inventory`, `DifficultyManager`, `AIController` decision/perception, `ObjectiveManager`, `SaveManager`.
- **Collision & Spatial Layer:** `three-mesh-bvh` untuk geometri statis + daftar collider ringan AABB/ray-plane untuk pintu/locker dinamis.
- **Audio Layer:** Web Audio API + spatial panner + low-pass occlusion + filter radio.
- **Persistence Layer:** `SaveStorageAdapter` interface (`IndexedDBAdapter` untuk web, `DesktopFSAdapter` untuk Tauri/Electron nanti).

## 6. Database Schema (Local Save Schema via `SaveStorageAdapter`)

| Field | Tipe | Kegunaan |
|---|---|---|
| `version` | `number` | Versi skema untuk migrasi otomatis |
| `slotId` | `string` | Identifier slot (`main`, `backup`, `autosave`) |
| `savedAt` | `string` (ISO) | Timestamp penyimpanan terakhir |
| `chapter` | `number` | Chapter aktif (`1` untuk Vertical Slice) |
| `currentLevel` | `string` | ID level aktif (mis. `radio_station`) |
| `player` | `PlayerSaveState` | Posisi, rotasi, health, stamina, mental, battery, inventory |
| `objectives` | `string[]` | Daftar ID objektif selesai / aktif |
| `discoveredClues` | `string[]` | ID dokumen, kaset, dan frekuensi terbuka |
| `storyChoices` | `Record<string, string>` | Pilihan pemain yang memengaruhi cabang cerita |
| `worldState` | `Record<string, boolean \| number \| string>` | Status pintu, genset, locker, dan trigger area |
| `difficultyState` | `DifficultySaveState` | Mode (adaptive/manual), skor 0–100, metrik agregat |

- **Catatan desain:**
  - Tidak menyimpan mesh, material, atau referensi objek Three.js.
  - Simpan selalu ke slot `backup` sebelum menimpa `main` agar tahan corrupt.
  - Autosave dipicu di Safe Room dan setelah unlock pintu utama / penyelesaian puzzle.

## 7. Tech Stack

| Lapisan | Teknologi | Peran |
|---|---|---|
| Language | TypeScript (strict) | Kontrak modul ketat & type safety |
| Renderer | Three.js + WebGL + postprocessing | Rendering 3D atmosferik terpisah dari logika |
| Physics/Collision | `three-mesh-bvh` (default) | Collision karakter, interaksi raycast kamera, LOS AI, oklusi suara |
| Navigation | Custom nav graph / waypoint grid | Pathfinding stabil di area bangunan terbatas |
| Animation | Rig tangan first-person prosedural + Three.js `AnimationMixer` untuk aset yang kompatibel | Aksi tangan dan animasi makhluk |
| Audio | Web Audio API | Spatial panner, oklusi, filter interferensi radio/GSM |
| Persistence | `SaveStorageAdapter` (IndexedDB) | Abstraksi simpan lintas browser & desktop |
| UI | HTML + CSS + TypeScript | HUD minimal, menu, subtitle, Settings |
| Build & QA | Vite + Vitest + Playwright | Build cepat, unit test logika inti, smoke test E2E |

- **Prinsip implementasi:** Jangan mengganti stack inti selama Vertical Slice tanpa Gate GO/NO-GO Phase 4. Semua aturan inti wajib punya unit test Vitest tanpa dependensi DOM/WebGL.
