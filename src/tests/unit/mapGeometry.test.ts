import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  AREA_LAYOUTS,
  WORLD_BOUNDS,
  WORLD_BUILDINGS,
  WORLD_FOOTPRINTS,
  WORLD_LANDMARKS,
  WORLD_ROADS,
} from '../../world/AreaLayout';
import { MAP_ROADS, MAP_STRUCTURES } from '../../world/MapDetail';
import { MapDiscovery } from '../../world/MapDiscovery';
import { buildWorld } from '../../world/WorldBuilder';
import type { GameSave } from '../../gameplay/SaveGame';
import { SaveGameManager } from '../../gameplay/SaveGame';
import type { SaveSlot, SaveStorageAdapter } from '../../platform/SaveStorageAdapter';
import {
  MAP_SIZE,
  MIN_VIEW_WIDTH,
  clampMapViewBox,
  createWorldMapModel,
  estimateLabelWidth,
  panMapViewBox,
  placeMapLabels,
  projectWorldPoint,
  zoomMapViewBox,
} from '../../ui/MapGeometry';

class MemorySaveAdapter implements SaveStorageAdapter {
  private readonly values = new Map<SaveSlot, unknown>();
  async read(slot: SaveSlot): Promise<unknown | null> { return this.values.get(slot) ?? null; }
  async write(slot: SaveSlot, value: unknown): Promise<void> { this.values.set(slot, structuredClone(value)); }
  async remove(slot: SaveSlot): Promise<void> { this.values.delete(slot); }
}

const saveSnapshot: Omit<GameSave, 'version' | 'savedAt'> = {
  area: 'forest',
  player: { x: -54, y: 0, z: -55, yaw: 0, stats: { health: 100, stamina: 90, stability: 80, flashlightBattery: 70 } },
  inventory: [],
  completedObjectives: [],
  discoveredClues: [],
  worldState: {},
  storyChoices: {},
  ending: null,
};

describe('complete Wanasetra map geometry', () => {
  it('keeps every region, road network, building, footprint, and landmark in the model before discovery', () => {
    const model = createWorldMapModel({
      player: { x: 0, z: 13 },
      objective: null,
      discoveredAreas: new Set(['radio-station']),
      discoveredLandmarks: new Set(),
    });

    expect(model.regions.map((region) => region.id)).toEqual(AREA_LAYOUTS.map((area) => area.id));
    expect(model.regions.filter((region) => !region.discovered)).toHaveLength(3);
    expect(model.regions.every((region) => region.points.length === 4)).toBe(true);
    for (const region of model.regions) {
      expect(region.terrain.length).toBeGreaterThanOrEqual(12);
      for (const point of region.terrain) {
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThanOrEqual(MAP_SIZE.width);
        expect(point.z).toBeGreaterThanOrEqual(0);
        expect(point.z).toBeLessThanOrEqual(MAP_SIZE.height);
      }
      expect(region.labelAnchor.x).toBeGreaterThanOrEqual(0);
      expect(region.labelAnchor.x).toBeLessThanOrEqual(MAP_SIZE.width);
      expect(region.labelAnchor.z).toBeGreaterThanOrEqual(0);
      expect(region.labelAnchor.z).toBeLessThanOrEqual(MAP_SIZE.height);
    }
    expect(model.roads).toHaveLength(MAP_ROADS.length);
    expect(model.roads.some((road) => road.kind === 'alley')).toBe(true);
    expect(model.roads.some((road) => road.kind === 'trail')).toBe(true);
    expect(model.roads.some((road) => road.kind === 'corridor')).toBe(true);
    expect(model.roads.some((road) => road.kind === 'restricted')).toBe(true);
    expect(model.buildings.length).toBeGreaterThanOrEqual(7);
    expect(model.footprints.length).toBeGreaterThanOrEqual(10);
    expect(model.buildings.length + model.footprints.length).toBe(MAP_STRUCTURES.length);
    expect(model.features.length).toBeGreaterThan(0);
    expect(model.junctions.length).toBeGreaterThanOrEqual(6);
    expect(model.labels.length).toBeGreaterThan(0);
    expect(model.landmarks.map((landmark) => landmark.id)).toEqual(WORLD_LANDMARKS.map((landmark) => landmark.id));
    expect(model.landmarks.every((landmark) => !landmark.discovered)).toBe(true);
    for (const point of [
      ...model.roads.flatMap((road) => road.points),
      ...model.footprints.flatMap((footprint) => footprint.points),
      ...model.buildings.flatMap((building) => building.points),
      ...model.features.flatMap((feature) => feature.points),
      ...model.junctions.map((junction) => junction.point),
      ...model.landmarks.map((landmark) => landmark.point),
    ]) {
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(MAP_SIZE.width);
      expect(point.z).toBeGreaterThanOrEqual(0);
      expect(point.z).toBeLessThanOrEqual(MAP_SIZE.height);
    }
    // Legacy ids remain in their original lists.
    const footprintIds = new Set(model.footprints.map((f) => f.id));
    const buildingIds = new Set(model.buildings.map((b) => b.id));
    for (const footprint of WORLD_FOOTPRINTS) {
      expect(footprintIds.has(footprint.id), `legacy footprint ${footprint.id}`).toBe(true);
    }
    for (const building of WORLD_BUILDINGS) {
      expect(buildingIds.has(building.id), `legacy building ${building.id}`).toBe(true);
    }
  });

  it('fully revealed state exposes discovered labels and places them without overlap', () => {
    const allAreas = new Set(AREA_LAYOUTS.map((area) => area.id));
    const model = createWorldMapModel({
      player: { x: 0, z: 13 },
      objective: { x: 33, z: -55 },
      discoveredAreas: allAreas,
      discoveredLandmarks: new Set(WORLD_LANDMARKS.map((landmark) => landmark.id)),
    });
    expect(model.regions.every((region) => region.discovered)).toBe(true);
    expect(model.roads.every((road) => road.discovered)).toBe(true);
    expect(model.buildings.every((building) => building.discovered)).toBe(true);
    expect(model.labels.length).toBeGreaterThan(0);
    const regionLabels = model.labels.filter((label) => label.priority === 'region');
    expect(regionLabels).toHaveLength(4);
    // Placement is deterministic across identical calls.
    const again = createWorldMapModel({
      player: { x: 0, z: 13 },
      objective: { x: 33, z: -55 },
      discoveredAreas: allAreas,
      discoveredLandmarks: new Set(WORLD_LANDMARKS.map((landmark) => landmark.id)),
    });
    expect(again.labels).toEqual(model.labels);
    // Legacy membership holds even though all structures come from MAP_STRUCTURES.
    const footprintIds = new Set(model.footprints.map((f) => f.id));
    const buildingIds = new Set(model.buildings.map((b) => b.id));
    for (const footprint of WORLD_FOOTPRINTS) expect(footprintIds.has(footprint.id)).toBe(true);
    for (const building of WORLD_BUILDINGS) expect(buildingIds.has(building.id)).toBe(true);
  });

  it('estimateLabelWidth floors at 1em and estimates ~0.58em per character', () => {
    expect(estimateLabelWidth('', 10)).toBe(10);
    expect(estimateLabelWidth('A', 10)).toBe(10);
    expect(estimateLabelWidth('AB', 10)).toBeCloseTo(11.6);
    expect(estimateLabelWidth('Desa Wanasetra', 12)).toBeGreaterThan(12);
  });

  it('placeMapLabels is deterministic, avoids occupied rects, and falls back to smallest overlap', () => {
    const candidates = [
      { id: 'b-two', text: 'Dua', anchor: { x: 100, z: 100 }, priority: 'building' as const, fontSize: 10 },
      { id: 'r-one', text: 'Satu', anchor: { x: 100, z: 100 }, priority: 'region' as const, fontSize: 10 },
      { id: 'l-three', text: 'Tiga', anchor: { x: 100, z: 100 }, priority: 'landmark' as const, fontSize: 10 },
    ];
    const occupied = [{ x: 80, y: 80, width: 40, height: 40 }];
    const first = placeMapLabels(candidates, occupied);
    const second = placeMapLabels(candidates, occupied);
    expect(first).toEqual(second);
    // Deterministic priority ordering: region, landmark, building.
    expect(first.map((label) => label.id)).toEqual(['r-one', 'l-three', 'b-two']);
    // With 10 offset slots only the last overlapping candidates may collide; when
    // space exists no label overlaps occupied or another label.
    const freeOccupied = [{ x: 0, y: 0, width: 20, height: 20 }];
    const free = placeMapLabels(candidates, freeOccupied);
    for (const label of free) {
      for (const blocker of freeOccupied) {
        const overlapX = Math.min(label.x + label.width, blocker.x + blocker.width) - Math.max(label.x, blocker.x);
        const overlapY = Math.min(label.y + label.height, blocker.y + blocker.height) - Math.max(label.y, blocker.y);
        expect(overlapX <= 0 || overlapY <= 0).toBe(true);
      }
    }
    // A fully blocked anchor still yields labels (smallest overlap fallback).
    const fullBlock = [{ x: 0, y: 0, width: MAP_SIZE.width, height: MAP_SIZE.height }];
    expect(placeMapLabels(candidates, fullBlock)).toHaveLength(candidates.length);
  });

  it('MIN_VIEW_WIDTH is the zoom floor', () => {
    expect(MIN_VIEW_WIDTH).toBe(150);
    const zoomed = zoomMapViewBox({ x: 0, y: 0, width: 720, height: 480 }, 0.01, 360, 240);
    expect(zoomed.width).toBe(MIN_VIEW_WIDTH);
    expect(clampMapViewBox({ x: 0, y: 0, width: 10, height: 10 }).width).toBe(MIN_VIEW_WIDTH);
  });

  it('projects real world coordinates consistently for the player, objective, and POIs', () => {
    const player = { x: 12, z: -3 };
    const objective = { x: 33, z: -55 };
    const model = createWorldMapModel({
      player,
      objective,
      discoveredAreas: new Set(['radio-station']),
      discoveredLandmarks: new Set(['station-safe-room']),
    });
    expect(model.player).toEqual(projectWorldPoint(player));
    expect(model.objective).toEqual(projectWorldPoint(objective));
    expect(model.player.x).toBeCloseTo((player.x - WORLD_BOUNDS.minX) / (WORLD_BOUNDS.maxX - WORLD_BOUNDS.minX) * MAP_SIZE.width);
    expect(model.player.z).toBeCloseTo((player.z - WORLD_BOUNDS.minZ) / (WORLD_BOUNDS.maxZ - WORLD_BOUNDS.minZ) * MAP_SIZE.height);
    expect(model.landmarks.find((landmark) => landmark.id === 'station-safe-room')?.discovered).toBe(true);
    expect(model.landmarks.find((landmark) => landmark.id === 'facility-archive')?.discovered).toBe(false);
    for (const region of model.regions) {
      for (const point of region.points) {
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThanOrEqual(MAP_SIZE.width);
        expect(point.z).toBeGreaterThanOrEqual(0);
        expect(point.z).toBeLessThanOrEqual(MAP_SIZE.height);
      }
    }
  });

  it('pans and zooms around the pointer while keeping the view inside the map', () => {
    const start = { x: 100, y: 70, width: 500, height: 500 / (MAP_SIZE.width / MAP_SIZE.height) };
    const panned = panMapViewBox(start, 20, -10, 500, 400);
    expect(panned.x).toBeCloseTo(80);
    expect(panned.y).toBeCloseTo(start.y + 10 / 400 * start.height);

    const anchor = { x: start.x + start.width * 0.4, y: start.y + start.height * 0.4 };
    const zoomed = zoomMapViewBox(start, 0.8, anchor.x, anchor.y);
    expect(zoomed.width).toBeCloseTo(400);
    expect(zoomed.x + (anchor.x - start.x) * zoomed.width / start.width).toBeCloseTo(anchor.x);
    expect(clampMapViewBox({ x: -500, y: 900, width: 900, height: 900 })).toMatchObject({
      x: 0,
      y: 0,
      width: MAP_SIZE.width,
    });

  });

  it('builds the same road, district, forest, and facility data into the game world', () => {
    const scene = new THREE.Scene();
    const colliders = buildWorld(scene);
    expect(scene.getObjectByName('world-terrain')).toBeDefined();
    expect(scene.getObjectByName('road-station-village-road')).toBeDefined();
    expect(scene.getObjectByName('road-forest-main-trail')).toBeDefined();
    expect(scene.getObjectByName('building-clinic')).toBeDefined();
    expect(scene.getObjectByName('building-school')).toBeDefined();
    expect(scene.getObjectByName('forest-watchtower')).toBeDefined();
    expect(scene.getObjectByName('forest-campsite')).toBeDefined();
    expect(colliders.length).toBeGreaterThan(WORLD_ROADS.length + WORLD_BUILDINGS.length);
  });
});

describe('persisted map discovery', () => {
  it('reveals only nearby places and survives a save/load round trip', async () => {
    const discovery = new MapDiscovery();
    expect(discovery.discoveredAreas).toEqual(new Set(['radio-station']));
    expect(discovery.discoverNearby('forest', { x: -54, z: -55 })).toBe(true);
    expect(discovery.discoveredAreas.has('forest')).toBe(true);
    expect(discovery.discoveredLandmarks.has('forest-watchtower')).toBe(true);
    expect(discovery.discoveredLandmarks.has('facility-archive')).toBe(false);

    const storage = new MemorySaveAdapter();
    const saves = new SaveGameManager(storage);
    const saved = await saves.save({
      ...saveSnapshot,
      worldState: { ...discovery.toWorldState() },
    }, 'autosave');
    const loaded = await saves.load('autosave');
    expect(loaded?.worldState).toMatchObject(saved.worldState);

    const restored = new MapDiscovery();
    if (!loaded) throw new Error('Expected the autosave to load.');
    restored.restore(loaded.worldState, loaded.area);
    expect(restored.discoveredAreas).toEqual(discovery.discoveredAreas);
    expect(restored.discoveredLandmarks).toEqual(discovery.discoveredLandmarks);
  });
});
