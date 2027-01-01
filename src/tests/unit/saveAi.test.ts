import { describe, expect, it } from 'vitest';
import { isWithinHorizontalFieldOfView, ListenerBrain } from '../../ai/ListenerBrain';
import { isGameSave, SaveGameManager, type GameSave } from '../../gameplay/SaveGame';
import type { SaveSlot, SaveStorageAdapter } from '../../platform/SaveStorageAdapter';

class MemorySaveAdapter implements SaveStorageAdapter {
  readonly values = new Map<SaveSlot, unknown>();
  async read(slot: SaveSlot): Promise<unknown | null> { return this.values.get(slot) ?? null; }
  async write(slot: SaveSlot, value: unknown): Promise<void> { this.values.set(slot, structuredClone(value)); }
  async remove(slot: SaveSlot): Promise<void> { this.values.delete(slot); }
}

const saveSnapshot: Omit<GameSave, 'version' | 'savedAt'> = {
  area: 'radio-station',
  player: { x: 0, y: 0, z: 2, yaw: 0, stats: { health: 100, stamina: 90, stability: 80, flashlightBattery: 70 } },
  inventory: [{ itemId: 'station-note', quantity: 1 }],
  completedObjectives: ['find-note'],
  discoveredClues: ['station-note'],
  worldState: { generatorOn: false },
  storyChoices: {},
  ending: null,
};

describe('SaveGameManager', () => {
  it('rejects saves containing unknown inventory items', () => {
    const invalidSave = {
      ...saveSnapshot,
      version: 1,
      savedAt: new Date().toISOString(),
      inventory: [{ itemId: 'unregistered-item', quantity: 1 }],
    };
    expect(isGameSave(invalidSave)).toBe(false);
  });

  it('backs up a valid main save and recovers when the primary slot is corrupt', async () => {
    const storage = new MemorySaveAdapter();
    const saves = new SaveGameManager(storage);
    const previous = await saves.save(saveSnapshot);
    await saves.save({ ...saveSnapshot, area: 'village' });
    expect(await saves.load()).toMatchObject({ area: 'village' });
    storage.values.set('main', { version: 99 });
    expect(await saves.load()).toMatchObject({ savedAt: previous.savedAt, area: 'radio-station' });
  });

  it('restores the unlocked facility door from saved world state', async () => {
    const storage = new MemorySaveAdapter();
    const saves = new SaveGameManager(storage);
    await saves.save({ ...saveSnapshot, worldState: { facilityDoorOpen: true } }, 'autosave');

    expect(await saves.load('autosave')).toMatchObject({
      worldState: { facilityDoorOpen: true },
    });
  });
});

describe('ListenerBrain', () => {
  it('only sees a player inside its horizontal field of view', () => {
    const observer = { x: 0, y: 1.4, z: 0 };
    const forward = { x: 0, y: 0, z: -1 };
    expect(isWithinHorizontalFieldOfView(observer, forward, { x: 0, y: 1.55, z: -4 }, Math.PI / 2))
      .toBe(true);
    expect(isWithinHorizontalFieldOfView(observer, forward, { x: 4, y: 1.55, z: 0 }, Math.PI / 2))
      .toBe(false);
    expect(isWithinHorizontalFieldOfView(observer, forward, { x: 0, y: 1.55, z: 4 }, Math.PI / 2))
      .toBe(false);
  });

  it('ignores mimic sounds, investigates real sound, and loses the player into a bounded search', () => {
    const brain = new ListenerBrain({ x: 0, y: 0, z: 0 }, [{ x: 5, y: 0, z: 5 }]);
    brain.hear({ type: 'mimic', position: { x: 1, y: 0, z: 0 }, radius: 5, intensity: 1, source: 'listener_mimic' }, 0);
    expect(brain.state).toBe('DORMANT');
    brain.hear({ type: 'footstep', position: { x: 2, y: 0, z: 0 }, radius: 5, intensity: 1, source: 'player' }, 0);
    expect(brain.state).toBe('INVESTIGATING');
    brain.update(2, { x: 8, y: 0, z: 8 }, false, true, 2);
    expect(brain.state).toBe('SEARCHING');
    expect(brain.lastKnownPlayer).toBeNull();
  });
});
