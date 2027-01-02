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
 *  - MAP_STRUCTURES: detailed per-region structures (buildings, rooms,
 *    corridors, towers, clearings, gates, fences, landmarks). `container: true`
 *    marks the two area shells (station main building and facility footprint);
 *    opaque kinds are building/outbuilding/tower/tent. Opaque non-container
 *    structures never overlap and always carry a door.
 *  - MAP_ROADS: curved hierarchical road network (>=24 routes). Road vertices
 *    never enter opaque structure interiors except at terminal doors, never
 *    cross water features, and connect all four regions through the endpoint
 *    graph exposed by mapRoadGraph() / mapNetworkConnected().
 *  - pointInPolygon / polygonContainsPolygon: deterministic helpers for tests.
 */

import type { GameArea } from '../gameplay/SaveGame';
import { WORLD_BOUNDS, worldFromLocal, type WorldPoint } from './AreaLayout';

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

// Forest pond west: an irregular dark pool inside the western forest edge,
// clear of the village, trails, and watchtower approach.
const FOREST_POND_POINTS: readonly WorldPoint[] = [
  { x: -66.2, z: -61.5 },
  { x: -67.8, z: -61.1 },
  { x: -69.2, z: -59.4 },
  { x: -69.5, z: -57.2 },
  { x: -68.6, z: -55.2 },
  { x: -67.1, z: -54.4 },
  { x: -65.7, z: -55.8 },
  { x: -65.4, z: -58.2 },
  { x: -65.6, z: -60.1 },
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
    points: FOREST_POND_POINTS,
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
  // Station south map edge — where the access road enters the map
  {
    id: 'station-south-edge',
    kind: 'gate',
    point: { x: 12, z: 19 },
  },
  // Village east gate — road from the station meets the village
  {
    id: 'village-east-gate',
    kind: 'gate',
    point: worldFromLocal('village', 13.2, -12),
  },
  // Village west gate — road toward the forest and north lane
  {
    id: 'village-west-gate',
    kind: 'gate',
    point: worldFromLocal('village', -13.5, -8),
  },
  // Village crossroad centre — shared node for main/cross streets and alleys
  {
    id: 'village-cross-center',
    kind: 'cross',
    point: worldFromLocal('village', 4.6, -1.2),
  },
  // Village cross street north node
  {
    id: 'village-cross-north',
    kind: 'cross',
    point: worldFromLocal('village', 4.8, 6.2),
  },
  // Village market fork — alley toward the shop
  {
    id: 'village-market-fork',
    kind: 'fork',
    point: worldFromLocal('village', 2.0, 2.4),
  },
  // Village school fork — alley toward the school
  {
    id: 'village-school-fork',
    kind: 'fork',
    point: worldFromLocal('village', -4.0, 2.5),
  },
  // Forest clearing nodes — trail termini inside the clearings
  {
    id: 'forest-clearing-east',
    kind: 'fork',
    point: { x: -53, z: -50 },
  },
  {
    id: 'forest-clearing-north',
    kind: 'fork',
    point: { x: -62, z: -46 },
  },
  // Facility tunnel spine junctions — one per branch corridor
  {
    id: 'facility-junction-generator',
    kind: 'fork',
    point: worldFromLocal('facility', -9.5, 1.8),
  },
  {
    id: 'facility-junction-security',
    kind: 'fork',
    point: worldFromLocal('facility', -6, 0.4),
  },
  {
    id: 'facility-junction-lab',
    kind: 'fork',
    point: worldFromLocal('facility', 1.5, -0.8),
  },
  {
    id: 'facility-junction-archive',
    kind: 'fork',
    point: worldFromLocal('facility', 5, 2.0),
  },
  {
    id: 'facility-junction-transmission',
    kind: 'fork',
    point: worldFromLocal('facility', 8.5, 0),
  },
  // Facility service loop south end
  {
    id: 'facility-service-south',
    kind: 'gate',
    point: { x: 33, z: -76 },
  },
];

// -------------------------------------------------------
// MAP_STRUCTURES — detailed per-region structures (map-only)
// -------------------------------------------------------
//
// SEMANTICS:
//  - `container: true` marks an area-level shell which other structures MAY
//    nest inside. ONLY the station main building (radio-station-building) and
//    the facility shell (underground-facility-footprint) are containers.
//  - `opaque` = kind in {building, outbuilding, tower, tent}. Rooms, corridors,
//    fences, gates, clearings and landmarks are non-opaque and may nest inside
//    containers. Opaque non-container structures must NOT overlap each other.
//  - `door` is a WORLD-space point (with an optional world-space facing angle
//    in radians). The source local facing angle is converted through the
//    area rotation in `structure()`.
//  - `label` marks structures that may receive a map text label.

export type MapStructureKind =
  | 'building' | 'outbuilding' | 'room' | 'restricted-room' | 'corridor'
  | 'tower' | 'tent' | 'clearing' | 'gate' | 'fence' | 'landmark';

export type MapStructureDoor = {
  readonly x: number;
  readonly z: number;
  readonly angle?: number;
};

export type MapStructure = {
  readonly id: string;
  readonly area: GameArea;
  readonly title: string;
  readonly kind: MapStructureKind;
  readonly points: readonly WorldPoint[];
  readonly door?: MapStructureDoor;
  readonly container: boolean;
  readonly label: boolean;
  readonly revealWithArea?: boolean;
};

export const OPAQUE_STRUCTURE_KINDS: readonly MapStructureKind[] = [
  'building',
  'outbuilding',
  'tower',
  'tent',
];

export function mapStructurePolygon(
  area: GameArea,
  localX: number,
  localZ: number,
  width: number,
  depth: number,
  rotationY = 0,
): readonly WorldPoint[] {
  const corners = [
    { x: -width / 2, z: -depth / 2 },
    { x: width / 2, z: -depth / 2 },
    { x: width / 2, z: depth / 2 },
    { x: -width / 2, z: depth / 2 },
  ];
  return corners.map((corner) => {
    const localRotatedX = corner.x * Math.cos(rotationY) + corner.z * Math.sin(rotationY);
    const localRotatedZ = -corner.x * Math.sin(rotationY) + corner.z * Math.cos(rotationY);
    return worldFromLocal(area, localX + localRotatedX, localZ + localRotatedZ);
  });
}

function mapPolygonFromLocal(
  area: GameArea,
  localPoints: readonly WorldPoint[],
): readonly WorldPoint[] {
  return localPoints.map((point) => worldFromLocal(area, point.x, point.z));
}

type StructureOptions = {
  readonly rotationY?: number;
  readonly door?: { readonly x: number; readonly z: number; readonly angle?: number };
  readonly container?: boolean;
  readonly label?: boolean;
  readonly revealWithArea?: boolean;
};

function structure(
  area: GameArea,
  id: string,
  title: string,
  kind: MapStructureKind,
  localX: number,
  localZ: number,
  width: number,
  depth: number,
  options: StructureOptions = {},
): MapStructure {
  let door: MapStructureDoor | undefined;
  if (options.door) {
    const world = worldFromLocal(area, options.door.x, options.door.z);
    if (options.door.angle === undefined) {
      door = { x: world.x, z: world.z };
    } else {
      const ahead = worldFromLocal(
        area,
        options.door.x + Math.cos(options.door.angle),
        options.door.z + Math.sin(options.door.angle),
      );
      door = {
        x: world.x,
        z: world.z,
        angle: Math.atan2(ahead.z - world.z, ahead.x - world.x),
      };
    }
  }
  return {
    id,
    area,
    title,
    kind,
    points: mapStructurePolygon(area, localX, localZ, width, depth, options.rotationY),
    ...(door ? { door } : {}),
    container: options.container ?? false,
    label: options.label ?? true,
    ...(options.revealWithArea === undefined ? {} : { revealWithArea: options.revealWithArea }),
  };
}

const HALF_PI = Math.PI / 2;

export const MAP_STRUCTURES: readonly MapStructure[] = [
  // ---------- Radio Station (south-centre) ----------
  structure('radio-station', 'radio-station-building', 'Stasiun Radio', 'building', 0, 0, 20, 32, {
    container: true,
    door: { x: 10, z: 0, angle: 0 },
  }),
  structure('radio-station', 'station-control-room', 'Ruang Kontrol', 'room', 6, -10, 7, 10, {
    label: false,
  }),
  structure('radio-station', 'station-safe-room', 'Ruang Aman', 'room', 0, 12, 12, 8, {
    door: { x: 0, z: 8, angle: -HALF_PI },
  }),
  structure('radio-station', 'station-generator-room', 'Ruang Genset', 'outbuilding', 11.35, -8, 2.6, 4.4, {
    door: { x: 12.65, z: -8, angle: 0 },
  }),
  structure('radio-station', 'station-storage', 'Gudang Stasiun', 'outbuilding', 11.4, 6, 2.6, 4.2, {
    door: { x: 12.7, z: 6, angle: 0 },
  }),
  structure('radio-station', 'station-tower-base', 'Menara Radio', 'tower', 11.35, -11.8, 1.8, 1.8, {
    door: { x: 12.25, z: -11.8, angle: 0 },
  }),
  structure('radio-station', 'station-radio-tower', 'Pemancar Radio', 'landmark', 11.35, -11.8, 0.8, 0.8),
  structure('radio-station', 'station-fence-north', 'Pagar Utara', 'fence', 0, -18.2, 10, 0.5, { label: false }),
  structure('radio-station', 'station-fence-south', 'Pagar Selatan', 'fence', 0, 18.2, 10, 0.5, { label: false }),
  structure('radio-station', 'station-fence-west', 'Pagar Barat', 'fence', 12.4, 0, 0.5, 5, { label: false }),
  structure('radio-station', 'station-fence-east', 'Pagar Timur', 'fence', -12.4, 0, 0.5, 5, { label: false }),

  // ---------- Abandoned Village (west/north-west) ----------
  structure('village', 'house-riverside', 'Rumah Keluarga Wiryo', 'building', -9, -9, 4.4, 4.2, {
    door: { x: -9, z: -6.9, angle: HALF_PI },
  }),
  structure('village', 'house-lane', 'Rumah di Gang', 'building', -9, 0, 4, 3.8, {
    door: { x: -9, z: 1.9, angle: HALF_PI },
  }),
  structure('village', 'house-north', 'Rumah Ujung Desa', 'building', -8, 10, 4.2, 4, {
    door: { x: -8, z: 8, angle: -HALF_PI },
  }),
  structure('village', 'house-market', 'Rumah Dekat Pasar', 'building', 1, 5, 4, 4, {
    door: { x: 1, z: 3, angle: -HALF_PI },
  }),
  structure('village', 'clinic', 'Klinik Desa', 'building', 7, -11, 5.2, 4.6, {
    door: { x: 7, z: -8.7, angle: HALF_PI },
  }),
  structure('village', 'school', 'Sekolah', 'building', -2, 9.5, 6, 4.8, {
    door: { x: -2, z: 7.1, angle: -HALF_PI },
  }),
  structure('village', 'village-hall', 'Balai Desa', 'building', 10, 10, 5.5, 4.8, {
    door: { x: 10, z: 7.6, angle: -HALF_PI },
  }),
  structure('village', 'shop', 'Warung Tutup', 'building', 2, -8, 4.5, 3.8, {
    door: { x: 2, z: -6.1, angle: HALF_PI },
  }),
  structure('village', 'school-annex', 'Perluasan Sekolah', 'building', 2.6, 8.8, 2.8, 3.2, {
    door: { x: 2.6, z: 7.2, angle: -HALF_PI },
    label: false,
  }),
  structure('village', 'shop-row-1', 'Deret Warung 1', 'building', 7.5, -6, 3.6, 3.4, {
    door: { x: 7.5, z: -4.3, angle: HALF_PI },
    label: false,
  }),
  structure('village', 'shop-row-2', 'Deret Warung 2', 'building', 7.5, -2, 3.6, 3.4, {
    door: { x: 7.5, z: -0.3, angle: HALF_PI },
    label: false,
  }),
  structure('village', 'house-orchard', 'Rumah Kebun', 'building', 9, 2, 4.2, 4, {
    door: { x: 9, z: 0, angle: -HALF_PI },
    label: false,
  }),
  structure('village', 'house-west', 'Rumah Barat', 'building', -11, 6, 3.6, 3.6, {
    door: { x: -11, z: 4.2, angle: -HALF_PI },
    label: false,
  }),
  structure('village', 'house-riverbend', 'Rumah Tikungan', 'building', -10, -4.5, 3.8, 3.6, {
    door: { x: -10, z: -2.7, angle: HALF_PI },
    label: false,
  }),
  structure('village', 'house-gate', 'Rumah Gerbang', 'building', 0, -13, 4, 3.8, {
    door: { x: 0, z: -11.1, angle: HALF_PI },
    label: false,
  }),
  structure('village', 'house-north-east', 'Rumah Timur Laut', 'building', 4, 13, 3.8, 3.6, {
    door: { x: 4, z: 11.2, angle: -HALF_PI },
    label: false,
  }),
  structure('village', 'house-east-lane', 'Rumah Gang Timur', 'building', 12, -5, 3.8, 4, {
    door: { x: 12, z: -3, angle: HALF_PI },
    label: false,
  }),
  structure('village', 'house-south', 'Rumah Selatan', 'building', -5, -13.5, 4, 3.8, {
    door: { x: -5, z: -11.6, angle: HALF_PI },
    label: false,
  }),
  structure('village', 'house-north-ridge', 'Rumah Perbukitan', 'building', -12, 12, 3.6, 3.6, {
    door: { x: -12, z: 10.2, angle: -HALF_PI },
    label: false,
  }),
  structure('village', 'village-well', 'Sumur Desa', 'landmark', 0, -1, 1.4, 1.4),

  // ---------- Forbidden Forest (north/north-west) ----------
  structure('forest', 'research-outpost', 'Pos Riset ECHO', 'building', 10, -7, 4.6, 4, {
    door: { x: 10, z: -5, angle: HALF_PI },
  }),
  structure('forest', 'forest-watchtower-base', 'Menara Pengawas', 'tower', -6, 0, 2.4, 2.4, {
    door: { x: -6, z: 1.2, angle: HALF_PI },
  }),
  structure('forest', 'forest-campsite-tent', 'Tenda Perkemahan', 'tent', 9, -1, 3, 3, {
    door: { x: 9, z: 0.5, angle: HALF_PI },
  }),
  structure('forest', 'forest-clearing-east', 'Tanah Lapang Timur', 'clearing', 1, 5, 7, 6),
  structure('forest', 'forest-clearing-north', 'Tanah Lapang Utara', 'clearing', -8, 9, 5, 5),
  structure('forest', 'forest-trailhead', 'Mulut Jalur Hutan', 'landmark', -7, 11, 1.4, 1.4),
  structure('forest', 'forest-restricted-gate-west', 'Gerbang Terlarang Barat', 'gate', 17, -1, 1.4, 5),
  structure('forest', 'forest-restricted-gate-east', 'Gerbang Terlarang Timur', 'gate', 24, 0, 1.4, 5),

  // ---------- Underground Facility (north-east) ----------
  {
    id: 'underground-facility-footprint',
    area: 'facility',
    title: 'Fasilitas Bawah Tanah ECHO',
    kind: 'building',
    points: mapPolygonFromLocal('facility', [
      { x: -13, z: -16 },
      { x: 13, z: -16 },
      { x: 13, z: 16 },
      { x: -13, z: 16 },
      { x: -13, z: 2 },
      { x: -8, z: 2 },
      { x: -8, z: -2 },
      { x: -13, z: -2 },
    ]),
    container: true,
    label: true,
  },
  structure('facility', 'facility-security-zone', 'Keamanan', 'restricted-room', -6, -7, 6, 8, {
    door: { x: -6, z: -3, angle: HALF_PI },
  }),
  structure('facility', 'facility-laboratory-zone', 'Laboratorium', 'restricted-room', 4, -11, 9, 8, {
    door: { x: 4, z: -7, angle: HALF_PI },
  }),
  structure('facility', 'facility-archive-zone', 'Arsip ECHO', 'room', 4, 1, 10, 10, {
    door: { x: 4, z: -4, angle: -HALF_PI },
  }),
  structure('facility', 'facility-transmission-zone', 'Ruang Transmisi', 'room', 8, 11, 9, 7, {
    door: { x: 8, z: 7.5, angle: -HALF_PI },
  }),
  structure('facility', 'facility-generator-zone', 'Infrastruktur Generator', 'restricted-room', -7, 9, 6, 8, {
    door: { x: -7, z: 5, angle: -HALF_PI },
  }),
  structure('facility', 'facility-yard', 'Halaman Fasilitas', 'gate', -10.5, 0, 5, 6),
  structure('facility', 'facility-corridor-spine', 'Koridor Utama', 'corridor', 0, 0, 22, 1.8, { label: false }),
  structure('facility', 'facility-corridor-security', 'Koridor Keamanan', 'corridor', -6, -1.5, 1.8, 5, { label: false }),
  structure('facility', 'facility-corridor-lab', 'Koridor Laboratorium', 'corridor', 4, -3.5, 1.8, 5, { label: false }),
  structure('facility', 'facility-corridor-archive', 'Koridor Arsip', 'corridor', 4, 3.5, 1.8, 5, { label: false }),
  structure('facility', 'facility-corridor-transmission', 'Koridor Transmisi', 'corridor', 8, 3.5, 1.8, 6, { label: false }),
  structure('facility', 'facility-corridor-generator', 'Koridor Generator', 'corridor', -7, 2.5, 1.8, 6, { label: false }),
];

// -------------------------------------------------------
// MAP_ROADS — curved hierarchical road network
// -------------------------------------------------------
//
// Rules:
//  - Every route has >= 5 points and a length/chord ratio >= 1.05.
//  - No road vertex lies in the interior of an opaque non-container structure
//    of its own area, except a terminal vertex landing on that structure door.
//  - Roads may run inside a container only as `corridor` or as an access
//    route ending at the container entrance.
//  - No road vertex lies inside any MAP_FEATURES water polygon.
//  - Every road endpoint resolves (within 1.0) to another road endpoint, a
//    structure door, or a MAP_JUNCTIONS point.

export type MapRoadKind =
  | 'access' | 'road' | 'lane' | 'alley' | 'trail'
  | 'footpath' | 'restricted' | 'service' | 'corridor';

export type MapRoad = {
  readonly id: string;
  readonly kind: MapRoadKind;
  readonly width: number;
  readonly points: readonly WorldPoint[];
  readonly from: GameArea;
  readonly to: GameArea;
};

function localPath(
  area: GameArea,
  coords: readonly (readonly [number, number])[],
): readonly WorldPoint[] {
  return coords.map(([x, z]) => worldFromLocal(area, x, z));
}

function road(
  id: string,
  kind: MapRoadKind,
  width: number,
  from: GameArea,
  to: GameArea,
  points: readonly WorldPoint[],
): MapRoad {
  return { id, kind, width, points, from, to };
}

const VILLAGE_EAST_GATE = worldFromLocal('village', 13.2, -12);
const VILLAGE_WEST_GATE = worldFromLocal('village', -13.5, -8);

export const MAP_ROADS: readonly MapRoad[] = [
  // ----- Radio Station -----
  road('station-south-access', 'access', 3.2, 'radio-station', 'radio-station', [
    { x: 12, z: 19 }, { x: 10, z: 17.8 }, { x: 5, z: 17.2 }, { x: 0, z: 17.4 },
    { x: -6, z: 16.6 }, { x: -10.6, z: 15.8 }, { x: -13.6, z: 12.5 },
    { x: -14.5, z: 8.5 }, { x: -14.8, z: 4 }, { x: -14, z: -2 },
  ]),
  road('station-main-approach', 'access', 2.6, 'radio-station', 'radio-station', [
    { x: -14, z: -2 }, { x: -13.2, z: -0.9 }, { x: -12.1, z: 0.1 },
    { x: -11.1, z: 0.25 }, { x: -10, z: 0 },
  ]),
  road('station-generator-branch', 'service', 1.8, 'radio-station', 'radio-station', [
    { x: -14, z: -2 }, { x: -15.4, z: 0.8 }, { x: -15.6, z: 4.2 },
    { x: -14.6, z: 6.9 }, { x: -13.3, z: 8.2 }, { x: -12.65, z: 8 },
  ]),
  road('station-storage-branch', 'service', 1.6, 'radio-station', 'radio-station', [
    { x: -14, z: -2 }, { x: -15.0, z: -3.2 }, { x: -15.1, z: -5.2 },
    { x: -14.0, z: -6.6 }, { x: -13.2, z: -6.3 }, { x: -12.7, z: -6 },
  ]),
  road('station-tower-path', 'footpath', 1.0, 'radio-station', 'radio-station', [
    { x: -12.65, z: 8 }, { x: -13.2, z: 8.8 }, { x: -13.4, z: 10.2 },
    { x: -12.9, z: 11.6 }, { x: -12.25, z: 11.8 },
  ]),

  // ----- Station -> Village -----
  road('station-village-road', 'road', 3.0, 'radio-station', 'village', [
    { x: -14, z: -2 }, { x: -15.5, z: -4.2 }, { x: -17.2, z: -6.0 },
    { x: -19.2, z: -5.5 }, { x: -20.6, z: -3.8 }, { x: -20, z: -2 },
  ]),
  road('village-east-approach', 'lane', 2.2, 'village', 'village', [
    { x: -20, z: -2 }, { x: -22.0, z: -5.5 }, { x: -23.8, z: -9.2 },
    { x: -24.4, z: -12.8 }, { x: -24.2, z: -16.0 }, { x: -23.2, z: -18.2 },
    VILLAGE_EAST_GATE,
  ]),

  // ----- Village streets -----
  road('village-main-street-east', 'road', 2.6, 'village', 'village', localPath('village', [
    [13.2, -12], [11.2, -10.6], [10.4, -8.6], [8.8, -8.1], [6.6, -8.1],
    [5.0, -8.1], [4.6, -5.8], [4.7, -3.6], [4.6, -1.2],
  ])),
  road('village-main-street-market', 'road', 2.6, 'village', 'village', localPath('village', [
    [4.6, -1.2], [4.4, 0.8], [4.1, 1.9], [3.5, 2.6], [2.0, 2.4],
  ])),
  road('village-main-street-school', 'road', 2.6, 'village', 'village', localPath('village', [
    [2.0, 2.4], [0.6, 2.9], [-1.2, 2.2], [-2.6, 2.9], [-4.0, 2.5],
  ])),
  road('village-main-street-west', 'road', 2.6, 'village', 'village', localPath('village', [
    [-4.0, 2.5], [-5.2, 1.0], [-5.6, -1.2], [-5.2, -3.4], [-4.8, -5.6],
    [-4.6, -8.0], [-5.0, -10.2], [-6.8, -11.2], [-8.4, -12.1], [-10.6, -12.3],
    [-12.6, -11.6], [-13.7, -9.8], [-13.5, -8],
  ])),
  road('village-cross-street', 'lane', 1.8, 'village', 'village', localPath('village', [
    [4.6, -1.2], [5.4, -0.5], [5.5, 1.2], [4.8, 2.6], [4.2, 4.0],
    [5.3, 5.0], [4.4, 6.0], [4.8, 6.2],
  ])),
  road('village-clinic-alley', 'alley', 1.1, 'village', 'village', localPath('village', [
    [4.6, -1.2], [5.4, -0.2], [5.3, -2.0], [4.9, -4.4], [5.2, -6.4],
    [5.5, -7.6], [6.4, -8.2], [7, -8.7],
  ])),
  road('village-school-alley', 'alley', 1.0, 'village', 'village', localPath('village', [
    [-4.0, 2.5], [-4.8, 3.6], [-5.4, 4.8], [-4.2, 5.6], [-3.0, 6.4], [-2, 7.1],
  ])),
  road('village-hall-alley', 'alley', 1.0, 'village', 'village', localPath('village', [
    [4.8, 6.2], [5.8, 7.4], [7.2, 6.2], [8.6, 6.6], [9.6, 7.0], [10, 7.6],
  ])),
  road('village-shop-alley', 'alley', 1.0, 'village', 'village', localPath('village', [
    [2.0, 2.4], [3.2, 1.4], [4.0, 0.2], [3.6, -1.6], [2.6, -3.4],
    [2.9, -5.0], [2.0, -6.1],
  ])),
  road('village-riverside-alley', 'alley', 1.0, 'village', 'village', localPath('village', [
    [-13.5, -8], [-14.0, -6.6], [-13.6, -5.0], [-12.8, -5.8], [-11.8, -6.4],
    [-10.8, -6.5], [-9, -6.9],
  ])),
  road('village-north-road', 'lane', 2.0, 'village', 'village', [
    VILLAGE_WEST_GATE, { x: -48.5, z: -36.5 }, { x: -53.0, z: -34.5 },
    { x: -57.0, z: -30.0 }, { x: -59.5, z: -24.0 }, { x: -60.0, z: -17.0 },
    { x: -61.5, z: -10.0 }, { x: -60.0, z: -3.0 }, { x: -55.5, z: 2.0 },
    { x: -49.0, z: 4.5 }, { x: -43.0, z: 5.0 }, { x: -38.0, z: 5.2 },
    { x: -35, z: 5 },
  ]),

  // ----- Village -> Forest -----
  road('village-to-forest-trail', 'trail', 2.2, 'village', 'forest', [
    { x: -35, z: 5 }, { x: -39.5, z: 7 }, { x: -45.0, z: 7.5 },
    { x: -50.5, z: 6 }, { x: -55.5, z: 3 }, { x: -59.5, z: -1.5 },
    { x: -61.5, z: -7 }, { x: -62.0, z: -14 }, { x: -61.5, z: -21 },
    { x: -61.0, z: -28 }, { x: -62.0, z: -35 }, { x: -61, z: -44 },
  ]),

  // ----- Forest -----
  road('forest-main-trail', 'trail', 1.9, 'forest', 'forest', [
    { x: -61, z: -44 }, { x: -62.2, z: -47.2 }, { x: -62.0, z: -50.8 },
    { x: -59.6, z: -52.0 }, { x: -57.8, z: -54.6 }, { x: -55.5, z: -57.5 },
    { x: -52.5, z: -59.5 }, { x: -49.5, z: -60.5 }, { x: -47.0, z: -61.5 },
    { x: -44, z: -60 },
  ]),
  road('forest-watchtower-trail', 'footpath', 0.9, 'forest', 'forest', [
    { x: -61, z: -44 }, { x: -63.0, z: -46.5 }, { x: -64.5, z: -49.5 },
    { x: -64.3, z: -52.0 }, { x: -62.8, z: -53.0 }, { x: -61.4, z: -53.6 },
    { x: -60, z: -53.8 },
  ]),
  road('forest-campsite-trail', 'footpath', 1.0, 'forest', 'forest', [
    { x: -61, z: -44 }, { x: -57.5, z: -44.5 }, { x: -54.0, z: -46.5 },
    { x: -52.0, z: -49.5 }, { x: -51.0, z: -52.5 }, { x: -48.5, z: -54.0 },
    { x: -46.5, z: -54.4 }, { x: -45, z: -54.5 },
  ]),
  road('forest-clearing-east-trail', 'footpath', 0.8, 'forest', 'forest', [
    { x: -61, z: -44 }, { x: -60.2, z: -46.8 }, { x: -58.0, z: -48.2 },
    { x: -56.2, z: -49.8 }, { x: -54.6, z: -49.2 }, { x: -53, z: -50 },
  ]),
  road('forest-clearing-north-trail', 'footpath', 0.8, 'forest', 'forest', [
    { x: -61, z: -44 }, { x: -63.5, z: -44.5 }, { x: -65.0, z: -45.8 },
    { x: -64.5, z: -47.2 }, { x: -62.8, z: -47.0 }, { x: -62, z: -46 },
  ]),

  // ----- Forest -> Facility restricted approach -----
  road('forest-restricted-path', 'restricted', 2.0, 'forest', 'facility', [
    { x: -44, z: -60 }, { x: -41.5, z: -62.2 }, { x: -38.2, z: -61.2 },
    { x: -36.5, z: -58.2 }, { x: -37, z: -56 }, { x: -33.5, z: -55.2 },
    { x: -30, z: -55 }, { x: -25.5, z: -56.6 }, { x: -20, z: -57.2 },
    { x: -14.5, z: -55.4 }, { x: -9, z: -54.2 }, { x: -4, z: -55.6 },
    { x: 0, z: -56.4 }, { x: 3, z: -55 },
  ]),
  road('facility-access-road', 'access', 3.0, 'forest', 'facility', [
    { x: 3, z: -55 }, { x: 6.0, z: -52.8 }, { x: 10.5, z: -51.2 },
    { x: 14.5, z: -51.8 }, { x: 17.4, z: -53.6 }, { x: 19.0, z: -55.4 },
    { x: 20, z: -55 },
  ]),
  road('facility-service-road', 'service', 2.0, 'facility', 'facility', [
    { x: 3, z: -55 }, { x: 2.0, z: -59.0 }, { x: 4.5, z: -64.5 },
    { x: 9.5, z: -69.5 }, { x: 15.5, z: -73.0 }, { x: 22.0, z: -75.5 },
    { x: 28.5, z: -76.5 }, { x: 33, z: -76 },
  ]),

  // ----- Facility internal corridors -----
  road('facility-tunnel-spine-1', 'corridor', 1.4, 'facility', 'facility', localPath('facility', [
    [-13, 0], [-12.2, 1.2], [-11.0, -0.6], [-10.4, 1.4], [-9.5, 1.8],
  ])),
  road('facility-tunnel-spine-2', 'corridor', 1.4, 'facility', 'facility', localPath('facility', [
    [-9.5, 1.8], [-8.6, 0.4], [-7.5, 1.4], [-6.6, 0.0], [-6, 0.4],
  ])),
  road('facility-tunnel-spine-3', 'corridor', 1.4, 'facility', 'facility', localPath('facility', [
    [-6, 0.4], [-4.2, -1.2], [-2.2, 0.0], [-0.2, -1.8], [1.5, -0.8],
  ])),
  road('facility-tunnel-spine-4', 'corridor', 1.4, 'facility', 'facility', localPath('facility', [
    [1.5, -0.8], [2.6, 0.6], [3.8, -0.2], [4.6, 0.8], [5, 2.0],
  ])),
  road('facility-tunnel-spine-5', 'corridor', 1.4, 'facility', 'facility', localPath('facility', [
    [5, 2.0], [6.4, 1.2], [7.2, 2.8], [8.2, 1.6], [8.5, 0],
  ])),
  road('facility-corridor-security', 'corridor', 1.2, 'facility', 'facility', localPath('facility', [
    [-6, 0.4], [-5.1, -1.0], [-6.6, -2.0], [-5.4, -3.0], [-6, -3],
  ])),
  road('facility-corridor-lab', 'corridor', 1.2, 'facility', 'facility', localPath('facility', [
    [1.5, -0.8], [2.4, -2.4], [1.8, -4.2], [3.2, -5.6], [4, -7],
  ])),
  road('facility-corridor-archive', 'corridor', 1.2, 'facility', 'facility', localPath('facility', [
    [5, 2.0], [5.8, 0.5], [4.4, -1.0], [5.2, -2.6], [4, -4],
  ])),
  road('facility-corridor-transmission', 'corridor', 1.2, 'facility', 'facility', localPath('facility', [
    [8.5, 0], [10.2, 1.4], [9.4, 3.2], [7.4, 4.6], [8.0, 6.2], [8, 7.5],
  ])),
  road('facility-corridor-generator', 'corridor', 1.2, 'facility', 'facility', localPath('facility', [
    [-9.5, 1.8], [-10.3, 3.0], [-8.8, 4.2], [-9.6, 5.2], [-8.2, 5.8], [-7, 5],
  ])),
];

function roadEndpoints(entry: MapRoad): readonly WorldPoint[] {
  return [entry.points[0], entry.points[entry.points.length - 1]];
}

function endpointsNear(a: MapRoad, b: MapRoad, maxDistance: number): boolean {
  for (const pa of roadEndpoints(a)) {
    for (const pb of roadEndpoints(b)) {
      if (Math.hypot(pa.x - pb.x, pa.z - pb.z) <= maxDistance) return true;
    }
  }
  return false;
}

/** Road-endpoint adjacency graph: road id -> adjacent road ids (endpoints within 1.0 world unit). */
export function mapRoadGraph(): Record<string, string[]> {
  const graph: Record<string, string[]> = {};
  for (const entry of MAP_ROADS) graph[entry.id] = [];
  for (let i = 0; i < MAP_ROADS.length; i += 1) {
    for (let j = i + 1; j < MAP_ROADS.length; j += 1) {
      const a = MAP_ROADS[i];
      const b = MAP_ROADS[j];
      if (!a || !b) continue;
      if (endpointsNear(a, b, 1.0)) {
        graph[a.id]?.push(b.id);
        graph[b.id]?.push(a.id);
      }
    }
  }
  return graph;
}

/** True when the four regions are all reachable through the road endpoint graph. */
export function mapNetworkConnected(): boolean {
  const graph = mapRoadGraph();
  const byId = new Map(MAP_ROADS.map((entry) => [entry.id, entry]));
  const queue = MAP_ROADS
    .filter((entry) => entry.from === 'radio-station' || entry.to === 'radio-station')
    .map((entry) => entry.id);
  const visited = new Set<string>(queue);
  const areas = new Set<GameArea>();
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) continue;
    const entry = byId.get(id);
    if (entry) {
      areas.add(entry.from);
      areas.add(entry.to);
    }
    for (const next of graph[id] ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return (['radio-station', 'village', 'forest', 'facility'] as const).every((area) => areas.has(area));
}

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