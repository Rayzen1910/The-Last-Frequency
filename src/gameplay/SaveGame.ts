import { ITEM_DATABASE, type InventoryEntry } from './Inventory';
import type { ObjectiveId } from './Progression';
import type { PlayerStatsSnapshot } from './PlayerStats';
import type { SaveSlot, SaveStorageAdapter } from '../platform/SaveStorageAdapter';

export type GameArea = 'radio-station' | 'village' | 'forest' | 'facility';
export type EndingId = 'escape' | 'truth' | 'listener';

export interface GameSave {
  readonly version: 1;
  readonly savedAt: string;
  readonly area: GameArea;
  readonly player: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly yaw: number;
    readonly stats: PlayerStatsSnapshot;
  };
  readonly inventory: readonly InventoryEntry[];
  readonly completedObjectives: readonly ObjectiveId[];
  readonly discoveredClues: readonly string[];
  readonly worldState: Readonly<Record<string, boolean | number | string>>;
  readonly storyChoices: Readonly<Record<string, string>>;
  readonly ending: EndingId | null;
}

const AREAS: readonly GameArea[] = ['radio-station', 'village', 'forest', 'facility'];
const ENDINGS: readonly EndingId[] = ['escape', 'truth', 'listener'];
const OBJECTIVES: readonly ObjectiveId[] = [
  'find-note', 'find-cassette', 'restore-power', 'tune-signal', 'reach-safe-room', 'decode-echo',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function isGameSave(value: unknown): value is GameSave {
  if (!isRecord(value) || value.version !== 1 || typeof value.savedAt !== 'string') return false;
  if (!AREAS.includes(value.area as GameArea) || !isRecord(value.player)) return false;
  const player = value.player;
  if (![player.x, player.y, player.z, player.yaw].every((number) => typeof number === 'number' && Number.isFinite(number))) return false;
  if (!isRecord(player.stats)) return false;
  const stats = player.stats;
  if (!['health', 'stamina', 'stability', 'flashlightBattery'].every((key) =>
    typeof stats[key] === 'number' && Number.isFinite(stats[key]) && (stats[key] as number) >= 0 && (stats[key] as number) <= 100)) return false;
  if (!Array.isArray(value.inventory) || !value.inventory.every((entry) =>
    isRecord(entry) && typeof entry.itemId === 'string' && entry.itemId in ITEM_DATABASE &&
    Number.isInteger(entry.quantity) && (entry.quantity as number) > 0 &&
    (ITEM_DATABASE[entry.itemId]?.stackable === true
      ? (entry.quantity as number) <= (ITEM_DATABASE[entry.itemId]?.maxStack ?? 0)
      : entry.quantity === 1))) return false;
  if (!Array.isArray(value.completedObjectives) || !value.completedObjectives.every((id) => OBJECTIVES.includes(id as ObjectiveId))) return false;
  if (!isStringArray(value.discoveredClues) || !isRecord(value.worldState) || !isRecord(value.storyChoices)) return false;
  if (!Object.values(value.worldState).every((item) => typeof item === 'boolean' || typeof item === 'number' || typeof item === 'string')) return false;
  if (!Object.values(value.storyChoices).every((item) => typeof item === 'string')) return false;
  return value.ending === null || ENDINGS.includes(value.ending as EndingId);
}

export class SaveGameManager {
  constructor(private readonly storage: SaveStorageAdapter) {}

  async save(snapshot: Omit<GameSave, 'version' | 'savedAt'>, slot: SaveSlot = 'main'): Promise<GameSave> {
    const next: GameSave = { ...snapshot, version: 1, savedAt: new Date().toISOString() };
    if (!isGameSave(next)) throw new TypeError('Refusing to persist an invalid game state.');
    if (slot === 'main') {
      const previous = await this.storage.read('main');
      if (isGameSave(previous)) await this.storage.write('backup', previous);
    }
    await this.storage.write(slot, next);
    return next;
  }

  async load(slot: SaveSlot = 'main'): Promise<GameSave | null> {
    const stored = await this.storage.read(slot);
    if (isGameSave(stored)) return stored;
    if (slot !== 'main') return null;
    const backup = await this.storage.read('backup');
    if (isGameSave(backup)) return backup;
    const autosave = await this.storage.read('autosave');
    return isGameSave(autosave) ? autosave : null;
  }
}
