import { describe, it, expect } from 'vitest';
import type { WorldPoint } from '../../world/AreaLayout';
import {
  MAP_TERRAIN,
  MAP_FEATURES,
  MAP_JUNCTIONS,
  MAP_STRUCTURES,
  MAP_ROADS,
  OPAQUE_STRUCTURE_KINDS,
  mapRoadGraph,
  mapNetworkConnected,
  pointInPolygon,
  polygonContainsPolygon,
  type MapRoad,
  type MapStructure,
} from '../../world/MapDetail';
import {
  AREA_LAYOUTS,
  WORLD_BOUNDS,
  WORLD_BUILDINGS,
  WORLD_FOOTPRINTS,
  areaPolygon,
} from '../../world/AreaLayout';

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
        expect(
          pointInPolygon(corner, terrainPoints),
          `corner ${JSON.stringify(corner)} for area ${area.id}`,
        ).toBe(true);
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
          expect(
            pointInPolygon(vertex, forestTerrain.points),
            `canopy ${feature.id} vertex ${JSON.stringify(vertex)}`,
          ).toBe(true);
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

// ---------- helpers for structure/road geometry tests ----------

const pointKey = (p: WorldPoint): string => `${p.x.toFixed(3)},${p.z.toFixed(3)}`;

function pointOnSegment(p: WorldPoint, a: WorldPoint, b: WorldPoint, eps = 1e-6): boolean {
  const cross = (p.x - a.x) * (b.z - a.z) - (p.z - a.z) * (b.x - a.x);
  if (Math.abs(cross) > eps) return false;
  const dot = (p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z);
  const lenSq = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
  return dot >= -eps && dot <= lenSq + eps;
}

/** Strict interior test (points on boundary are NOT interior). */
function pointInPolygonInterior(p: WorldPoint, polygon: readonly WorldPoint[]): boolean {
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[j]!;
    const b = polygon[i]!;
    if (pointOnSegment(p, a, b, 1e-6)) return false;
  }
  return pointInPolygon(p, polygon);
}

function segmentsProperlyIntersect(a: WorldPoint, b: WorldPoint, c: WorldPoint, d: WorldPoint): boolean {
  const orient = (p: WorldPoint, q: WorldPoint, r: WorldPoint): number =>
    (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) &&
    ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
}

function polygonsOverlap(a: readonly WorldPoint[], b: readonly WorldPoint[]): boolean {
  for (const p of a) if (pointInPolygonInterior(p, b)) return true;
  for (const p of b) if (pointInPolygonInterior(p, a)) return true;
  for (let i = 0; i < a.length; i += 1) {
    const a1 = a[i]!;
    const a2 = a[(i + 1) % a.length]!;
    for (let j = 0; j < b.length; j += 1) {
      const b1 = b[j]!;
      const b2 = b[(j + 1) % b.length]!;
      if (segmentsProperlyIntersect(a1, a2, b1, b2)) return true;
    }
  }
  return false;
}

function dist(a: WorldPoint, b: WorldPoint): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function isOpaque(s: MapStructure): boolean {
  return OPAQUE_STRUCTURE_KINDS.includes(s.kind);
}

const opaqueNonContainers = MAP_STRUCTURES.filter((s) => isOpaque(s) && !s.container);

describe('MapDetail — MAP_STRUCTURES', () => {
  it('has unique ids and required legacy ids with kinds', () => {
    const ids = MAP_STRUCTURES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);

    const required: Record<string, MapStructure['kind']> = {
      'radio-station-building': 'building',
      'station-control-room': 'room',
      'station-generator-room': 'outbuilding',
      'station-storage': 'outbuilding',
      'station-safe-room': 'room',
      'station-tower-base': 'tower',
      'station-radio-tower': 'landmark',
      clinic: 'building',
      school: 'building',
      'school-annex': 'building',
      'village-hall': 'building',
      shop: 'building',
      'shop-row-1': 'building',
      'shop-row-2': 'building',
      'house-riverside': 'building',
      'house-lane': 'building',
      'house-north': 'building',
      'house-market': 'building',
      'village-well': 'landmark',
      'forest-watchtower-base': 'tower',
      'forest-campsite-tent': 'tent',
      'research-outpost': 'building',
      'forest-clearing-east': 'clearing',
      'forest-clearing-north': 'clearing',
      'forest-trailhead': 'landmark',
      'forest-restricted-gate-west': 'gate',
      'forest-restricted-gate-east': 'gate',
      'underground-facility-footprint': 'building',
      'facility-security-zone': 'restricted-room',
      'facility-laboratory-zone': 'restricted-room',
      'facility-archive-zone': 'room',
      'facility-transmission-zone': 'room',
      'facility-generator-zone': 'restricted-room',
      'facility-yard': 'gate',
    };
    for (const [id, kind] of Object.entries(required)) {
      const found = MAP_STRUCTURES.find((s) => s.id === id);
      expect(found, `missing structure ${id}`).toBeDefined();
      expect(found!.kind, `kind of ${id}`).toBe(kind);
    }
    for (const id of WORLD_BUILDINGS.map((b) => b.id)) {
      expect(ids, `legacy building ${id}`).toContain(id);
    }
    for (const id of WORLD_FOOTPRINTS.map((f) => f.id)) {
      expect(ids, `legacy footprint ${id}`).toContain(id);
    }
    expect(MAP_STRUCTURES.filter((s) => s.id.startsWith('station-fence-')).length).toBeGreaterThanOrEqual(3);
    expect(MAP_STRUCTURES.filter((s) => s.id.startsWith('facility-corridor-')).length).toBeGreaterThanOrEqual(3);
  });

  it('ONLY the station building and facility shell are containers', () => {
    const containers = MAP_STRUCTURES.filter((s) => s.container).map((s) => s.id).sort();
    expect(containers).toEqual(['radio-station-building', 'underground-facility-footprint']);
  });

  it('every polygon lies inside WORLD_BOUNDS and has >= 4 points', () => {
    for (const s of MAP_STRUCTURES) {
      expect(s.points.length).toBeGreaterThanOrEqual(4);
      for (const p of s.points) {
        expect(p.x, `${s.id} x`).toBeGreaterThanOrEqual(WORLD_BOUNDS.minX);
        expect(p.x, `${s.id} x`).toBeLessThanOrEqual(WORLD_BOUNDS.maxX);
        expect(p.z, `${s.id} z`).toBeGreaterThanOrEqual(WORLD_BOUNDS.minZ);
        expect(p.z, `${s.id} z`).toBeLessThanOrEqual(WORLD_BOUNDS.maxZ);
      }
    }
  });

  it('village has >= 10 houses; facility has >= 3 restricted rooms', () => {
    const houses = MAP_STRUCTURES.filter(
      (s) => s.area === 'village' && s.kind === 'building' && /(house-|clinic|school|hall|shop)/.test(s.id),
    );
    const actualHouses = MAP_STRUCTURES.filter((s) => s.area === 'village' && s.kind === 'building');
    expect(actualHouses.length).toBeGreaterThanOrEqual(10);
    expect(houses.length).toBeGreaterThanOrEqual(10);
    expect(MAP_STRUCTURES.filter((s) => s.area === 'facility' && s.kind === 'restricted-room').length)
      .toBeGreaterThanOrEqual(3);
  });

  it('every opaque non-container structure has a door', () => {
    for (const s of opaqueNonContainers) {
      expect(s.door, `door missing on ${s.id}`).toBeDefined();
    }
  });

  it('opaque non-container structures do not overlap each other', () => {
    for (let i = 0; i < opaqueNonContainers.length; i += 1) {
      for (let j = i + 1; j < opaqueNonContainers.length; j += 1) {
        const a = opaqueNonContainers[i]!;
        const b = opaqueNonContainers[j]!;
        if (a.area !== b.area) continue;
        expect(polygonsOverlap(a.points, b.points), `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
  });
});

describe('MapDetail — MAP_ROADS', () => {
  it('has >= 24 routes, unique ids, all 9 kinds present, widths and point counts valid', () => {
    expect(MAP_ROADS.length).toBeGreaterThanOrEqual(24);
    const ids = MAP_ROADS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    const kinds = new Set(MAP_ROADS.map((r) => r.kind));
    for (const kind of ['access', 'road', 'lane', 'alley', 'trail', 'footpath', 'restricted', 'service', 'corridor']) {
      expect(kinds.has(kind as MapRoad['kind']), `kind ${kind}`).toBe(true);
    }
    for (const r of MAP_ROADS) {
      expect(r.points.length, `${r.id} point count`).toBeGreaterThanOrEqual(5);
      expect(r.width, `${r.id} width`).toBeGreaterThanOrEqual(0.8);
      expect(r.width, `${r.id} width`).toBeLessThanOrEqual(3.2);
    }
  });

  it('every road has length/chord ratio >= 1.05', () => {
    for (const r of MAP_ROADS) {
      let length = 0;
      for (let i = 1; i < r.points.length; i += 1) length += dist(r.points[i - 1]!, r.points[i]!);
      const chord = dist(r.points[0]!, r.points[r.points.length - 1]!);
      expect(chord, `${r.id} chord`).toBeGreaterThan(0.001);
      expect(length / chord, `${r.id} length/chord`).toBeGreaterThanOrEqual(1.05);
    }
  });

  it('no road vertex inside a water feature', () => {
    const waters = MAP_FEATURES.filter((f) => f.kind === 'water');
    for (const r of MAP_ROADS) {
      for (const p of r.points) {
        for (const w of waters) {
          expect(pointInPolygonInterior(p, w.points), `${r.id} vertex ${pointKey(p)} in ${w.id}`).toBe(false);
        }
      }
    }
  });

  it('no road vertex inside an opaque structure of the same area except terminal at its door', () => {
    for (const r of MAP_ROADS) {
      for (let i = 0; i < r.points.length; i += 1) {
        const p = r.points[i]!;
        const terminal = i === 0 || i === r.points.length - 1;
        for (const s of opaqueNonContainers) {
          if (s.area !== r.from && s.area !== r.to) continue;
          if (!pointInPolygonInterior(p, s.points)) continue;
          const atDoor = terminal && !!s.door && dist(p, s.door) <= 0.6;
          expect(atDoor, `${r.id} vertex ${i} ${pointKey(p)} inside ${s.id} (door ${s.door ? pointKey(s.door) : 'none'})`).toBe(true);
        }
      }
    }
  });

  it('only corridor/access routes may enter a container, and only corridor or terminal access at entrance', () => {
    for (const r of MAP_ROADS) {
      for (let i = 0; i < r.points.length; i += 1) {
        const p = r.points[i]!;
        for (const s of MAP_STRUCTURES.filter((x) => x.container)) {
          if (s.area !== r.from && s.area !== r.to) continue;
          if (!pointInPolygonInterior(p, s.points)) continue;
          if (r.kind === 'corridor') continue;
          const terminal = i === 0 || i === r.points.length - 1;
          const nearEntrance = terminal && (!s.door || dist(p, s.door) <= 1.2);
          expect(
            r.kind === 'access' && nearEntrance,
            `${r.id} ${r.kind} enters container ${s.id} at vertex ${i} ${pointKey(p)}`,
          ).toBe(true);
        }
      }
    }
  });

  it('every road endpoint resolves to another endpoint, a structure door, or a junction', () => {
    const endpoints: WorldPoint[] = MAP_ROADS.flatMap((r) => [r.points[0]!, r.points[r.points.length - 1]!]);
    const doors = MAP_STRUCTURES.filter((s) => s.door).map((s) => s.door!);
    for (const r of MAP_ROADS) {
      for (const p of [r.points[0]!, r.points[r.points.length - 1]!]) {
        const sameRoadEnd = r.points[0] !== p && dist(p, r.points[0]!) <= 1.0 ||
          r.points[r.points.length - 1] !== p && dist(p, r.points[r.points.length - 1]!) <= 1.0;
        const otherEnd = endpoints.some((e) => e !== p && dist(p, e) <= 1.0);
        const door = doors.some((d) => dist(p, d) <= 0.6);
        const junction = MAP_JUNCTIONS.some((j) => dist(p, j.point) <= 1.0);
        expect(otherEnd || door || junction, `${r.id} endpoint ${pointKey(p)} (sameRoadEnd=${sameRoadEnd})`).toBe(true);
      }
    }
  });

  it('road graph connects all four areas', () => {
    const graph = mapRoadGraph();
    expect(Object.keys(graph).length).toBe(MAP_ROADS.length);
    expect(mapNetworkConnected()).toBe(true);
  });

  it('roads reaching buildings terminate within 0.6 of their door', () => {
    const doorStructures = MAP_STRUCTURES.filter((s) => s.area === 'village' && isOpaque(s) && s.door);
    for (const id of ['village-clinic-alley', 'village-school-alley', 'village-hall-alley', 'village-shop-alley']) {
      const r = MAP_ROADS.find((x) => x.id === id)!;
      const end = r.points[r.points.length - 1]!;
      expect(doorStructures.some((s) => dist(end, s.door!) <= 0.6), `${id} endpoint at a door`).toBe(true);
    }
  });
});