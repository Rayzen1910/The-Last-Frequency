# ENGINEERING.md - THE LAST FREQUENCY

## 1. Kontrak Data & Interface Inti

### 1.1 `SaveStorageAdapter` & Validasi Skema
```ts
export interface SaveStorageAdapter {
  read(slotId: string): Promise<string | null>;
  write(slotId: string, payload: string): Promise<void>;
  remove(slotId: string): Promise<void>;
  listSlots(): Promise<string[]>;
}

export interface SaveEnvelopeV1 {
  version: 1;
  slotId: "main" | "backup" | "autosave";
  savedAt: string;
  chapter: number;
  currentLevel: string;
  player: {
    position: { x: number; y: number; z: number };
    rotationY: number;
    health: number;
    stamina: number;
    mentalStability: number;
    flashlightBattery: number;
    inventory: Array<{ itemId: string; category: ItemCategory; qty: number }>;
  };
  objectives: { active: string[]; completed: string[] };
  discoveredClues: string[];
  storyChoices: Record<string, string>;
  worldState: Record<string, boolean | number | string>;
  difficultyState: {
    mode: "adaptive" | "manual";
    score: number; // 0..100
    metrics: PerformanceMetrics;
  };
}
```
- **Migrasi & Recovery:** Sebelum `write("main")`, salin isi valid terakhir ke `"backup"`. Saat `read("main")` gagal validasi skema atau JSON corrupt, otomatis coba `"backup"` dan tampilkan notifikasi non-fatal.

### 1.2 `Interactable`
```ts
export type InteractableType =
  | "door"
  | "radio"
  | "generator"
  | "document"
  | "locker"
  | "keypad"
  | "pickup"
  | "cassette_player";

export interface Interactable {
  id: string;
  type: InteractableType;
  canInteract(ctx: InteractionContext): boolean;
  interact(ctx: InteractionContext): InteractionResult;
  getPrompt(): string; // i18n key
}
```

### 1.3 `SoundEvent` & Aturan Anti-Feedback-Loop
```ts
export interface SoundEvent {
  type: "footstep" | "generator" | "door" | "radio" | "mimic";
  position: { x: number; y: number; z: number };
  radius: number;
  intensity: number; // 0..1
  source: "player" | "environment" | "listener_mimic";
}
```
- **Aturan Wajib:** `PerceptionSystem` wajib melakukan early-return untuk `event.source === "listener_mimic"`. Evaluasi `footstep` di-throttle minimal 120 ms per sumber.

### 1.4 `Adaptive Difficulty`
```ts
export interface PerformanceMetrics {
  deaths: number;
  failedEncounters: number;
  puzzleTime: number;
  resourceEfficiency: number; // 0..1
  explorationRatio: number; // 0..1
}

export function calculateDifficulty(data: PerformanceMetrics): number {
  let score = 50;
  score -= data.deaths * 8;
  score -= data.failedEncounters * 3;
  score += data.resourceEfficiency * 10;
  score += data.explorationRatio * 5;
  return Math.max(0, Math.min(100, score));
}
```
- **Guardrail:** Nilai `score` memengaruhi multiplier drop baterai, delay petunjuk puzzle, dan cooldown encounter saja. Kecepatan kejar, damage, collision, dan posisi objektif dikunci konstan.

## 2. Audio Oklusi & Autoplay Policy
- Unlock `AudioContext` pada interaksi klik/keydown pertama pengguna.
- Oklusi dinding menggunakan maksimal 1–2 raycast dari posisi telinga kamera ke `event.position`: bila terhalang, turunkan cutoff `BiquadFilterNode` (low-pass) dan redam gain.

## 3. Keamanan, Stabilitas & Pencegahan Softlock
- Tidak ada API key atau secret runtime di bundle frontend.
- Semua item kategori `Key Item` tidak dapat di-drop/dihapus permanen dan tidak terpengaruh RNG difficulty.
- Input pengguna (keybind, nilai slider settings, string save JSON) wajib divalidasi dengan boundary clamp dan type guard sebelum dipakai.
- Error boundary global mencegah crash sunyi tanpa membocorkan stack mentah di mode produksi.
