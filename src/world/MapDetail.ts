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

import type { GameArea } from '../gameplay/SaveGame';
import { WORLD_BOUNDS, type WorldPoint } from './AreaLayout';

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
// Design: each polygon is a 16-vertex superellipse (exponent n = 4, margin = 3)
// generated in the area's local space and mapped through worldFromLocal(area, lx, lz).
// For hw/hd inside a=hw+3, b=hd+3: |hw/a|^4 + |hd/b|^4 <= 0.94 <= 1, guaranteeing
// containment of all four gameplay rectangle corners without self-intersection.
// Terrain polygons are map-only display data and MUST NOT be used by `areaAt`.
// -------------------------------------------------------

// ----- Radio-station: center (0,0), rotation PI, 20x32 -----
// Gameplay rectangle: x [-10, 10], z [-16, 16]
// Terrain envelope (superellipse a=13, b=19, n=4): x [-13, 13], z [-19, 19]
const RADIO_STATION_POINTS: readonly WorldPoint[] = [
  { x: -13, z: 0 },
  { x: -12.5, z: -11.75 },
  { x: -10.93, z: -15.98 },
  { x: -8.04, z: -18.26 },
  { x: 0, z: -19 },
  { x: 8.04, z: -18.26 },
  { x: 10.93, z: -15.98 },
  { x: 12.5, z: -11.75 },
  { x: 13, z: 0 },
  { x: 12.5, z: 11.75 },
  { x: 10.93, z: 15.98 },
  { x: 8.04, z: 18.26 },
  { x: 0, z: 19 },
  { x: -8.04, z: 18.26 },
  { x: -10.93, z: 15.98 },
  { x: -12.5, z: 11.75 },
];

// ----- Village: center (-40,-20), rotation -PI/4, 26x32 -----
// Gameplay rectangle: rotated corners worldFromLocal('village', ±13, ±16)
// Terrain envelope (superellipse a=16, b=19, n=4): x [-60.81, -19.19], z [-40.81, 0.81]
const VILLAGE_POINTS: readonly WorldPoint[] = [
  { x: -28.69, z: -8.69 },
  { x: -37.44, z: -0.81 },
  { x: -41.78, z: 0.81 },
  { x: -45.91, z: -0.09 },
  { x: -53.44, z: -6.56 },
  { x: -59.91, z: -14.09 },
  { x: -60.81, z: -18.22 },
  { x: -59.19, z: -22.56 },
  { x: -51.31, z: -31.31 },
  { x: -42.56, z: -39.19 },
  { x: -38.22, z: -40.81 },
  { x: -34.09, z: -39.91 },
  { x: -26.56, z: -33.44 },
  { x: -20.09, z: -25.91 },
  { x: -19.19, z: -21.78 },
  { x: -20.81, z: -17.44 },
];

// ----- Forest: center (-54,-55), rotation 0, 26x32 -----
// Gameplay rectangle: x [-67, -41], z [-71, -39]
// Terrain envelope (superellipse a=16, b=19, n=4): x [-70, -38], z [-74, -36]
const FOREST_POINTS: readonly WorldPoint[] = [
  { x: -38, z: -55 },
  { x: -38.62, z: -43.25 },
  { x: -40.55, z: -39.02 },
  { x: -44.1, z: -36.74 },
  { x: -54, z: -36 },
  { x: -63.9, z: -36.74 },
  { x: -67.45, z: -39.02 },
  { x: -69.38, z: -43.25 },
  { x: -70, z: -55 },
  { x: -69.38, z: -66.75 },
  { x: -67.45, z: -70.98 },
  { x: -63.9, z: -73.26 },
  { x: -54, z: -74 },
  { x: -44.1, z: -73.26 },
  { x: -40.55, z: -70.98 },
  { x: -38.62, z: -66.75 },
];

// ----- Facility: center (33,-55), rotation 0, 26x32 -----
// Gameplay rectangle: x [20, 46], z [-71, -39]
// Terrain envelope (superellipse a=16, b=19, n=4): x [17, 49], z [-74, -36]
const FACILITY_POINTS: readonly WorldPoint[] = [
  { x: 49, z: -55 },
  { x: 48.38, z: -43.25 },
  { x: 46.45, z: -39.02 },
  { x: 42.9, z: -36.74 },
  { x: 33, z: -36 },
  { x: 23.1, z: -36.74 },
  { x: 19.55, z: -39.02 },
  { x: 17.62, z: -43.25 },
  { x: 17, z: -55 },
  { x: 17.62, z: -66.75 },
  { x: 19.55, z: -70.98 },
  { x: 23.1, z: -73.26 },
  { x: 33, z: -74 },
  { x: 42.9, z: -73.26 },
  { x: 46.45, z: -70.98 },
  { x: 48.38, z: -66.75 },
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

// 15 canopy polygons, each 8–10 vertices, ~4–5.6 world units across.
// All vertices lie strictly inside FOREST_POINTS (superellipse a=16, b=19, n=4
// centered at (-54, -55)).
const ALL_CANOPY_POLYGONS: readonly (readonly WorldPoint[])[] = [
  // Canopy 1: 8 vertices
  [
    { x: -60.4, z: -66 },
    { x: -61.05, z: -64.2 },
    { x: -63, z: -63.79 },
    { x: -64.92, z: -64.22 },
    { x: -65.65, z: -66 },
    { x: -64.71, z: -67.58 },
    { x: -63, z: -68.58 },
    { x: -61.22, z: -67.65 },
  ],
  // Canopy 2: 9 vertices
  [
    { x: -54.44, z: -66 },
    { x: -55.18, z: -64.6 },
    { x: -56.6, z: -63.94 },
    { x: -58.3, z: -63.94 },
    { x: -59.13, z: -65.29 },
    { x: -59.24, z: -66.75 },
    { x: -58.28, z: -68.03 },
    { x: -56.62, z: -68 },
    { x: -55.08, z: -67.47 },
  ],
  // Canopy 3: 8 vertices
  [
    { x: -47, z: -65 },
    { x: -48.17, z: -63.49 },
    { x: -50, z: -62.64 },
    { x: -52.06, z: -63.31 },
    { x: -52.58, z: -65 },
    { x: -52.11, z: -66.73 },
    { x: -50, z: -67.28 },
    { x: -48.13, z: -66.54 },
  ],
  // Canopy 4: 10 vertices
  [
    { x: -42.78, z: -65 },
    { x: -43.34, z: -63.68 },
    { x: -44.27, z: -62.54 },
    { x: -45.65, z: -62.8 },
    { x: -46.73, z: -63.63 },
    { x: -47.36, z: -65 },
    { x: -46.65, z: -66.31 },
    { x: -45.69, z: -67.33 },
    { x: -44.29, z: -67.38 },
    { x: -43.36, z: -66.3 },
  ],
  // Canopy 5: 8 vertices
  [
    { x: -61.75, z: -60 },
    { x: -62.3, z: -58.16 },
    { x: -64, z: -57.25 },
    { x: -65.56, z: -58.31 },
    { x: -66.51, z: -60 },
    { x: -65.73, z: -61.87 },
    { x: -64, z: -62.42 },
    { x: -62.17, z: -61.98 },
  ],
  // Canopy 6: 9 vertices
  [
    { x: -55.6, z: -60 },
    { x: -55.87, z: -58.28 },
    { x: -57.55, z: -57.57 },
    { x: -59.24, z: -57.94 },
    { x: -60.64, z: -59.08 },
    { x: -60.3, z: -60.81 },
    { x: -59.29, z: -62.16 },
    { x: -57.52, z: -62.62 },
    { x: -56.17, z: -61.48 },
  ],
  // Canopy 7: 8 vertices
  [
    { x: -49.75, z: -59 },
    { x: -50.26, z: -57.33 },
    { x: -52, z: -56.96 },
    { x: -53.67, z: -57.4 },
    { x: -54.39, z: -59 },
    { x: -53.5, z: -60.43 },
    { x: -52, z: -61.34 },
    { x: -50.39, z: -60.54 },
  ],
  // Canopy 8: 10 vertices
  [
    { x: -43.16, z: -59 },
    { x: -43.79, z: -57.63 },
    { x: -45.22, z: -56.96 },
    { x: -46.9, z: -56.64 },
    { x: -48.1, z: -57.7 },
    { x: -48.63, z: -59 },
    { x: -48.35, z: -60.45 },
    { x: -46.77, z: -61.03 },
    { x: -45.15, z: -61.23 },
    { x: -43.72, z: -60.41 },
  ],
  // Canopy 9: 8 vertices
  [
    { x: -60.3, z: -54 },
    { x: -61.34, z: -52.41 },
    { x: -63, z: -51.59 },
    { x: -64.87, z: -52.2 },
    { x: -65.3, z: -54 },
    { x: -64.85, z: -55.78 },
    { x: -63, z: -56.44 },
    { x: -61.35, z: -55.58 },
  ],
  // Canopy 10: 9 vertices
  [
    { x: -54.52, z: -53 },
    { x: -55.3, z: -51.46 },
    { x: -56.55, z: -50.26 },
    { x: -58.18, z: -50.78 },
    { x: -59.15, z: -52.15 },
    { x: -59.44, z: -53.96 },
    { x: -58.13, z: -55.12 },
    { x: -56.58, z: -55.55 },
    { x: -55.05, z: -54.77 },
  ],
  // Canopy 11: 8 vertices
  [
    { x: -47.51, z: -53 },
    { x: -48.2, z: -51.34 },
    { x: -50, z: -50.43 },
    { x: -51.7, z: -51.43 },
    { x: -52.67, z: -53 },
    { x: -51.91, z: -54.76 },
    { x: -50, z: -55.21 },
    { x: -48.04, z: -54.81 },
  ],
  // Canopy 12: 9 vertices
  [
    { x: -42.88, z: -52 },
    { x: -43.14, z: -50.31 },
    { x: -44.6, z: -49.52 },
    { x: -46.08, z: -49.98 },
    { x: -47.33, z: -51.08 },
    { x: -47.08, z: -52.82 },
    { x: -46.12, z: -54.11 },
    { x: -44.57, z: -54.64 },
    { x: -43.37, z: -53.49 },
  ],
  // Canopy 13: 8 vertices
  [
    { x: -59.51, z: -47 },
    { x: -60.02, z: -45.32 },
    { x: -62, z: -44.94 },
    { x: -63.85, z: -45.44 },
    { x: -64.75, z: -47 },
    { x: -63.69, z: -48.43 },
    { x: -62, z: -49.31 },
    { x: -60.14, z: -48.58 },
  ],
  // Canopy 14: 10 vertices
  [
    { x: -52.11, z: -46 },
    { x: -52.66, z: -44.48 },
    { x: -54.2, z: -43.8 },
    { x: -55.93, z: -43.46 },
    { x: -57.23, z: -44.55 },
    { x: -57.67, z: -46 },
    { x: -57.45, z: -47.59 },
    { x: -55.81, z: -48.24 },
    { x: -54.14, z: -48.37 },
    { x: -52.6, z: -47.56 },
  ],
  // Canopy 15: 8 vertices
  [
    { x: -44.3, z: -46 },
    { x: -45.31, z: -44.45 },
    { x: -47, z: -43.75 },
    { x: -48.89, z: -44.26 },
    { x: -49.31, z: -46 },
    { x: -48.82, z: -47.67 },
    { x: -47, z: -48.38 },
    { x: -45.37, z: -47.5 },
  ],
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
    ],
  },
  // Ridge/relief bands north of the forest
  {
    id: 'ridge-north-forest',
    area: 'forest',
    kind: 'ridge',
    points: RIDGE_NORTH_FOREST_POINTS,
  },
  // Canopy features: 15 irregular polygons inside the forest terrain
  ...ALL_CANOPY_POLYGONS.map((points, i): MapFeature => ({
    id: `canopy-${i + 1}`,
    area: 'forest',
    kind: 'canopy',
    points,
  })),
];

// Verify canopy count: 15 (within 10-18 range)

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
  let maxZ = Number.NEGATIVE_INFINITY;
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
  return p.x >= WORLD_BOUNDS.minX && p.x <= WORLD_BOUNDS.maxX && p.z >= WORLD_BOUNDS.minZ && p.z <= WORLD_BOUNDS.maxZ;
}