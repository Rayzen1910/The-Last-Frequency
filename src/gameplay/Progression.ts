export const OBJECTIVE_ORDER = [
  'find-note',
  'find-cassette',
  'restore-power',
  'tune-signal',
  'reach-safe-room',
  'decode-echo',
] as const;

export type ObjectiveId = (typeof OBJECTIVE_ORDER)[number];
export type DifficultyMode = 'adaptive' | 'relaxed' | 'standard' | 'intense';

export function isDifficultyMode(value: unknown): value is DifficultyMode {
  return value === 'adaptive' || value === 'relaxed' || value === 'standard' || value === 'intense';
}

export class ObjectiveManager {
  private readonly completed = new Set<ObjectiveId>();

  get current(): ObjectiveId | null {
    return OBJECTIVE_ORDER.find((id) => !this.completed.has(id)) ?? null;
  }

  isComplete(id: ObjectiveId): boolean {
    return this.completed.has(id);
  }

  complete(id: ObjectiveId): boolean {
    if (!OBJECTIVE_ORDER.includes(id) || this.completed.has(id) || this.current !== id) return false;
    this.completed.add(id);
    return true;
  }

  snapshot(): readonly ObjectiveId[] {
    return OBJECTIVE_ORDER.filter((id) => this.completed.has(id));
  }

  restore(ids: readonly ObjectiveId[]): void {
    this.completed.clear();
    for (const id of ids) {
      if (!OBJECTIVE_ORDER.includes(id)) throw new Error(`Unknown objective in save: ${id}`);
      this.completed.add(id);
    }
  }
}

export interface DifficultyMetrics {
  readonly failedEncounters: number;
  readonly lowHealthSeconds: number;
  readonly puzzleSeconds: number;
  readonly deaths: number;
}

export class DifficultyManager {
  mode: DifficultyMode = 'adaptive';
  score = 50;

  evaluate(metrics: DifficultyMetrics): void {
    if (this.mode !== 'adaptive') return;
    const raw = 50 + metrics.failedEncounters * 8 + metrics.deaths * 12
      - metrics.lowHealthSeconds * 0.18 - metrics.puzzleSeconds * 0.025;
    this.score = Math.max(0, Math.min(100, Math.round(raw)));
  }

  get profile(): 'relaxed' | 'standard' | 'intense' {
    if (this.mode !== 'adaptive') return this.mode;
    if (this.score <= 30) return 'relaxed';
    if (this.score >= 71) return 'intense';
    return 'standard';
  }

  get optionalHintAvailable(): boolean {
    return this.profile === 'relaxed';
  }

  get batterySupplyMultiplier(): number {
    return this.profile === 'relaxed' ? 1.35 : this.profile === 'intense' ? 0.8 : 1;
  }
}

export interface HouseEscapePuzzleState {
  readonly clueRead: boolean;
  readonly hasKey: boolean;
  readonly exitUnlocked: boolean;
}

/**
 * Pure 2-step escape gate for the starting house exit door.
 * Step 1: read the 2003 unsent SMS / shift log explaining why the door was bolted.
 * Step 2: recover the exit latch key tucked inside a secondary room corner.
 */
export class HouseEscapePuzzle {
  clueRead = false;
  hasKey = false;
  exitUnlocked = false;

  get canUnlock(): boolean {
    return !this.exitUnlocked && this.hasKey;
  }

  readClue(): boolean {
    if (this.clueRead) return false;
    this.clueRead = true;
    return true;
  }

  takeKey(): boolean {
    if (this.hasKey) return false;
    this.hasKey = true;
    return true;
  }

  tryUnlock(): boolean {
    if (!this.hasKey || this.exitUnlocked) return false;
    this.exitUnlocked = true;
    return true;
  }

  forceUnlock(): void {
    this.exitUnlocked = true;
  }

  snapshot(): HouseEscapePuzzleState {
    return {
      clueRead: this.clueRead,
      hasKey: this.hasKey,
      exitUnlocked: this.exitUnlocked,
    };
  }

  restore(state: Partial<HouseEscapePuzzleState>): void {
    this.clueRead = state.clueRead === true;
    this.hasKey = state.hasKey === true;
    this.exitUnlocked = state.exitUnlocked === true;
  }
}
