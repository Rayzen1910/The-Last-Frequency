import { describe, expect, it } from 'vitest';
import {
  AREA_LAYOUTS,
  WORLD_BOUNDS,
  WORLD_LANDMARKS,
  WORLD_ROADS,
  areaAt,
  areaPolygon,
  areaSpawn,
  worldFromLegacy,
  worldFromLocal,
  worldToLocal,
} from '../../world/AreaLayout';

describe('connected world layout', () => {
  it('round-trips local coordinates and identifies every area center', () => {
    for (const area of AREA_LAYOUTS) {
      const world = worldFromLocal(area.id, 4.5, -6.25);
      const local = worldToLocal(area.id, world.x, world.z);
      expect(local.x).toBeCloseTo(4.5);
      expect(local.z).toBeCloseTo(-6.25);
      expect(areaAt(area.centerX, area.centerZ)).toBe(area.id);
    }
  });

  it('places the station south, the forest northwest, and the facility northeast', () => {
    const station = AREA_LAYOUTS.find((area) => area.id === 'radio-station');
    const village = AREA_LAYOUTS.find((area) => area.id === 'village');
    const forest = AREA_LAYOUTS.find((area) => area.id === 'forest');
    const facility = AREA_LAYOUTS.find((area) => area.id === 'facility');
    expect(station && village && forest && facility).toBeTruthy();
    if (!station || !village || !forest || !facility) return;

    expect(village.centerX).toBeLessThan(station.centerX);
    expect(village.centerZ).toBeLessThan(station.centerZ);
    expect(forest.centerX).toBeLessThan(village.centerX);
    expect(forest.centerZ).toBeLessThan(village.centerZ);
    expect(facility.centerX).toBeGreaterThan(station.centerX);
    expect(facility.centerZ).toBeLessThan(station.centerZ);

    for (const area of AREA_LAYOUTS) {
      for (const point of areaPolygon(area)) {
        expect(point.x).toBeGreaterThanOrEqual(WORLD_BOUNDS.minX);
        expect(point.x).toBeLessThanOrEqual(WORLD_BOUNDS.maxX);
        expect(point.z).toBeGreaterThanOrEqual(WORLD_BOUNDS.minZ);
        expect(point.z).toBeLessThanOrEqual(WORLD_BOUNDS.maxZ);
      }
    }
  });

  it('connects each adjacent region and keeps the locked facility approach outside the gate', () => {
    expect(WORLD_ROADS.length).toBeGreaterThanOrEqual(15);
    for (const connection of [
      'radio-station:village',
      'village:forest',
      'forest:facility',
    ]) {
      expect(WORLD_ROADS.some((road) => `${road.from}:${road.to}` === connection)).toBe(true);
    }
    expect(WORLD_ROADS.some((road) => road.id === 'station-perimeter-road')).toBe(true);
    expect(WORLD_ROADS.some((road) => road.id === 'village-cross-street')).toBe(true);
    expect(WORLD_ROADS.some((road) => road.id === 'forest-main-trail')).toBe(true);
    expect(WORLD_ROADS.some((road) => road.id === 'facility-tunnel-spine')).toBe(true);
    for (const road of WORLD_ROADS) {
      expect(road.points.length).toBeGreaterThanOrEqual(2);
      for (const point of road.points) {
        expect(point.x).toBeGreaterThanOrEqual(WORLD_BOUNDS.minX);
        expect(point.x).toBeLessThanOrEqual(WORLD_BOUNDS.maxX);
        expect(point.z).toBeGreaterThanOrEqual(WORLD_BOUNDS.minZ);
        expect(point.z).toBeLessThanOrEqual(WORLD_BOUNDS.maxZ);
      }
    }
    expect(areaAt(19.5, -55)).toBe('forest');
    expect(areaAt(19.5, -70)).toBe('forest');
    expect(areaAt(20.5, -55)).toBe('facility');
  });

  it('keeps legacy save coordinates mapped into the redesigned areas', () => {
    const villageCenter = worldFromLegacy('village', 32, 0);
    const forestCenter = worldFromLegacy('forest', 64, 0);
    expect(villageCenter).toEqual({ x: -40, z: -20 });
    expect(forestCenter).toEqual({ x: -54, z: -55 });
    const spawn = areaSpawn('radio-station');
    expect(worldToLocal('radio-station', spawn.x, spawn.z).z).toBeGreaterThan(8);
  });

  it('keeps discovery markers inside the map bounds', () => {
    expect(WORLD_LANDMARKS.length).toBeGreaterThanOrEqual(12);
    for (const landmark of WORLD_LANDMARKS) {
      expect(landmark.position.x).toBeGreaterThanOrEqual(WORLD_BOUNDS.minX);
      expect(landmark.position.x).toBeLessThanOrEqual(WORLD_BOUNDS.maxX);
      expect(landmark.position.z).toBeGreaterThanOrEqual(WORLD_BOUNDS.minZ);
      expect(landmark.position.z).toBeLessThanOrEqual(WORLD_BOUNDS.maxZ);
    }
  });
});
