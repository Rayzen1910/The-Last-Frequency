import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { WORLD_BOUNDS } from '../../world/AreaLayout';
import {
  ABANDONED_HOUSE_PLACEMENT,
  EXTERIOR_TREE_PLACEMENTS,
  TERRAIN_BASE_Y,
  extractTreePrototypes,
  isPointClearOfBuildings,
  isPointClearOfRoads,
  loadExternalWorldAssets,
  normalizeObjectToGround,
  wrapNormalizedTreePrototype,
} from '../../render/WorldAssets';

describe('WorldAssets', () => {
  it('normalizes model height and seats its bottom flush on groundY', () => {
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 2));
    mesh.position.y = 5; // offset so min.y = 3 before normalization
    group.add(mesh);

    const result = normalizeObjectToGround(group, {
      targetHeight: 6,
      groundY: TERRAIN_BASE_Y,
    });
    const box = new THREE.Box3().setFromObject(group);
    const size = new THREE.Vector3();
    box.getSize(size);

    expect(result.scale).toBeCloseTo(1.5, 4);
    expect(size.y).toBeCloseTo(6, 4);
    expect(box.min.y).toBeCloseTo(TERRAIN_BASE_Y, 4);
  });

  it('clamps scale when targetMaxSpan is exceeded', () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 2, 4));
    const result = normalizeObjectToGround(mesh, {
      targetHeight: 10,
      targetMaxSpan: 5,
      groundY: 0,
    });

    expect(result.scale).toBeCloseTo(0.5, 4);
    expect(Math.max(result.size.x, result.size.z)).toBeLessThanOrEqual(5.001);
  });

  it('places Rumah 07 landmark inside world bounds and clear of roads and village buildings', () => {
    const { x, z } = ABANDONED_HOUSE_PLACEMENT;
    expect(x).toBeGreaterThan(WORLD_BOUNDS.minX);
    expect(x).toBeLessThan(WORLD_BOUNDS.maxX);
    expect(z).toBeGreaterThan(WORLD_BOUNDS.minZ);
    expect(z).toBeLessThan(WORLD_BOUNDS.maxZ);
    expect(isPointClearOfRoads(x, z, 2.0)).toBe(true);
    expect(isPointClearOfBuildings(x, z, 2.0)).toBe(true);
  });

  it('scatters exterior trees without blocking roads, buildings, or Rumah 07', () => {
    expect(EXTERIOR_TREE_PLACEMENTS.length).toBeGreaterThanOrEqual(12);
    for (const tree of EXTERIOR_TREE_PLACEMENTS) {
      expect(tree.x).toBeGreaterThan(WORLD_BOUNDS.minX);
      expect(tree.x).toBeLessThan(WORLD_BOUNDS.maxX);
      expect(tree.z).toBeGreaterThan(WORLD_BOUNDS.minZ);
      expect(tree.z).toBeLessThan(WORLD_BOUNDS.maxZ);
      expect(isPointClearOfRoads(tree.x, tree.z, 2.0)).toBe(true);
      expect(isPointClearOfBuildings(tree.x, tree.z, 1.8)).toBe(true);
      expect(Math.hypot(tree.x - ABANDONED_HOUSE_PLACEMENT.x, tree.z - ABANDONED_HOUSE_PLACEMENT.z)).toBeGreaterThan(6);
    }
  });

  it('safely skips async loading in headless mode when autoLoad is false', () => {
    const scene = new THREE.Scene();
    expect(() => loadExternalWorldAssets(scene, { autoLoad: false })).not.toThrow();
    expect(scene.children.length).toBe(0);
  });

  it('preserves ColladaLoader Z_UP root rotation so extracted trees stand upright and grounded', () => {
    const daeScene = new THREE.Group();
    daeScene.rotation.set(-Math.PI / 2, 0, 0);

    // Z-up tree geometry: height along Z (8), canopy along X/Y (2)
    const rawTree = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 8));
    rawTree.name = 'Tree_0';
    rawTree.position.set(18.1, 2.4, 4.04); // displaced in source scene
    daeScene.add(rawTree);

    const [proto] = extractTreePrototypes(daeScene);
    expect(proto).toBeDefined();
    proto!.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(proto!);
    const size = new THREE.Vector3();
    box.getSize(size);

    expect(size.y).toBeCloseTo(1, 4);
    expect(size.y).toBeGreaterThan(size.x);
    expect(size.y).toBeGreaterThan(size.z);
    expect(box.min.y).toBeCloseTo(0, 4);
  });

  it('auto-rotates Z-up tree meshes upright even when parent rotation is identity', () => {
    const rawTree = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 6));
    rawTree.name = 'Tree_ZUp';

    const proto = wrapNormalizedTreePrototype(rawTree);
    const box = new THREE.Box3().setFromObject(proto);
    const size = new THREE.Vector3();
    box.getSize(size);

    expect(size.y).toBeCloseTo(1, 4);
    expect(size.y).toBeGreaterThan(size.x);
    expect(size.y).toBeGreaterThan(size.z);
    expect(box.min.y).toBeCloseTo(0, 4);
  });
});
