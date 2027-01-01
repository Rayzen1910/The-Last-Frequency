import { describe, expect, it } from 'vitest';
import { NavigationGrid } from '../../ai/NavigationGrid';
import { ListenerBrain } from '../../ai/ListenerBrain';

const wall = { minX: 2.5, maxX: 3.5, minZ: 0, maxZ: 2.5 };

describe('NavigationGrid', () => {
  it('routes around static blockers and returns no path through a sealed wall', () => {
    const grid = new NavigationGrid({ minX: 0, maxX: 6, minZ: 0, maxZ: 4 }, 1, [wall]);
    const path = grid.findPath({ x: 1, y: 0, z: 1 }, { x: 5, y: 0, z: 1 });
    expect(path.length).toBeGreaterThan(0);
    expect(path.every((point) =>
      point.x < wall.minX || point.x > wall.maxX || point.z < wall.minZ || point.z > wall.maxZ)).toBe(true);

    const sealed = new NavigationGrid(
      { minX: 0, maxX: 6, minZ: 0, maxZ: 4 },
      1,
      [{ minX: 2.5, maxX: 3.5, minZ: 0, maxZ: 4 }],
    );
    expect(sealed.findPath({ x: 1, y: 0, z: 2 }, { x: 5, y: 0, z: 2 })).toEqual([]);
  });
});

describe('ListenerBrain navigation', () => {
  it('follows collision-free waypoints when investigating a sound', () => {
    const grid = new NavigationGrid({ minX: 0, maxX: 6, minZ: 0, maxZ: 4 }, 1, [wall]);
    const brain = new ListenerBrain({ x: 1, y: 0, z: 1 }, [], grid);
    brain.hear({
      type: 'footstep',
      position: { x: 5, y: 0, z: 1 },
      radius: 6,
      intensity: 1,
      source: 'player',
      timestamp: 100_000,
    }, 0);

    for (let tick = 1; tick <= 100; tick += 1) {
      brain.update(0.1, { x: 5, y: 0, z: 1 }, false, true, tick * 0.1);
      expect(brain.position.x < wall.minX || brain.position.x > wall.maxX ||
        brain.position.z < wall.minZ || brain.position.z > wall.maxZ).toBe(true);
    }
    expect(brain.state).toBe('SEARCHING');
  });
});
