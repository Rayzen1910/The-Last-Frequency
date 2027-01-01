import { describe, it, expect, beforeEach } from 'vitest';
import type { WorldPoint } from '../../world/AreaLayout';
import {
  MAP_TERRAIN,
  MAP_FEATURES,
  MAP_JUNCTIONS,
  pointInPolygon,
  polygonContainsPolygon,
  isInWorldBounds,
} from '../../world/MapDetail';
import type { GameArea } from '../../gameplay/SaveGame';
import { AREA_LAYOUTS, WORLD_BOUNDS, areaPolygon } from '../../world/AreaLayout';

describe('MapDetail — terrain and features', () => {
  // ---- MAP_TERRAIN sanity ----

  it('all four areas present in MAP_TERRAIN with exactly one polygon each', () => {
    expect(MAP_TERRAIN).toHaveLength(4);
    const areas = MAP_TERRAIN.map((m) => m.area);
    expect(new Set(areas)).toHaveLength(4); // all unique
    expect(areas).toContain('radio-station');
    expect(areas).toContain('village');
    expect(areas).toContain('forest');
    expect(areas).toContain('facility');
  });

  it('every terrain polygon has >= 12 vertices and <= 22', () => {
    for (const terrain of MAP_TERRAIN) {
      const count = terrain.points.length;
      expect(count).toBeGreaterThanOrEqual(12);
      expect(count).toBeLessThanOrEqual(22);
    }
  });

  it('polygonContainsPolygon: each terrain polygon contains its gameplay rectangle corners', () => {
    // MAP_TERRAIN is ordered: radio-station, village, forest, facility
    // Map AreaLayout id to MAP_TERRAIN index (0=radio-station, 1=village, 2=forest, 3=facility)
    const areaIndexMap: Record<string, number> = {
      'radio-station': 0,
      village: 1,
      forest: 2,
      facility: 3,
    };
    for (const area of AREA_LAYOUTS) {
      const idx = areaIndexMap[area.id];
      expect(idx).not.toBeUndefined();
      const terrainPoints = MAP_TERRAIN[idx].points;
      const rectPoints = areaPolygon(area);
      // The terrain must contain all four rectangle corners
      for (const corner of rectPoints) {
        expect(pointInPolygon(corner, terrainPoints))
          .withContext(`corner ${JSON.stringify(corner)} for area ${area.id}`)
          .toBe(true);
      }
      // Convenience: polygonContainsPolygon should also pass
      expect(polygonContainsPolygon(terrainPoints, rectPoints)).toBe(true);
    }
  });

  it('every coordinate in MAP_TERRAIN is inside WORLD_BOUNDS', () => {
    for (const terrain of MAP_TERRAIN) {
      for (const pt of terrain.points) {
        expect(pt.x).toBeGreaterThanOrEqual(WORLD_BOUNDS.minX);
        expect(pt.x).toBeLessThanOrEqual(WORLD_BOUNDS.maxX);
        expect(pt.z).toBeGreaterThanOrEqual(WORLD_BOUNDS.minZ);
        expect(pt.z).toBeLessThanOrEqual(WORLD_BOUNDS.maxZ);
      }
    }
  });

  // ---- MAP_FEATURES sanity ----

  it('MAP_FEATURES contains at least one water, one field, one ridge, and >= 10 canopy', () => {
    const kinds = MAP_FEATURES.map((f) => f.kind);
    expect(kinds).toContain('water');
    expect(kinds).toContain('field');
    expect(kinds).toContain('ridge');
    const canopyCount = kinds.filter((k) => k === 'canopy').length;
    expect(canopyCount).toBeGreaterThanOrEqual(10);
  });

  it('every canopy polygon lies fully inside the forest terrain polygon', () => {
    const forestTerrain = MAP_TERRAIN.find((t) => t.area === 'forest')!;
    for (const feature of MAP_FEATURES) {
      if (feature.kind === 'canopy') {
        // All vertices of the canopy polygon must be inside the forest terrain polygon
        for (const vertex of feature.points) {
          expect(pointInPolygon(vertex, forestTerrain.points))
            .withContext(`canopy ${feature.id} vertex ${JSON.stringify(vertex)}`)
            .toBe(true);
        }
      }
    }
  });

  it('ids unique across MAP_FEATURES and MAP_JUNCTIONS', () => {
    const allIds = [
      ...MAP_FEATURES.map((f) => f.id),
      ...MAP_JUNCTIONS.map((j) => j.id),
    ];
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it('MAP_JUNCTIONS has >= 6 entries and every point inside WORLD_BOUNDS', () => {
    expect(MAP_JUNCTIONS.length).toBeGreaterThanOrEqual(6);
    for (const junction of MAP_JUNCTIONS) {
      expect(junction.point.x).toBeGreaterThanOrEqual(WORLD_BOUNDS.minX);
      expect(junction.point.x).toBeLessThanOrEqual(WORLD_BOUNDS.maxX);
      expect(junction.point.z).toBeGreaterThanOrEqual(WORLD_BOUNDS.minZ);
      expect(junction.point.z).toBeLessThanOrEqual(WORLD_BOUNDS.maxZ);
    }
  });

  // ---- pointInPolygon unit checks ----

  describe('pointInPolygon', () => {
    // Test with a simple square polygon: [(0,0), (10,0), (10,10), (0,10)]
    const square: readonly WorldPoint[] = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 10 },
      { x: 0, z: 10 },
    ];

    it('returns true for a point clearly inside the polygon', () => {
      expect(pointInPolygon({ x: 5, z: 5 }, square)).toBe(true);
    });

    it('returns false for a point clearly outside the polygon', () => {
      expect(pointInPolygon({ x: 15, z: 5 }, square)).toBe(false);
    });

    it('returns true for a point exactly on a vertex', () => {
      expect(pointInPolygon({ x: 0, z: 0 }, square)).toBe(true);
      expect(pointInPolygon({ x: 10, z: 10 }, square)).toBe(true);
    });

    it('returns true for a point on a horizontal edge (boundary behavior)', () => {
      // Point on the top edge from (0,10) to (10,10)
      expect(pointInPolygon({ x: 5, z: 10 }, square)).toBe(true);
    });

    it('returns true for a point on a vertical edge (boundary behavior)', () => {
      // Point on the right edge from (10,0) to (10,10)
      expect(pointInPolygon({ x: 10, z: 5 }, square)).toBe(true);
    });

    it('returns false for a point just outside after being on an edge', () => {
      // Just to the right of the right edge
      expect(pointInPolygon({ x: 11, z: 5 }, square)).toBe(false);
    });

    it('returns true for the center of a 3x3 polygon', () => {
      const tri: readonly WorldPoint[] = [
        { x: 0, z: 0 },
        { x: 6, z: 0 },
        { x: 3, z: 6 },
      ];
      expect(pointInPolygon({ x: 3, z: 2 }, tri)).toBe(true);
    });

    it('returns false for a point outside a triangle', () => {
      const tri: readonly WorldPoint[] = [
        { x: 0, z: 0 },
        { x: 6, z: 0 },
        { x: 3, z: 6 },
      ];
      expect(pointInPolygon({ x: 3, z: 10 }, tri)).toBe(false);
    });
  });
});

// Helper type for the test (GameArea is imported from AreaLayout)
type GameArea = 'radio-station' | 'village' | 'forest' | 'facility';