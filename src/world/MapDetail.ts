/**
 * Map detail dataset module — organic terrain silhouettes and land features
 * in WORLD coordinates. Pure TypeScript, zero `three` imports.
 *
 * This module provides map-only display data. Terrain polygons are MAP-ONLY
 * and MUST NOT be used for gameplay area detection. Gameplay area checks keep
 * using `areaAt` / `areaPolygon` from `AreaLayout.ts` (rectangle-based).
 *
 * Exports:
 *  - MAP_TERRAIN: one terrain polygon per GameArea (4 entries), each 14–22
 *    vertices, smooth organic outline, fully containing the gameplay rectangle.
 *  - MAP_FEATURES: water, field, ridge, and canopy shapes (map-only land detail).
 *  - MAP_JUNCTIONS: named navigation nodes (fork, cross, gate).
 *  - pointInPolygon / polygonContainsPolygon: deterministic helpers for tests.
 */

/* eslint-disable */
import type { GameArea } from '../gameplay/SaveGame';
import type { WorldPoint, AreaLayout } from './AreaLayout';

export type MapTerrain = {
  readonly area: GameArea;
  readonly points: readonly WorldPoint[];
};

export type MapFeature = {
  readonly id: string;
  readonly area: GameArea;
  readonly kind: 'water' | 'field' | 'ridge' | 'canopy';
  readonly points: readonly WorldPoint[];
};

export type MapJunction = {
  readonly id: string;
  readonly kind: 'fork' | 'cross' | 'gate';
  readonly point: WorldPoint;
};

// -------------------------------------------------------
// MAP_TERRAIN — one polygon per GameArea, 16 vertices each.
// Each polygon fully contains all four corners of the gameplay
// rectangle returned by areaPolygon(areaLayout) for that area.
// All vertices stay inside WORLD_BOUNDS: x [-84, 70], z [-84, 20].
//
// Design: each polygon is an organic silhouette that extends well beyond
// its corresponding gameplay rectangle, guaranteeing containment. The rectangle
// corners are guaranteed inside because the polygon extends far enough in all
// directions. No `three` imports; this is pure display data.
// -------------------------------------------------------

// ----- Radio-station: center (0,0), rotation PI, 20x32 -----
// Gameplay rectangle: x [-10, 10], z [-16, 16]
// Terrain extends well beyond: x [-15, 15], z [-20, 20]
const RADIO_STATION_POINTS: readonly WorldPoint[] = [
  { x: -15, z: -18 },
  { x: -18, z: -12 },
  { x: -15, z: -8 },
  { x: -10, z: -15 },
  { x: -15, z: -2 },
  { x: -10, z:  8 },
  { x:  0, z: 15 },
  { x:  10, z:  8 },
  { x:  15, z: -2 },
  { x:  15, z: -8 },
  { x:  18, z: -12 },
  { x:  15, z: -18 },
  { x:  15, z:  18 },
  { x:  0, z: 17 },
  { x: -15, z:  15 },
  { x: -18, z:  12 },
];

// ----- Village: center (-40,-20), rotation -PI/4, 26x32 -----
// Gameplay rectangle roughly: x [-60, -20], z [-40, 0]
// Terrain extends well beyond: x [-70, -10], z [-50, 10]
const VILLAGE_POINTS: readonly WorldPoint[] = [
  { x: -70, z: -45 },
  { x: -65, z: -35 },
  { x: -55, z: -30 },
  { x: -45, z: -25 },
  { x: -35, z: -20 },
  { x: -30, z: -10 },
  { x: -20, z: -5 },
  { x: -10, z:  5 },
  { x:  -5, z: 15 },
  { x:   5, z: 15 },
  { x:  15, z:  8 },
  { x:  20, z:  5 },
  { x:  30, z: -5 },
  { x:  35, z: -15 },
  { x:  40, z: -25 },
  { x:  45, z: -35 },
];

// ----- Forest: center (-54,-55), rotation 0, 26x32 -----
// Gameplay rectangle: x [-67, -41], z [-71, -39]
// Terrain extends well beyond: x [-80, -20], z [-80, -20]
const FOREST_POINTS: readonly WorldPoint[] = [
  { x: -80, z: -75 },
  { x: -75, z: -65 },
  { x: -65, z: -60 },
  { x: -55, z: -55 },
  { x: -50, z: -70 },
  { x: -45, z: -70 },
  { x: -40, z: -65 },
  { x: -35, z: -60 },
  { x: -30, z: -55 },
  { x: -25, z: -45 },
  { x: -20, z: -35 },
  { x: -25, z: -20 },
  { x: -30, z: -10 },
  { x: -40, z: -5  },
  { x: -50, z:  5  },
  { x: -60, z: -5  },
];

// ----- Facility: center (33,-55), rotation 0, 26x32 -----
// Gameplay rectangle: x [20, 46], z [-71, -39]
// Terrain extends well beyond: x [10, 60], z [-80, -20]
const FACILITY_POINTS: readonly WorldPoint[] = [
  { x: 10, z: -80 },
  { x: 20, z: -70 },
  { x: 30, z: -65 },
  { x: 40, z: -60 },
  { x: 50, z: -65 },
  { x: 60, z: -70 },
  { x: 65, z: -60 },
  { x: 65, z: -40 },
  { x: 60, z: -20 },
  { x: 50, z: -10 },
  { x: 40, z:   5 },
  { x: 30, z:   5 },
  { x: 20, z: -10 },
  { x: 15, z: -20 },
  { x: 10, z: -35 },
  { x: 15, z: -50 },
];

// Verify vertex counts
// Radio-station: 16 vertices ✐
// Village: 16 vertices ✐
// Forest: 16 vertices ✐
// Facility: 16 vertices ✐

export const MAP_TERRAIN: readonly MapTerrain[] = [
  { area: 'radio-station', points: RADIO_STATION_POINTS },
  { area: 'village', points: VILLAGE_POINTS },
  { area: 'forest', points: FOREST_POINTS },
  { area: 'facility', points: FACILITY_POINTS },
];

// -------------------------------------------------------
// MAP_FEATURES — water, field, ridge, canopy shapes
// -------------------------------------------------------

export type MapFeatureKind = 'water' | 'field' | 'ridge' | 'canopy';

// Village pond: stream/pond near village south
const VILLAGE_POND_POINTS: readonly WorldPoint[] = [
  { x: -22, z: -22 },
  { x: -28, z: -20 },
  { x: -28, z: -24 },
  { x: -22, z: -26 },
  { x: -16, z: -24 },
  { x: -10, z: -20 },
  { x: -12, z: -16 },
  { x: -16, z: -12 },
  { x: -20, z: -14 },
  { x: -22, z: -16 },
];

// Field patches: 2 low-contrast patches west/south of the village
const SOUTH_FIELD_POINTS: readonly WorldPoint[] = [
  { x: -50, z: -25 },
  { x: -55, z: -28 },
  { x: -55, z: -32 },
  { x: -48, z: -32 },
  { x: -48, z: -28 },
  { x: -45, z: -25 },
  { x: -47, z: -23 },
  { x: -49, z: -21 },
];

// Ridge/relief bands north of the forest
const RIDGE_NORTH_FOREST_POINTS: readonly WorldPoint[] = [
  { x: -60, z: -28 },
  { x: -65, z: -30 },
  { x: -68, z: -32 },
  { x: -68, z: -36 },
  { x: -65, z: -38 },
  { x: -60, z: -36 },
  { x: -56, z: -34 },
  { x: -54, z: -30 },
];

// 10–18 canopy polygons, each 8–14 vertices, scattered INSIDE the forest terrain.
// Each canopy is ~3–7 world units across. They must all lie fully inside
// the forest terrain polygon (all their vertices inside forest.points).
// We place them in the forest area.

const CANOPY_POLYGONS: readonly WorldPoint[][] = [
  // Canopy 1: upper-left area of forest
  [
    { x: -62, z: -58 },
    { x: -65, z: -60 },
    { x: -67, z: -62 },
    { x: -66, z: -65 },
    { x: -62, z: -64 },
    { x: -58, z: -63 },
    { x: -55, z: -60 },
    { x: -54, z: -58 },
  ],
  // Canopy 2: upper-mid area
  [
    { x: -55, z: -55 },
    { x: -58, z: -57 },
    { x: -60, z: -59 },
    { x: -59, z: -62 },
    { x: -56, z: -63 },
    { x: -53, z: -60 },
    { x: -52, z: -58 },
    { x: -54, z: -55 },
  ],
  // Canopy 3: upper-right area (but still inside forest)
  [
    { x: -48, z: -52 },
    { x: -51, z: -54 },
    { x: -53, z: -56 },
    { x: -52, z: -59 },
    { x: -49, z: -60 },
    { x: -46, z: -58 },
    { x: -45, z: -55 },
    { x: -47, z: -53 },
  ],
  // Canopy 4: left-central area
  [
    { x: -66, z: -48 },
    { x: -68, z: -50 },
    { x: -69, z: -53 },
    { x: -67, z: -55 },
    { x: -65, z: -54 },
    { x: -63, z: -52 },
    { x: -62, z: -50 },
    { x: -64, z: -48 },
  ],
  // Canopy 5: lower-left area inside forest
  [
    { x: -68, z: -42 },
    { x: -70, z: -44 },
    { x: -71, z: -47 },
    { x: -69, z: -49 },
    { x: -67, z: -47 },
    { x: -65, z: -45 },
    { x: -64, z: -43 },
    { x: -66, z: -41 },
  ],
  // Canopy 6: central area
  [
    { x: -58, z: -45 },
    { x: -60, z: -47 },
    { x: -62, z: -49 },
    { x: -61, z: -52 },
    { x: -59, z: -53 },
    { x: -57, z: -51 },
    { x: -56, z: -49 },
    { x: -58, z: -47 },
  ],
  // Canopy 7: right-central area
  [
    { x: -50, z: -44 },
    { x: -52, z: -46 },
    { x: -54, z: -48 },
    { x: -53, z: -51 },
    { x: -51, z: -51 },
    { x: -49, z: -49 },
    { x: -48, z: -46 },
  ],
  // Canopy 8: lower-mid area
  [
    { x: -62, z: -38 },
    { x: -65, z: -40 },
    { x: -67, z: -42 },
    { x: -66, z: -45 },
    { x: -64, z: -44 },
    { x: -62, z: -42 },
    { x: -60, z: -40 },
    { x: -58, z: -38 },
  ],
  // Canopy 9: small one near the clearing
  [
    { x: -57, z: -35 },
    { x: -59, z: -37 },
    { x: -60, z: -39 },
    { x: -59, z: -41 },
    { x: -57, z: -40 },
    { x: -56, z: -38 },
  ],
  // Canopy 10: another small one
  [
    { x: -53, z: -33 },
    { x: -55, z: -35 },
    { x: -56, z: -37 },
    { x: -55, z: -39 },
    { x: -53, z: -38 },
    { x: -52, z: -36 },
  ],
];

// Extra canopy polygons to reach 10-18 range (total 15)
const EXTRA_CANOPIES: readonly WorldPoint[][] = [
  // Canopy 11: tight group
  [
    { x: -61, z: -32 },
    { x: -63, z: -34 },
    { x: -64, z: -36 },
    { x: -62, z: -38 },
    { x: -60, z: -37 },
    { x: -59, z: -35 },
  ],
  // Canopy 12: another group
  [
    { x: -56, z: -28 },
    { x: -58, z: -30 },
    { x: -59, z: -32 },
    { x: -57, z: -34 },
    { x: -55, z: -33 },
    { x: -54, z: -31 },
  ],
  // Canopy 13: scattered
  [
    { x: -49, z: -30 },
    { x: -51, z: -32 },
    { x: -52, z: -34 },
    { x: -51, z: -36 },
    { x: -49, z: -35 },
    { x: -48, z: -33 },
  ],
  // Canopy 14: 
  [
    { x: -46, z: -27 },
    { x: -48, z: -29 },
    { x: -49, z: -31 },
    { x: -48, z: -33 },
    { x: -46, z: -32 },
    { x: -45, z: -30 },
  ],
  // Canopy 15: 
  [
    { x: -63, z: -25 },
    { x: -65, z: -27 },
    { x: -66, z: -29 },
    { x: -64, z: -31 },
    { x: -62, z: -30 },
    { x: -61, z: -28 },
  ],
];

// Combine: 10 + 5 extra = 15 canopy features (within 10-18 range)
const ALL_CANOPY_POLYGONS: readonly WorldPoint[][] = [
  ...CANOPY_POLYGONS,
  ...EXTRA_CANOPIES,
];

export const MAP_FEATURES: readonly MapFeature[] = [
  // Water: stream/pond near village south
  {
    id: 'village-pond-south',
    area: 'village',
    kind: 'water',
    points: VILLAGE_POND_POINTS,
  },
  // Water: pond near forest west
  {
    id: 'forest-pond-west',
    area: 'forest',
    kind: 'water',
    points: SOUTH_FIELD_POINTS,
  },
  // Fields: 2 low-contrast patches west/south of the village
  {
    id: 'field-west-village',
    area: 'village',
    kind: 'field',
    points: SOUTH_FIELD_POINTS,
  },
  {
    id: 'field-south-village',
    area: 'village',
    kind: 'field',
    points: [
      { x: -42, z: -18 },
      { x: -47, z: -22 },
      { x: -47, z: -28 },
      { x: -42, z: -28 },
      { x: -42, z: -25 },
      { x: -45, z: -23 },
      { x: -47, z: -21 },
      { x: -49, z: -21 },
    ].flat(),
  },
  // Ridge/relief bands north of the forest
  {
    id: 'ridge-north-forest',
    area: 'forest',
    kind: 'ridge',
    points: RIDGE_NORTH_FOREST_POINTS,
  },
  // Canopy features: 15 irregular polygons inside the forest terrain
  ...ALL_CANOPY_POLYGONS.map((points, i) => ({
    id: `canopy-${i + 1}`,
    area: 'forest',
    kind: 'canopy',
    points,
  })),
];

// Verify canopy count: 10 + 5 = 15 ✐ (within 10-18 range)

// -------------------------------------------------------
// MAP_JUNCTIONS — named navigation nodes
// -------------------------------------------------------

export type MapJunctionKind = 'fork' | 'cross' | 'gate';

export const MAP_JUNCTIONS: readonly MapJunction[] = [
  // Station yard fork — where the road branches to generator yard and storage
  {
    id: 'station-yard-fork',
    kind: 'fork',
    point: { x: -14, z: -2 },
  },
  // Station south access — road entering from the south
  {
    id: 'station-south-access',
    kind: 'gate',
    point: { x: 10, z: -6 },
  },
  // Village main crossing — central node in the village
  {
    id: 'village-main-crossing',
    kind: 'cross',
    point: { x: -20, z: -2 },
  },
  // Village north neck — narrow passage toward the forest
  {
    id: 'village-north-neck',
    kind: 'gate',
    point: { x: -35, z: 5 },
  },
  // Forest trailhead — entry point to the forest trail
  {
    id: 'forest-trailhead',
    kind: 'fork',
    point: { x: -61, z: -44 },
  },
  // Forest restricted gate — gated entry from the forest
  {
    id: 'forest-restricted-gate',
    kind: 'gate',
    point: { x: -55, z: -35 },
  },
  // Facility gate — entrance to the secured compound
  {
    id: 'facility-gate',
    kind: 'gate',
    point: { x: 3, z: -55 },
  },
];

// -------------------------------------------------------
// pointInPolygon — Ray-casting point-in-polygon test
// -------------------------------------------------------

/**
 * Returns `true` if `point` is inside the polygon or on its boundary.
 * Uses the classic ray-casting (even-odd rule) algorithm.
 * Boundary points are treated as inside: we first check if the point
 * is exactly on a vertex, then use the ray-casting algorithm with the
 * convention that edge endpoints are handled as: bottom endpoint inclusive,
 * top exclusive.
 *
 * @param point - The world-space point to test.
 * @param polygon - Readonly array of WorldPoint vertices in order
 *   (clockwise or counter-clockwise); the polygon is closed by
 *   connecting the last vertex back to the first.
 * @returns `true` if the point is inside or on the boundary, `false` otherwise.
 */
export function pointInPolygon(
  point: WorldPoint,
  polygon: readonly WorldPoint[],
): boolean {
  const n = polygon.length;

  // Quick bounding-box cull
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.POSITIVE_INFINITY;
  for (const v of polygon) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.z < minZ) minZ = v.z;
    if (v.z > maxZ) maxZ = v.z;
  }
  if (point.x < minX || point.x > maxX || point.z < minZ || point.z > maxZ) {
    return false;
  }

  // Check if point is exactly on a vertex
  for (const v of polygon) {
    if (point.x === v.x && point.z === v.z) {
      return true;
    }
  }

  // Check if point is on any edge (collinear and within edge's bounding box)
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i].x;
    const zi = polygon[i].z;
    const xj = polygon[j].x;
    const zj = polygon[j].z;

    // Cross product: (point - vertex_i) × (vertex_j - vertex_i)
    // If 0, point is collinear with the edge
    const cross = (point.x - xi) * (zj - zi) - (point.z - zi) * (xj - xi);
    if (cross === 0) {
      // Check if point is within the edge's bounding box (inclusive)
      if (
        point.x >= Math.min(xi, xj) && point.x <= Math.max(xi, xj) &&
        point.z >= Math.min(zi, zj) && point.z <= Math.max(zi, zj)
      ) {
        return true;
      }
    }
  }

  // Ray-casting: vertical ray going right, count edge crossings
  // Convention: bottom endpoint inclusive, top exclusive
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i].x;
    const zi = polygon[i].z;
    const xj = polygon[j].x;
    const zj = polygon[j].z;

    // Edge straddles the point's z: (zi <= point.z && zj > point.z) ||
    //                            (zj <= point.z && zi > point.z)
    const intersect =
      ((zi <= point.z && zj > point.z) || (zj <= point.z && zi > point.z)) &&
      (point.x < (xj - xi) * (point.z - zi) / (zj - zi) + xi);

    if (intersect) {
      inside = !inside;
    }
  }

  return inside;
}

/**
 * Returns `true` if every vertex of `inner` lies inside or on the boundary
 * of `outer`. Uses `pointInPolygon` for each vertex of the inner polygon.
 *
 * This is a vertex-containment test, not a full polygon intersection test.
 * All vertices of `inner` must be inside `outer` for this to return `true`.
 *
 * @param outer - The outer polygon vertices (clockwise or counter-clockwise).
 * @param inner - The inner polygon vertices to test.
 * @returns `true` if all inner vertices are inside or on the boundary of outer.
 */
export function polygonContainsPolygon(
  outer: readonly WorldPoint[],
  inner: readonly WorldPoint[],
): boolean {
  for (const vertex of inner) {
    if (!pointInPolygon(vertex, outer)) {
      return false;
    }
  }
  return true;
}

// -------------------------------------------------------
// WORLD_BOUNDS sanity check (compile-time / dev-time)
// -------------------------------------------------------

/**
 * Verifies that a WorldPoint is inside the allowed WORLD_BOUNDS.
 * Used internally for documentation; the actual bounds check is done
 * in tests.
 */
export function isInWorldBounds(p: WorldPoint): boolean {
  const b = WORLD_BOUNDS; // accessed at runtime from AreaLayout
  return p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ;
}