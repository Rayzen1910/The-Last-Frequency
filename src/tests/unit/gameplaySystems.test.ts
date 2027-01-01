import { describe, expect, it } from 'vitest';
import { Inventory } from '../../gameplay/Inventory';
import { DifficultyManager, ObjectiveManager } from '../../gameplay/Progression';
import { PlayerStats } from '../../gameplay/PlayerStats';

describe('PlayerStats', () => {
  it('drains survival resources without allowing a critical stability state to kill the player', () => {
    const stats = new PlayerStats();
    stats.frighten(70);
    stats.update(1, true, true, false);
    expect(stats.zone).toBe('CRITICAL');
    expect(stats.health).toBe(100);
    expect(stats.stamina).toBe(76);
    expect(stats.flashlightBattery).toBeCloseTo(98.3);
  });

  it('rejects invalid resource operations and clamps recovery', () => {
    const stats = new PlayerStats();
    expect(stats.spendStamina(101)).toBe(false);
    expect(stats.damage(-2)).toBe(false);
    stats.recover(1000);
    expect(stats.health).toBe(100);
  });
});

describe('Inventory', () => {
  it('stacks supplies and prevents key-item removal', () => {
    const inventory = new Inventory(2);
    expect(inventory.add('battery-cell', 2)).toBe(true);
    expect(inventory.add('facility-key')).toBe(true);
    expect(inventory.remove('facility-key')).toBe(false);
    expect(inventory.add('station-note')).toBe(false);
    expect(inventory.quantity('battery-cell')).toBe(2);
  });
});

describe('Progression', () => {
  it('keeps objectives in order and difficulty changes only supported aids', () => {
    const objectives = new ObjectiveManager();
    expect(objectives.complete('restore-power')).toBe(false);
    expect(objectives.complete('find-note')).toBe(true);
    expect(objectives.current).toBe('find-cassette');

    const difficulty = new DifficultyManager();
    difficulty.evaluate({ failedEncounters: 0, lowHealthSeconds: 1000, puzzleSeconds: 500, deaths: 0 });
    expect(difficulty.profile).toBe('relaxed');
    expect(difficulty.optionalHintAvailable).toBe(true);
    expect(difficulty.batterySupplyMultiplier).toBe(1.35);
  });
});
