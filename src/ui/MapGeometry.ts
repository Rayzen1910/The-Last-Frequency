import {
  AREA_LAYOUTS,
  WORLD_FOOTPRINTS,
  WORLD_LANDMARKS,
  WORLD_BOUNDS,
  areaAt,
  areaPolygon,
  type WorldPoint,
} from '../world/AreaLayout';
import {
  MAP_FEATURES,
  MAP_JUNCTIONS,
  MAP_ROADS,
  MAP_STRUCTURES,
  MAP_TERRAIN,
  OPAQUE_STRUCTURE_KINDS,
  type MapRoadKind,
  type MapStructure,
  type MapStructureKind,
} from '../world/MapDetail';
import type { GameArea } from '../gameplay/SaveGame';

export const MAP_SIZE = { width: 720, height: 480 } as const;
export const MAP_ASPECT = MAP_SIZE.width / MAP_SIZE.height;
export const MIN_VIEW_WIDTH = 150;

/** Minimum label box padding, in map units, used when rejecting overlaps. */
export const LABEL_PADDING = 2;

export interface MapViewBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface WorldMapState {
  readonly player: WorldPoint;
  readonly objective: WorldPoint | null;
  readonly discoveredAreas: ReadonlySet<GameArea>;
  readonly discoveredLandmarks: ReadonlySet<string>;
  /** Optional camera/view yaw in radians; used by the renderer to rotate the player arrow. */
  readonly playerYaw?: number;
}

export interface ProjectedRegion {
  readonly id: GameArea;
  readonly title: string;
  /** Projected gameplay rectangle (4 points). */
  readonly points: readonly WorldPoint[];
  /** Projected organic terrain silhouette (MAP_TERRAIN). */
  readonly terrain: readonly WorldPoint[];
  /** Projected anchor used for the region label. */
  readonly labelAnchor: WorldPoint;
  readonly discovered: boolean;
}

export interface ProjectedRoad {
  readonly id: string;
  readonly kind: MapRoadKind;
  readonly width: number;
  readonly points: readonly WorldPoint[];
  readonly discovered: boolean;
}

export interface ProjectedFootprint {
  readonly id: string;
  readonly area: GameArea;
  readonly title: string;
  readonly kind: MapStructureKind;
  readonly points: readonly WorldPoint[];
  readonly door?: { readonly x: number; readonly z: number; readonly angle?: number };
  readonly container: boolean;
  readonly label: boolean;
  readonly discovered: boolean;
}

export interface ProjectedBuilding {
  readonly id: string;
  readonly area: GameArea;
  readonly title: string;
  readonly kind: MapStructureKind;
  readonly points: readonly WorldPoint[];
  readonly door?: { readonly x: number; readonly z: number; readonly angle?: number };
  readonly container: boolean;
  readonly label: boolean;
  readonly discovered: boolean;
}

export interface ProjectedLandmark {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly kind: string;
  readonly area: GameArea;
  readonly point: WorldPoint;
  readonly discovered: boolean;
}

export interface ProjectedFeature {
  readonly id: string;
  readonly area: GameArea;
  readonly kind: 'water' | 'field' | 'ridge' | 'canopy';
  readonly points: readonly WorldPoint[];
  readonly discovered: boolean;
}

export interface ProjectedJunction {
  readonly id: string;
  readonly kind: 'fork' | 'cross' | 'gate';
  readonly point: WorldPoint;
  readonly discovered: boolean;
}

export interface LabelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type LabelPriority = 'region' | 'landmark' | 'building';

export interface MapLabelCandidate {
  readonly id: string;
  readonly text: string;
  readonly anchor: { readonly x: number; readonly z: number };
  readonly priority: LabelPriority;
  readonly fontSize: number;
}

export interface PlacedLabel {
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly width: number;
  readonly height: number;
  readonly priority: LabelPriority;
  readonly fontSize: number;
}

export interface PlaceMapLabelsOptions {
  /** Extra padding (map units) applied to every rect during overlap tests. */
  readonly padding?: number;
}

export interface WorldMapModel {
  readonly regions: readonly ProjectedRegion[];
  readonly roads: readonly ProjectedRoad[];
  readonly footprints: readonly ProjectedFootprint[];
  readonly buildings: readonly ProjectedBuilding[];
  readonly landmarks: readonly ProjectedLandmark[];
  readonly features: readonly ProjectedFeature[];
  readonly junctions: readonly ProjectedJunction[];
  readonly labels: readonly PlacedLabel[];
  readonly player: WorldPoint;
  readonly objective: WorldPoint | null;
}

export function projectWorldPoint(point: WorldPoint): WorldPoint {
  return {
    x: (point.x - WORLD_BOUNDS.minX) / (WORLD_BOUNDS.maxX - WORLD_BOUNDS.minX) * MAP_SIZE.width,
    z: (point.z - WORLD_BOUNDS.minZ) / (WORLD_BOUNDS.maxZ - WORLD_BOUNDS.minZ) * MAP_SIZE.height,
  };
}

/**
 * Estimates a label box width without touching the DOM.
 * Roughly 0.58em per character, floored at 1em so short labels stay legible.
 */
export function estimateLabelWidth(text: string, fontSize: number): number {
  const em = Math.max(0, fontSize);
  return Math.max(em, text.length * 0.58 * em);
}

function rectOverlapArea(a: LabelRect, b: LabelRect, padding: number): number {
  const ax1 = a.x - padding;
  const ay1 = a.y - padding;
  const ax2 = a.x + a.width + padding;
  const ay2 = a.y + a.height + padding;
  const bx1 = b.x - padding;
  const by1 = b.y - padding;
  const bx2 = b.x + b.width + padding;
  const by2 = b.y + b.height + padding;
  const overlapX = Math.min(ax2, bx2) - Math.max(ax1, bx1);
  const overlapY = Math.min(ay2, by2) - Math.max(ay1, by1);
  if (overlapX <= 0 || overlapY <= 0) return 0;
  return overlapX * overlapY;
}

function totalOverlap(candidate: LabelRect, blockers: readonly LabelRect[], padding: number): number {
  let area = 0;
  for (const blocker of blockers) area += rectOverlapArea(candidate, blocker, padding);
  return area;
}

/**
 * Deterministically places map labels without collisions.
 *
 * `occupied` is provided by the caller and should be built from the projected
 * bounding boxes of opaque structures (expanded by a small padding) plus the
 * projected map border inset (thin strips along each canvas edge). The function
 * then tries up to 10 fixed offsets around each anchor and rejects any box that
 * overlaps `occupied` or an already-placed label. If every offset collides, the
 * one with the smallest overlap area wins.
 *
 * Ordering is deterministic: region labels first, then landmarks, then
 * buildings, and finally by id (lexicographic).
 */
export function placeMapLabels(
  candidates: readonly MapLabelCandidate[],
  occupied: readonly LabelRect[],
  options: PlaceMapLabelsOptions = {},
): PlacedLabel[] {
  const padding = options.padding ?? LABEL_PADDING;
  const priorityRank: Record<LabelPriority, number> = { region: 0, landmark: 1, building: 2 };
  const ordered = [...candidates].sort((a, b) => {
    const rank = priorityRank[a.priority] - priorityRank[b.priority];
    if (rank !== 0) return rank;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const placed: PlacedLabel[] = [];
  const blockers: LabelRect[] = [...occupied];

  for (const candidate of ordered) {
    const fontSize = candidate.fontSize;
    const width = estimateLabelWidth(candidate.text, fontSize);
    const height = fontSize * 1.2;
    const anchorX = candidate.anchor.x;
    const anchorY = candidate.anchor.z;
    const offsets: readonly (readonly [number, number])[] = [
      [0, 0],
      [0, -1.2 * height],
      [0, 1.2 * height],
      [0.6 * width, 0],
      [-0.6 * width, 0],
      [0.9 * width, 1.4 * height],
      [-0.9 * width, 1.4 * height],
      [0.9 * width, -1.4 * height],
      [-0.9 * width, -1.4 * height],
      [0, -2.4 * height],
    ];

    let best: LabelRect | null = null;
    let bestOverlap = Number.POSITIVE_INFINITY;
    for (const [dx, dy] of offsets) {
      const rect: LabelRect = {
        x: anchorX + dx - width / 2,
        y: anchorY + dy - height / 2,
        width,
        height,
      };
      const overlap = totalOverlap(rect, blockers, padding);
      if (overlap === 0) {
        best = rect;
        bestOverlap = 0;
        break;
      }
      if (overlap < bestOverlap) {
        best = rect;
        bestOverlap = overlap;
      }
    }
    if (!best) continue;
    blockers.push(best);
    placed.push({
      id: candidate.id,
      text: candidate.text,
      x: best.x,
      y: best.y,
      anchorX,
      anchorY,
      width,
      height,
      priority: candidate.priority,
      fontSize,
    });
  }
  return placed;
}

const LEGACY_FOOTPRINT_IDS = new Set(WORLD_FOOTPRINTS.map((footprint) => footprint.id));
const FOOTPRINT_KINDS: ReadonlySet<MapStructureKind> = new Set([
  'room',
  'restricted-room',
  'corridor',
  'fence',
  'gate',
]);
const OPAQUE_KINDS: ReadonlySet<MapStructureKind> = new Set(OPAQUE_STRUCTURE_KINDS);

function isFootprintStructure(structure: MapStructure): boolean {
  return LEGACY_FOOTPRINT_IDS.has(structure.id) || FOOTPRINT_KINDS.has(structure.kind);
}

function projectStructure(
  structure: MapStructure,
  discovered: boolean,
): ProjectedFootprint & ProjectedBuilding {
  return {
    id: structure.id,
    area: structure.area,
    title: structure.title,
    kind: structure.kind,
    points: structure.points.map(projectWorldPoint),
    ...(structure.door
      ? {
          door: {
            x: projectWorldPoint(structure.door).x,
            z: projectWorldPoint(structure.door).z,
            ...(structure.door.angle === undefined ? {} : { angle: structure.door.angle }),
          },
        }
      : {}),
    container: structure.container,
    label: structure.label,
    discovered,
  };
}

function boundingRect(points: readonly WorldPoint[], pad: number): LabelRect {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minY) minY = p.z;
    if (p.z > maxY) maxY = p.z;
  }
  return {
    x: minX - pad,
    y: minY - pad,
    width: maxX - minX + pad * 2,
    height: maxY - minY + pad * 2,
  };
}

function centroid(points: readonly WorldPoint[]): WorldPoint {
  let x = 0;
  let z = 0;
  for (const p of points) {
    x += p.x;
    z += p.z;
  }
  return { x: x / points.length, z: z / points.length };
}

export function createWorldMapModel(state: WorldMapState): WorldMapModel {
  const terrainByArea = new Map(MAP_TERRAIN.map((terrain) => [terrain.area, terrain.points]));

  const regions: ProjectedRegion[] = AREA_LAYOUTS.map((area) => {
    const terrainWorld = terrainByArea.get(area.id) ?? areaPolygon(area);
    const terrain = terrainWorld.map(projectWorldPoint);
    return {
      id: area.id,
      title: area.title,
      points: areaPolygon(area).map(projectWorldPoint),
      terrain,
      labelAnchor: centroid(terrain),
      discovered: state.discoveredAreas.has(area.id),
    };
  });

  const roads: ProjectedRoad[] = MAP_ROADS.map((road) => ({
    id: road.id,
    kind: road.kind,
    width: road.width,
    points: road.points.map(projectWorldPoint),
    discovered: state.discoveredAreas.has(road.from) && state.discoveredAreas.has(road.to),
  }));

  const footprints: ProjectedFootprint[] = [];
  const buildings: ProjectedBuilding[] = [];
  for (const structure of MAP_STRUCTURES) {
    const discovered = structure.revealWithArea === false
      ? false
      : state.discoveredAreas.has(structure.area);
    const projected = projectStructure(structure, discovered);
    if (isFootprintStructure(structure)) {
      footprints.push(projected);
    } else {
      buildings.push(projected);
    }
  }

  const landmarks: ProjectedLandmark[] = WORLD_LANDMARKS.map((landmark) => ({
    id: landmark.id,
    title: landmark.title,
    description: landmark.description,
    kind: landmark.kind,
    area: landmark.area,
    point: projectWorldPoint(landmark.position),
    discovered: state.discoveredLandmarks.has(landmark.id),
  }));

  const features: ProjectedFeature[] = MAP_FEATURES.map((feature) => ({
    id: feature.id,
    area: feature.area,
    kind: feature.kind,
    points: feature.points.map(projectWorldPoint),
    discovered: state.discoveredAreas.has(feature.area),
  }));

  const junctions: ProjectedJunction[] = MAP_JUNCTIONS.map((junction) => ({
    id: junction.id,
    kind: junction.kind,
    point: projectWorldPoint(junction.point),
    discovered: state.discoveredAreas.has(areaAt(junction.point.x, junction.point.z)),
  }));

  // --- Label placement -----------------------------------------------------
  const inset = 4;
  const occupied: LabelRect[] = [
    { x: 0, y: 0, width: MAP_SIZE.width, height: inset },
    { x: 0, y: MAP_SIZE.height - inset, width: MAP_SIZE.width, height: inset },
    { x: 0, y: 0, width: inset, height: MAP_SIZE.height },
    { x: MAP_SIZE.width - inset, y: 0, width: inset, height: MAP_SIZE.height },
  ];
  for (const structure of MAP_STRUCTURES) {
    if (!OPAQUE_KINDS.has(structure.kind) || structure.container) continue;
    const projected = structure.points.map(projectWorldPoint);
    occupied.push(boundingRect(projected, LABEL_PADDING));
  }

  const candidates: MapLabelCandidate[] = [];
  for (const region of regions) {
    if (!region.discovered) continue;
    candidates.push({
      id: `region-${region.id}`,
      text: region.title,
      anchor: { x: region.labelAnchor.x, z: region.labelAnchor.z },
      priority: 'region',
      fontSize: 13,
    });
  }
  for (const structure of MAP_STRUCTURES) {
    if (!structure.label || !state.discoveredAreas.has(structure.area)) continue;
    const anchor = centroid(structure.points.map(projectWorldPoint));
    candidates.push({
      id: `structure-${structure.id}`,
      text: structure.title,
      anchor: { x: anchor.x, z: anchor.z },
      priority: 'building',
      fontSize: 8.5,
    });
  }
  for (const landmark of landmarks) {
    if (!landmark.discovered) continue;
    candidates.push({
      id: `landmark-${landmark.id}`,
      text: landmark.title,
      anchor: { x: landmark.point.x, z: landmark.point.z },
      priority: 'landmark',
      fontSize: 9.5,
    });
  }

  const labels = placeMapLabels(candidates, occupied);

  return {
    regions,
    roads,
    footprints,
    buildings,
    landmarks,
    features,
    junctions,
    labels,
    player: projectWorldPoint(state.player),
    objective: state.objective ? projectWorldPoint(state.objective) : null,
  };
}

export function clampMapViewBox(viewBox: MapViewBox): MapViewBox {
  const width = Math.max(MIN_VIEW_WIDTH, Math.min(MAP_SIZE.width, viewBox.width));
  const height = width / MAP_ASPECT;
  return {
    x: Math.max(0, Math.min(MAP_SIZE.width - width, viewBox.x)),
    y: Math.max(0, Math.min(MAP_SIZE.height - height, viewBox.y)),
    width,
    height,
  };
}

export function panMapViewBox(
  viewBox: MapViewBox,
  deltaPixelsX: number,
  deltaPixelsY: number,
  canvasWidth: number,
  canvasHeight: number,
): MapViewBox {
  if (canvasWidth <= 0 || canvasHeight <= 0) return viewBox;
  return clampMapViewBox({
    ...viewBox,
    x: viewBox.x - deltaPixelsX / canvasWidth * viewBox.width,
    y: viewBox.y - deltaPixelsY / canvasHeight * viewBox.height,
  });
}

export function zoomMapViewBox(
  viewBox: MapViewBox,
  factor: number,
  anchorX: number,
  anchorY: number,
): MapViewBox {
  if (!Number.isFinite(factor) || factor <= 0) return viewBox;
  const width = Math.max(MIN_VIEW_WIDTH, Math.min(MAP_SIZE.width, viewBox.width * factor));
  const scale = width / viewBox.width;
  return clampMapViewBox({
    x: anchorX - (anchorX - viewBox.x) * scale,
    y: anchorY - (anchorY - viewBox.y) * scale,
    width,
    height: width / MAP_ASPECT,
  });
}
