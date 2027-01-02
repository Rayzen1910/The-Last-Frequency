import * as THREE from 'three';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  WORLD_BOUNDS,
  WORLD_BUILDINGS,
  WORLD_ROADS,
  worldFromLocal,
  type WorldPoint,
} from '../world/AreaLayout';
import { getTerrainHeightAt } from '../world/WorldBuilder';

export const TREES_DAE_URL = '/models/trees/Trees.dae';
export const ABANDONED_HOUSE_URL = '/models/Abandoned_House.glb';
export const TERRAIN_BASE_Y = -0.11;

export interface ExternalPlacement {
  readonly x: number;
  readonly z: number;
  readonly rotationY: number;
  readonly targetHeight: number;
}

export interface TreePlacement extends ExternalPlacement {
  readonly variant: number;
}

export interface NormalizeOptions {
  readonly targetHeight: number;
  readonly targetMaxSpan?: number;
  readonly groundY?: number;
}

export interface WorldAssetLoaderOptions {
  readonly autoLoad?: boolean;
  readonly treesUrl?: string;
  readonly houseUrl?: string;
  readonly onHouseLoaded?: (house: THREE.Object3D) => void;
  readonly onTreesLoaded?: (group: THREE.Group) => void;
}

const houseAnchor = worldFromLocal('village', 2, -23);

/**
 * Exterior landmark placement for Abandoned_House.glb ("Rumah 07")
 * at the northern outskirts of Desa Wanasetra, clear of roads and interiors.
 */
export const ABANDONED_HOUSE_PLACEMENT: ExternalPlacement = {
  x: houseAnchor.x,
  z: houseAnchor.z,
  rotationY: -Math.PI / 4,
  targetHeight: 6.2,
};

/**
 * Computes minimum 2D distance from point (px, pz) to segment (ax, az)-(bx, bz).
 */
export function distanceToSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq <= 1e-8) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  const cx = ax + t * abx;
  const cz = az + t * abz;
  return Math.hypot(px - cx, pz - cz);
}

/**
 * Returns true if (x, z) stays at least `margin` units away from every road centerline + half width.
 */
export function isPointClearOfRoads(x: number, z: number, margin = 1.6): boolean {
  for (const road of WORLD_ROADS) {
    const halfWidth = road.width / 2 + margin;
    for (let i = 0; i < road.points.length - 1; i += 1) {
      const a = road.points[i];
      const b = road.points[i + 1];
      if (!a || !b) continue;
      if (distanceToSegment2D(x, z, a.x, a.z, b.x, b.z) < halfWidth) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Returns true if (x, z) is outside every village/forest building footprint expanded by `margin`.
 */
export function isPointClearOfBuildings(x: number, z: number, margin = 2.0): boolean {
  for (const building of WORLD_BUILDINGS) {
    const center = worldFromLocal(building.area, building.localX, building.localZ);
    const radius = Math.hypot(building.width, building.depth) / 2 + margin;
    if (Math.hypot(x - center.x, z - center.z) < radius) {
      return false;
    }
  }
  return true;
}

function buildExteriorTreePlacements(): readonly TreePlacement[] {
  const candidates: readonly { readonly point: WorldPoint; readonly height: number; readonly variant: number; readonly rot: number }[] = [
    // Outer ring around Desa Wanasetra (local space, well outside 26x32 village footprint)
    { point: worldFromLocal('village', -18, -16), height: 7.4, variant: 0, rot: 0.4 },
    { point: worldFromLocal('village', -18, -8), height: 6.5, variant: 1, rot: 1.8 },
    { point: worldFromLocal('village', -18, 6), height: 7.2, variant: 2, rot: 2.5 },
    { point: worldFromLocal('village', -17, 15), height: 6.8, variant: 3, rot: 0.9 },
    { point: worldFromLocal('village', -9, 20), height: 7.0, variant: 4, rot: 3.1 },
    { point: worldFromLocal('village', 0, 21), height: 7.8, variant: 5, rot: 1.2 },
    { point: worldFromLocal('village', 9, 20), height: 6.4, variant: 6, rot: 2.1 },
    { point: worldFromLocal('village', 18, 16), height: 7.3, variant: 7, rot: 4.0 },
    { point: worldFromLocal('village', 19, 8), height: 6.7, variant: 0, rot: 5.1 },
    { point: worldFromLocal('village', 19, -8), height: 7.1, variant: 2, rot: 0.7 },
    { point: worldFromLocal('village', 18, -17), height: 7.6, variant: 4, rot: 2.8 },
    { point: worldFromLocal('village', -9, -20), height: 6.9, variant: 6, rot: 1.5 },
    { point: worldFromLocal('village', -14, -22), height: 7.5, variant: 1, rot: 3.6 },
    { point: worldFromLocal('village', 11, -22), height: 6.6, variant: 3, rot: 4.7 },
    // Flanking Rumah 07 landmark so it reads clearly against a dark tree backdrop
    { point: { x: ABANDONED_HOUSE_PLACEMENT.x - 8.5, z: ABANDONED_HOUSE_PLACEMENT.z - 5.5 }, height: 8.2, variant: 5, rot: 1.1 },
    { point: { x: ABANDONED_HOUSE_PLACEMENT.x + 8.5, z: ABANDONED_HOUSE_PLACEMENT.z - 4.5 }, height: 7.9, variant: 7, rot: 2.4 },
    { point: { x: ABANDONED_HOUSE_PLACEMENT.x + 2.0, z: ABANDONED_HOUSE_PLACEMENT.z - 9.5 }, height: 8.5, variant: 2, rot: 0.2 },
    // Framing the road between Stasiun Radio and Desa Wanasetra
    { point: { x: -18, z: 5 }, height: 6.8, variant: 0, rot: 1.9 },
    { point: { x: -25, z: 2 }, height: 7.4, variant: 3, rot: 3.3 },
    { point: { x: -17, z: -13 }, height: 7.1, variant: 5, rot: 4.4 },
    // Sparse forest perimeter trees for silhouette depth
    { point: worldFromLocal('forest', -18, -14), height: 8.0, variant: 1, rot: 0.6 },
    { point: worldFromLocal('forest', -18, 6), height: 7.7, variant: 4, rot: 2.2 },
    { point: worldFromLocal('forest', 17, -14), height: 7.3, variant: 6, rot: 3.8 },
    { point: worldFromLocal('forest', 17, 12), height: 8.1, variant: 7, rot: 5.0 },
    // Denser Forbidden Forest perimeter clusters framing trails & outer horizon
    { point: worldFromLocal('forest', -20, -22), height: 8.6, variant: 0, rot: 1.4 },
    { point: worldFromLocal('forest', -12, -23), height: 7.9, variant: 2, rot: 2.9 },
    { point: worldFromLocal('forest', -3, -24), height: 8.8, variant: 4, rot: 0.3 },
    { point: worldFromLocal('forest', 6, -23), height: 8.1, variant: 6, rot: 4.1 },
    { point: worldFromLocal('forest', 15, -22), height: 8.4, variant: 1, rot: 5.4 },
    { point: worldFromLocal('forest', -22, -4), height: 8.2, variant: 3, rot: 1.7 },
    { point: worldFromLocal('forest', -21, 14), height: 7.8, variant: 5, rot: 3.5 },
    { point: worldFromLocal('forest', -13, 21), height: 8.3, variant: 7, rot: 0.8 },
    { point: worldFromLocal('forest', -3, 22), height: 7.6, variant: 0, rot: 2.6 },
    { point: worldFromLocal('forest', 8, 21), height: 8.0, variant: 2, rot: 4.3 },
    { point: worldFromLocal('forest', 18, 20), height: 8.5, variant: 4, rot: 5.2 },
    // Outer corridor clusters between Radio Station, Desa Wanasetra, and Forest road
    { point: { x: -16, z: 12 }, height: 7.3, variant: 1, rot: 1.1 },
    { point: { x: -24, z: 10 }, height: 7.9, variant: 3, rot: 2.4 },
    { point: { x: -34, z: 10 }, height: 8.1, variant: 5, rot: 3.9 },
    { point: { x: -10, z: -22 }, height: 7.6, variant: 7, rot: 0.5 },
    { point: { x: -22, z: -28 }, height: 8.4, variant: 2, rot: 1.8 },
    { point: { x: -30, z: -42 }, height: 8.0, variant: 4, rot: 3.1 },
    { point: { x: -18, z: -44 }, height: 8.5, variant: 6, rot: 4.8 },
    { point: { x: -2, z: -44 }, height: 7.7, variant: 0, rot: 5.6 },
    { point: { x: -20, z: -66 }, height: 8.6, variant: 3, rot: 0.9 },
    { point: { x: -6, z: -67 }, height: 8.2, variant: 5, rot: 2.1 },
    { point: { x: 8, z: -66 }, height: 7.9, variant: 7, rot: 3.4 },
    { point: { x: 56, z: -66 }, height: 8.4, variant: 1, rot: 4.5 },
    { point: { x: 58, z: -46 }, height: 8.0, variant: 2, rot: 1.6 },
    { point: { x: 24, z: 8 }, height: 7.5, variant: 4, rot: 2.8 },
    { point: { x: 32, z: -8 }, height: 7.8, variant: 6, rot: 4.0 },
    { point: { x: 34, z: -24 }, height: 8.1, variant: 0, rot: 5.1 },
    { point: { x: 22, z: -24 }, height: 7.4, variant: 3, rot: 0.7 },
    { point: { x: 46, z: -18 }, height: 8.3, variant: 5, rot: 2.3 },
    { point: { x: 54, z: -32 }, height: 8.5, variant: 7, rot: 3.7 },
  ];

  const houseExclusionRadius = 6.2;
  return candidates
    .filter(({ point }) => (
      point.x > WORLD_BOUNDS.minX + 2
      && point.x < WORLD_BOUNDS.maxX - 2
      && point.z > WORLD_BOUNDS.minZ + 2
      && point.z < WORLD_BOUNDS.maxZ - 2
      && isPointClearOfRoads(point.x, point.z, 2.2)
      && isPointClearOfBuildings(point.x, point.z, 2.0)
      && Math.hypot(point.x - ABANDONED_HOUSE_PLACEMENT.x, point.z - ABANDONED_HOUSE_PLACEMENT.z) > houseExclusionRadius
    ))
    .map(({ point, height, variant, rot }) => ({
      x: point.x,
      z: point.z,
      rotationY: rot,
      targetHeight: height,
      variant,
    }));
}

export const EXTERIOR_TREE_PLACEMENTS: readonly TreePlacement[] = buildExteriorTreePlacements();

/**
 * Uniformly scales an object to match `targetHeight` (and optional max XZ span)
 * and shifts it vertically so its bounding box bottom sits flush at `groundY`.
 */
export function normalizeObjectToGround(
  object: THREE.Object3D,
  options: NormalizeOptions,
): { readonly scale: number; readonly offsetY: number; readonly size: THREE.Vector3 } {
  const groundY = options.groundY ?? 0;
  object.position.set(0, 0, 0);
  object.scale.set(1, 1, 1);
  object.updateMatrixWorld(true);

  const initialBox = new THREE.Box3().setFromObject(object);
  const initialSize = new THREE.Vector3();
  initialBox.getSize(initialSize);

  let scale = initialSize.y > 1e-4 ? options.targetHeight / initialSize.y : 1;
  if (options.targetMaxSpan && options.targetMaxSpan > 0) {
    const maxSpan = Math.max(initialSize.x, initialSize.z);
    if (maxSpan * scale > options.targetMaxSpan) {
      scale = options.targetMaxSpan / maxSpan;
    }
  }

  object.scale.setScalar(scale);
  object.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(object);
  const size = new THREE.Vector3();
  scaledBox.getSize(size);
  const offsetY = Number.isFinite(scaledBox.min.y) ? groundY - scaledBox.min.y : groundY;
  object.position.y = offsetY;
  object.updateMatrixWorld(true);

  return { scale, offsetY, size };
}

function tuneNightReadableMaterial(
  mat: THREE.Material,
  emissiveHex: number,
  emissiveIntensity: number,
  isFoliage: boolean,
): void {
  if (!(mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshLambertMaterial || mat instanceof THREE.MeshPhongMaterial)) {
    return;
  }

  if (mat.map) {
    mat.map.colorSpace = THREE.SRGBColorSpace;
    mat.map.needsUpdate = true;
    mat.emissiveMap = mat.map;
  }

  mat.emissive = new THREE.Color(emissiveHex);
  mat.emissiveIntensity = emissiveIntensity;

  if (mat instanceof THREE.MeshStandardMaterial) {
    mat.roughness = Math.max(mat.roughness, 0.88);
    mat.metalness = 0.0;
  }

  if (isFoliage) {
    mat.alphaTest = 0.42;
    mat.transparent = false;
    mat.depthWrite = true;
    mat.side = THREE.DoubleSide;
  }

  mat.needsUpdate = true;
}

/**
 * Wraps a raw tree prototype, preserving root coordinate-system rotation (e.g.
 * ColladaLoader's `scene.rotation.x = -Math.PI / 2` for Z_UP assets), verifying
 * upright orientation via Box3, normalizing to unit height, and seating min.y at 0.
 */
export function wrapNormalizedTreePrototype(
  raw: THREE.Object3D,
  parentRotation?: THREE.Euler,
): THREE.Group {
  const clone = raw.clone(true);
  clone.position.set(0, 0, 0);

  const orientPivot = new THREE.Group();
  orientPivot.name = `${raw.name || 'tree'}-orient`;
  orientPivot.add(clone);

  if (
    parentRotation
    && (
      Math.abs(parentRotation.x) > 1e-4
      || Math.abs(parentRotation.y) > 1e-4
      || Math.abs(parentRotation.z) > 1e-4
    )
  ) {
    orientPivot.rotation.copy(parentRotation);
  }
  orientPivot.updateMatrixWorld(true);

  const orientedBox = new THREE.Box3().setFromObject(orientPivot);
  const orientedSize = new THREE.Vector3();
  orientedBox.getSize(orientedSize);
  if (orientedSize.z > orientedSize.y && orientedSize.z > orientedSize.x) {
    orientPivot.rotation.x -= Math.PI / 2;
    orientPivot.updateMatrixWorld(true);
  }

  normalizeObjectToGround(orientPivot, { targetHeight: 1, groundY: 0 });

  const wrapper = new THREE.Group();
  wrapper.name = raw.name || 'tree-prototype';
  wrapper.add(orientPivot);
  return wrapper;
}

export function extractTreePrototypes(daeScene: THREE.Object3D): THREE.Object3D[] {
  const prototypes: THREE.Object3D[] = [];
  daeScene.updateMatrixWorld(true);

  const collect = (node: THREE.Object3D, ancestorQuat: THREE.Quaternion): void => {
    const nodeQuat = ancestorQuat.clone().multiply(node.quaternion);
    for (const child of node.children) {
      const lowerName = child.name.toLowerCase();
      if (lowerName.startsWith('tree')) {
        const combinedRotation = new THREE.Euler().setFromQuaternion(nodeQuat);
        const wrapper = wrapNormalizedTreePrototype(child, combinedRotation);
        const seen = new Set<THREE.Material>();
        wrapper.traverse((desc) => {
          if (!(desc instanceof THREE.Mesh)) return;
          desc.castShadow = false;
          desc.receiveShadow = true;
          const mats = Array.isArray(desc.material) ? desc.material : [desc.material];
          for (const mat of mats) {
            if (!mat || seen.has(mat)) continue;
            seen.add(mat);
            const matName = (mat.name || '').toLowerCase();
            const isFoliage = matName.includes('branch') || matName.includes('leaf') || matName.includes('foliage') || Boolean(mat instanceof THREE.MeshStandardMaterial && mat.transparent);
            tuneNightReadableMaterial(mat, isFoliage ? 0x2b3e30 : 0x3b3127, isFoliage ? 0.24 : 0.2, isFoliage);
          }
        });
        prototypes.push(wrapper);
      } else if (child.children.length > 0) {
        collect(child, nodeQuat);
      }
    }
  };

  collect(daeScene, new THREE.Quaternion());
  if (prototypes.length === 0) {
    const rootRotation = new THREE.Euler().setFromQuaternion(daeScene.quaternion);
    prototypes.push(wrapNormalizedTreePrototype(daeScene, rootRotation));
  }
  return prototypes;
}

function configureAbandonedHouse(house: THREE.Object3D): void {
  const seen = new Set<THREE.Material>();
  house.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const nameLower = child.name.toLowerCase();
    // Hide embedded collision helper geometry if present in the GLB.
    if (nameLower.includes('colision') || nameLower.includes('collision')) {
      child.visible = false;
      return;
    }
    child.castShadow = false;
    child.receiveShadow = true;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (!mat || seen.has(mat)) continue;
      seen.add(mat);
      const isWeb = (mat.name || '').toLowerCase().includes('telara');
      tuneNightReadableMaterial(mat, 0x3a3731, isWeb ? 0.1 : 0.22, false);
    }
  });
}

/**
 * Asynchronously loads exterior trees (Trees.dae) and the Abandoned House landmark
 * (Abandoned_House.glb) into the scene without blocking startup or modifying static BVH colliders.
 */
export function loadExternalWorldAssets(
  scene: THREE.Scene,
  options: WorldAssetLoaderOptions = {},
): void {
  const shouldLoad = options.autoLoad ?? (typeof window !== 'undefined' && typeof fetch === 'function');
  if (!shouldLoad) return;

  const treesUrl = options.treesUrl ?? TREES_DAE_URL;
  const houseUrl = options.houseUrl ?? ABANDONED_HOUSE_URL;

  // 1. Load exterior trees via ColladaLoader
  const colladaLoader = new ColladaLoader();
  colladaLoader.load(
    treesUrl,
    (collada) => {
      if (!collada) {
        console.warn('[WorldAssets] Trees.dae loaded empty result');
        return;
      }
      const prototypes = extractTreePrototypes(collada.scene);
      const treeGroup = new THREE.Group();
      treeGroup.name = 'exterior-trees-dae';

      for (const [index, placement] of EXTERIOR_TREE_PLACEMENTS.entries()) {
        const proto = prototypes[placement.variant % prototypes.length];
        if (!proto) continue;
        const tree = proto.clone(true);
        tree.name = `exterior-tree-${index}`;
        tree.scale.setScalar(placement.targetHeight);
        tree.rotation.y = placement.rotationY;
        const groundY = getTerrainHeightAt(placement.x, placement.z);
        tree.position.set(placement.x, groundY, placement.z);
        tree.updateMatrixWorld(true);
        const placedBox = new THREE.Box3().setFromObject(tree);
        if (Number.isFinite(placedBox.min.y)) {
          tree.position.y += groundY - placedBox.min.y;
          tree.updateMatrixWorld(true);
        }
        treeGroup.add(tree);
      }

      scene.add(treeGroup);
      options.onTreesLoaded?.(treeGroup);
    },
    undefined,
    (error) => {
      console.warn('[WorldAssets] Failed to load Trees.dae:', error);
    },
  );

  // 2. Load Abandoned House (~13 MB) asynchronously via GLTFLoader so game entry stays responsive
  const gltfLoader = new GLTFLoader();
  gltfLoader.load(
    houseUrl,
    (gltf) => {
      const house = gltf.scene;
      house.name = 'landmark-abandoned-house';
      configureAbandonedHouse(house);
      const houseGroundY = getTerrainHeightAt(
        ABANDONED_HOUSE_PLACEMENT.x,
        ABANDONED_HOUSE_PLACEMENT.z,
      );
      normalizeObjectToGround(house, {
        targetHeight: ABANDONED_HOUSE_PLACEMENT.targetHeight,
        targetMaxSpan: 11,
        groundY: houseGroundY,
      });

      const pivot = new THREE.Group();
      pivot.name = 'landmark-rumah-07';
      pivot.position.set(ABANDONED_HOUSE_PLACEMENT.x, 0, ABANDONED_HOUSE_PLACEMENT.z);
      pivot.rotation.y = ABANDONED_HOUSE_PLACEMENT.rotationY;
      pivot.add(house);

      scene.add(pivot);
      options.onHouseLoaded?.(pivot);
    },
    undefined,
    (error) => {
      console.warn('[WorldAssets] Failed to load Abandoned_House.glb:', error);
    },
  );
}
