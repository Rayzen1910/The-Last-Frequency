import {
  AREA_LAYOUTS,
  WORLD_BUILDINGS,
  WORLD_FOOTPRINTS,
  WORLD_LANDMARKS,
  WORLD_ROADS,
  WORLD_BOUNDS,
  areaPolygon,
  worldFromLocal,
  type WorldPoint,
} from '../world/AreaLayout';
import type { GameArea } from '../gameplay/SaveGame';

export const MAP_SIZE = { width: 720, height: 480 } as const;
export const MAP_ASPECT = MAP_SIZE.width / MAP_SIZE.height;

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
}

export interface ProjectedRegion {
  readonly id: GameArea;
  readonly title: string;
  readonly points: readonly WorldPoint[];
  readonly discovered: boolean;
}

export interface ProjectedRoad {
  readonly id: string;
  readonly kind: 'road' | 'trail' | 'alley' | 'corridor';
  readonly width: number;
  readonly points: readonly WorldPoint[];
  readonly discovered: boolean;
}

export interface ProjectedFootprint {
  readonly id: string;
  readonly area: GameArea;
  readonly title: string;
  readonly kind: string;
  readonly points: readonly WorldPoint[];
  readonly discovered: boolean;
}

export interface ProjectedBuilding {
  readonly id: string;
  readonly area: GameArea;
  readonly title: string;
  readonly points: readonly WorldPoint[];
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

export interface WorldMapModel {
  readonly regions: readonly ProjectedRegion[];
  readonly roads: readonly ProjectedRoad[];
  readonly footprints: readonly ProjectedFootprint[];
  readonly buildings: readonly ProjectedBuilding[];
  readonly landmarks: readonly ProjectedLandmark[];
  readonly player: WorldPoint;
  readonly objective: WorldPoint | null;
}

export function projectWorldPoint(point: WorldPoint): WorldPoint {
  return {
    x: (point.x - WORLD_BOUNDS.minX) / (WORLD_BOUNDS.maxX - WORLD_BOUNDS.minX) * MAP_SIZE.width,
    z: (point.z - WORLD_BOUNDS.minZ) / (WORLD_BOUNDS.maxZ - WORLD_BOUNDS.minZ) * MAP_SIZE.height,
  };
}

function footprintPoints(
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

export function createWorldMapModel(state: WorldMapState): WorldMapModel {
  return {
    regions: AREA_LAYOUTS.map((area) => ({
      id: area.id,
      title: area.title,
      points: areaPolygon(area).map(projectWorldPoint),
      discovered: state.discoveredAreas.has(area.id),
    })),
    roads: WORLD_ROADS.map((road) => ({
      id: road.id,
      kind: road.kind,
      width: road.width,
      points: road.points.map(projectWorldPoint),
      discovered: state.discoveredAreas.has(road.from) && state.discoveredAreas.has(road.to),
    })),
    footprints: WORLD_FOOTPRINTS.map((footprint) => ({
      id: footprint.id,
      area: footprint.area,
      title: footprint.title,
      kind: footprint.kind,
      points: footprintPoints(
        footprint.area,
        footprint.localX,
        footprint.localZ,
        footprint.width,
        footprint.depth,
        footprint.rotationY,
      ).map(projectWorldPoint),
      discovered: footprint.revealWithArea === false
        ? false
        : state.discoveredAreas.has(footprint.area),
    })),
    buildings: WORLD_BUILDINGS.map((building) => ({
      id: building.id,
      area: building.area,
      title: building.title,
      points: footprintPoints(
        building.area,
        building.localX,
        building.localZ,
        building.width,
        building.depth,
      ).map(projectWorldPoint),
      discovered: state.discoveredAreas.has(building.area),
    })),
    landmarks: WORLD_LANDMARKS.map((landmark) => ({
      id: landmark.id,
      title: landmark.title,
      description: landmark.description,
      kind: landmark.kind,
      area: landmark.area,
      point: projectWorldPoint(landmark.position),
      discovered: state.discoveredLandmarks.has(landmark.id),
    })),
    player: projectWorldPoint(state.player),
    objective: state.objective ? projectWorldPoint(state.objective) : null,
  };
}

export function clampMapViewBox(viewBox: MapViewBox): MapViewBox {
  const width = Math.max(240, Math.min(MAP_SIZE.width, viewBox.width));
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
  const width = Math.max(240, Math.min(MAP_SIZE.width, viewBox.width * factor));
  const scale = width / viewBox.width;
  return clampMapViewBox({
    x: anchorX - (anchorX - viewBox.x) * scale,
    y: anchorY - (anchorY - viewBox.y) * scale,
    width,
    height: width / MAP_ASPECT,
  });
}
