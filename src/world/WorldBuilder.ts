import * as THREE from 'three';
import {
  AREA_LAYOUTS,
  WORLD_BUILDINGS,
  WORLD_BOUNDS,
  WORLD_LANDMARKS,
  WORLD_ROADS,
  WORLD_VEGETATION,
  type WorldBuilding,
  type WorldPoint,
  worldFromLocal,
} from './AreaLayout';
import { WORLD_BORDER_HARD_MARGIN } from '../gameplay/ColdOpenAndBorder';

import {
  createProceduralPBRMaps,
  type SurfaceMaps,
} from '../render/ProceduralTextures';
import type { WindSwayController } from '../render/WindSway';
import { computeCableSwayMask } from '../render/windSwayConfig';

const collisionMeshes: THREE.Mesh[] = [];
const worldStreetlamps: Array<{ readonly light: THREE.PointLight; readonly bulb: THREE.Mesh; readonly baseIntensity: number; readonly phase: number }> = [];

export interface WorldStreetlamp {
  readonly light: THREE.PointLight;
  readonly bulb: THREE.Mesh;
  readonly baseIntensity: number;
  readonly phase: number;
}

export function getWorldStreetlamps(): readonly WorldStreetlamp[] {
  return worldStreetlamps;
}

interface WorldPBRPalette {
  readonly concrete: SurfaceMaps;
  readonly wood: SurfaceMaps;
  readonly floor: SurfaceMaps;
  readonly rust: SurfaceMaps;
  readonly roofTile: SurfaceMaps;
  readonly roofMetal: SurfaceMaps;
  readonly grass: SurfaceMaps;
  readonly dirt: SurfaceMaps;
}

export const TERRAIN_BASE_Y = -0.11;
export const TERRAIN_INNER_MARGIN = 22;
export const TERRAIN_SKIRT_SPAN = 96;
export const TERRAIN_GRASS_COLOR = 0x3f4a3c;
export const TERRAIN_DIRT_COLOR = 0x4c4135;
export const STREETLAMP_AMBER_COLOR = 0xc8a858;
export const WORLD_BORDER_WALL_INSET = Math.max(0.5, WORLD_BORDER_HARD_MARGIN - 0.2);

export function getTerrainHeightAt(x: number, z: number): number {
  const variation = (Math.sin(x * 0.17) * Math.cos(z * 0.13) + Math.sin((x + z) * 0.07)) * 0.018;
  return variation + TERRAIN_BASE_Y;
}

let cachedWorldPBR: WorldPBRPalette | null = null;

function getWorldPBRPalette(): WorldPBRPalette {
  if (cachedWorldPBR === null) {
    cachedWorldPBR = {
      concrete: createProceduralPBRMaps('concrete', { seed: 101 }),
      wood: createProceduralPBRMaps('wood', { seed: 202 }),
      floor: createProceduralPBRMaps('tile', { seed: 303 }),
      rust: createProceduralPBRMaps('rust', { seed: 404 }),
      roofTile: createProceduralPBRMaps('tile', { seed: 505, repeat: [1, 1] }),
      roofMetal: createProceduralPBRMaps('rust', { seed: 606, repeat: [1, 1] }),
      grass: createProceduralPBRMaps('grass', { seed: 707, repeat: [1, 1] }),
      dirt: createProceduralPBRMaps('dirt', { seed: 808, repeat: [1, 1] }),
    };
  }
  return cachedWorldPBR;
}

function makePBRMaterial(color: number, maps: SurfaceMaps): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    map: maps.color,
    normalMap: maps.normal,
    normalScale: maps.normalScale,
    roughnessMap: maps.roughness,
    metalnessMap: maps.metalness,
    roughness: 1,
    metalness: 1,
  });
}

function makeGroundMaterial(color: number, maps: SurfaceMaps, roughness: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    map: maps.color,
    normalMap: maps.normal,
    normalScale: maps.normalScale,
    roughnessMap: maps.roughness,
    roughness,
    metalness: 0.0,
  });
}

function createRoad(roadId: string, width: number, points: readonly WorldPoint[], dirtMaps: SurfaceMaps): THREE.Mesh {
  const vertices: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let runningDist = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    if (!start || !end) continue;
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const length = Math.hypot(dx, dz);
    if (length <= 1e-4) continue;
    const offsetX = -dz / length * width / 2;
    const offsetZ = dx / length * width / 2;
    const base = vertices.length / 3;
    const sLeftX = start.x + offsetX;
    const sLeftZ = start.z + offsetZ;
    const sRightX = start.x - offsetX;
    const sRightZ = start.z - offsetZ;
    const eLeftX = end.x + offsetX;
    const eLeftZ = end.z + offsetZ;
    const eRightX = end.x - offsetX;
    const eRightZ = end.z - offsetZ;
    const lift = 0.048;
    vertices.push(
      sLeftX, getTerrainHeightAt(sLeftX, sLeftZ) + lift, sLeftZ,
      sRightX, getTerrainHeightAt(sRightX, sRightZ) + lift, sRightZ,
      eLeftX, getTerrainHeightAt(eLeftX, eLeftZ) + lift, eLeftZ,
      eRightX, getTerrainHeightAt(eRightX, eRightZ) + lift, eRightZ,
    );
    const v0 = runningDist / 3.2;
    runningDist += length;
    const v1 = runningDist / 3.2;
    const uSpan = Math.max(0.5, width / 2.6);
    uvs.push(0, v0, uSpan, v0, 0, v1, uSpan, v1);
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const roadMaterial = makeGroundMaterial(TERRAIN_DIRT_COLOR, dirtMaps, 0.92);
  roadMaterial.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geometry, roadMaterial);
  mesh.name = `road-${roadId}`;
  mesh.receiveShadow = true;
  collisionMeshes.push(mesh);
  return mesh;
}

function createBuilding(building: WorldBuilding, pbr: WorldPBRPalette): THREE.Group {
  const layout = AREA_LAYOUTS.find((entry) => entry.id === building.area);
  if (!layout) throw new Error(`Missing area layout for building ${building.id}`);

  const group = new THREE.Group();
  group.name = `building-${building.id}`;
  group.position.set(layout.centerX, 0, layout.centerZ);
  group.rotation.y = layout.rotationY;
  group.position.add(new THREE.Vector3(
    building.localX * Math.cos(layout.rotationY) + building.localZ * Math.sin(layout.rotationY),
    0,
    -building.localX * Math.sin(layout.rotationY) + building.localZ * Math.cos(layout.rotationY),
  ));

  const wallHeight = 2.45;
  const wallThickness = 0.18;
  const doorWidth = 1.15;
  const doorHeight = wallHeight - 0.35;
  const wallMaterial = makePBRMaterial(building.wallColor, pbr.concrete);
  const floorMaterial = makePBRMaterial(0x6e6859, pbr.floor);
  const trimMaterial = makePBRMaterial(0x6e5f4f, pbr.wood);
  const isTiledRoof = building.kind === 'school' || building.kind === 'hall';
  const roofMaterial = makePBRMaterial(
    isTiledRoof ? 0x5c584e : 0x615044,
    isTiledRoof ? pbr.roofTile : pbr.roofMetal,
  );
  roofMaterial.side = THREE.DoubleSide;

  const addBox = (
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    material: THREE.Material,
    solid: boolean,
  ): void => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.name = `${building.id}-${name}`;
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    if (solid) collisionMeshes.push(mesh);
  };

  addBox('floor', building.width, 0.16, building.depth, 0, -0.04, 0, floorMaterial, true);
  // Soft, low-intensity interior bounce light so walls, corners, and doorways stay readable without glare.
  const indoorWarmFill = new THREE.PointLight(0xc8a858, 3.2, 7.5, 1.8);
  indoorWarmFill.name = `${building.id}-indoor-warm-fill`;
  indoorWarmFill.position.set(0, wallHeight - 0.5, -0.2);
  group.add(indoorWarmFill);
  addBox('wall-west', wallThickness, wallHeight, building.depth, -building.width / 2, wallHeight / 2, 0, wallMaterial, true);
  addBox('wall-east', wallThickness, wallHeight, building.depth, building.width / 2, wallHeight / 2, 0, wallMaterial, true);
  addBox('wall-back', building.width, wallHeight, wallThickness, 0, wallHeight / 2, -building.depth / 2, wallMaterial, true);
  const frontWidth = (building.width - doorWidth) / 2;
  for (const side of [-1, 1]) {
    addBox(
      `wall-front-${side}`,
      frontWidth,
      wallHeight,
      wallThickness,
      side * (doorWidth + frontWidth) / 2,
      wallHeight / 2,
      building.depth / 2,
      wallMaterial,
      true,
    );
  }
  addBox('door-lintel', doorWidth, 0.35, wallThickness, 0, wallHeight - 0.175, building.depth / 2, wallMaterial, true);
  for (const side of [-1, 1]) {
    addBox(
      `baseboard-front-${side}`,
      frontWidth,
      0.12,
      wallThickness + 0.02,
      side * (doorWidth + frontWidth) / 2,
      0.12,
      building.depth / 2 + 0.01,
      trimMaterial,
      false,
    );
    addBox(
      `door-jamb-${side}`,
      0.06,
      doorHeight,
      wallThickness + 0.04,
      side * (doorWidth / 2 + 0.01),
      doorHeight / 2,
      building.depth / 2,
      trimMaterial,
      false,
    );
  }
  addBox('ceiling', building.width + wallThickness, 0.12, building.depth + wallThickness, 0, wallHeight, 0, wallMaterial, false);

  const eaveHeight = wallHeight;
  const ridgeHeight = wallHeight + 0.68;
  const overhangX = 0.18;
  const overhangZ = 0.2;
  const halfDepth = building.depth / 2;
  const roofHalfDepth = halfDepth + overhangZ;
  const gableHalfDepth = halfDepth + wallThickness / 2;
  const gableEdgeY = ridgeHeight - (gableHalfDepth / roofHalfDepth) * (ridgeHeight - eaveHeight);
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-gableHalfDepth, eaveHeight - 0.02);
  gableShape.lineTo(gableHalfDepth, eaveHeight - 0.02);
  gableShape.lineTo(gableHalfDepth, gableEdgeY);
  gableShape.lineTo(0, ridgeHeight);
  gableShape.lineTo(-gableHalfDepth, gableEdgeY);
  gableShape.closePath();
  const gableGeometry = new THREE.ExtrudeGeometry(gableShape, {
    depth: wallThickness,
    bevelEnabled: false,
  });
  gableGeometry.rotateY(Math.PI / 2);
  gableGeometry.translate(-wallThickness / 2, 0, 0);
  const gableUv = gableGeometry.getAttribute('uv');
  if (gableUv) {
    for (let i = 0; i < gableUv.count; i += 1) {
      gableUv.setXY(i, gableUv.getX(i) / 2.4, gableUv.getY(i) / 2.4);
    }
    gableUv.needsUpdate = true;
  }
  gableGeometry.computeVertexNormals();
  for (const [side, label] of [[-1, 'west'], [1, 'east']] as const) {
    const gable = new THREE.Mesh(gableGeometry, wallMaterial);
    gable.name = `${building.id}-gable-${label}`;
    gable.position.set(side * (building.width / 2), 0, 0);
    gable.castShadow = true;
    gable.receiveShadow = true;
    group.add(gable);
  }

  const roofGeometry = new THREE.BufferGeometry();
  roofGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -building.width / 2 - overhangX, eaveHeight, -roofHalfDepth,
    building.width / 2 + overhangX, eaveHeight, -roofHalfDepth,
    -building.width / 2 - overhangX, ridgeHeight, 0,
    building.width / 2 + overhangX, ridgeHeight, 0,
    -building.width / 2 - overhangX, eaveHeight, roofHalfDepth,
    building.width / 2 + overhangX, eaveHeight, roofHalfDepth,
  ], 3));
  const roofSpanX = building.width + overhangX * 2;
  const slopeLength = Math.hypot(roofHalfDepth, ridgeHeight - eaveHeight);
  const roofRepeatX = Math.max(1, roofSpanX / 2.2);
  const roofRepeatZ = Math.max(1, slopeLength / 1.8);
  roofGeometry.setAttribute('uv', new THREE.Float32BufferAttribute([
    0, 0,
    roofRepeatX, 0,
    0, roofRepeatZ,
    roofRepeatX, roofRepeatZ,
    0, 0,
    roofRepeatX, 0,
  ], 2));
  roofGeometry.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4]);
  roofGeometry.computeVertexNormals();
  const roof = new THREE.Mesh(roofGeometry, roofMaterial);
  roof.name = `${building.id}-roof`;
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);

  return group;
}

function createForest(scene: THREE.Scene, pbr: WorldPBRPalette, windSway?: WindSwayController): void {
  const trunkGeometry = new THREE.CylinderGeometry(0.13, 0.23, 2.1, 7);
  const crownGeometry = new THREE.IcosahedronGeometry(1, 0);
  const trunkMaterial = makePBRMaterial(0x645342, pbr.wood);
  const crownMaterial = new THREE.MeshStandardMaterial({ color: 0x3d5c45, roughness: 1, flatShading: true });
  windSway?.applyCanopySway(crownMaterial);

  for (const [index, point] of WORLD_VEGETATION.entries()) {
    const groundY = getTerrainHeightAt(point.x, point.z);
    const trunk = new THREE.Mesh(trunkGeometry, trunkMaterial);
    trunk.name = `forest-tree-${index}`;
    trunk.position.set(point.x, groundY + 1.02, point.z);
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    scene.add(trunk);

    const canopy = new THREE.Group();
    for (const [offsetX, offsetY, offsetZ, scale] of [
      [-0.38, 0, 0, 0.72],
      [0.34, 0.12, 0.12, 0.64],
      [0, 0.48, -0.16, 0.62],
    ] as const) {
      const leaf = new THREE.Mesh(crownGeometry, crownMaterial);
      leaf.position.set(offsetX, offsetY, offsetZ);
      leaf.scale.set(1.15 * scale, 0.9 * scale, scale);
      leaf.castShadow = true;
      canopy.add(leaf);
    }
    canopy.position.set(point.x, groundY + 2.5, point.z);
    scene.add(canopy);
  }

  const towerLocation = WORLD_LANDMARKS.find((landmark) => landmark.id === 'forest-watchtower');
  if (!towerLocation) throw new Error('The forest watchtower must have a world location.');
  const tower = new THREE.Group();
  tower.name = 'forest-watchtower';
  tower.position.set(
    towerLocation.position.x,
    getTerrainHeightAt(towerLocation.position.x, towerLocation.position.z),
    towerLocation.position.z,
  );
  const towerWood = makePBRMaterial(0x7c664e, pbr.wood);
  const towerMetal = makePBRMaterial(0x5f655d, pbr.rust);
  for (const x of [-1.25, 1.25]) {
    for (const z of [-1.25, 1.25]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 5.2, 0.2), towerWood);
      post.position.set(x, 2.6, z);
      post.castShadow = true;
      tower.add(post);
    }
  }
  const platform = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.22, 3.2), towerWood);
  platform.position.y = 3.2;
  platform.castShadow = true;
  tower.add(platform);
  for (const [x, z, width, depth] of [
    [0, -1.5, 3.3, 0.12],
    [0, 1.5, 3.3, 0.12],
    [-1.5, 0, 0.12, 3],
    [1.5, 0, 0.12, 3],
  ] as const) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(width, 0.16, depth), towerWood);
    rail.position.set(x, 4, z);
    tower.add(rail);
  }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.6, 4), towerMetal);
  roof.position.y = 5.4;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  tower.add(roof);
  const ladder = new THREE.Mesh(new THREE.BoxGeometry(0.72, 3.3, 0.12), towerWood);
  ladder.position.set(0, 1.65, 1.35);
  tower.add(ladder);
  scene.add(tower);

  const campsiteLocation = WORLD_LANDMARKS.find((landmark) => landmark.id === 'forest-campsite');
  if (!campsiteLocation) throw new Error('The forest campsite must have a world location.');
  const campsite = new THREE.Group();
  campsite.name = 'forest-campsite';
  campsite.position.set(
    campsiteLocation.position.x,
    getTerrainHeightAt(campsiteLocation.position.x, campsiteLocation.position.z),
    campsiteLocation.position.z,
  );
  const tent = new THREE.Mesh(
    new THREE.ConeGeometry(1.6, 2.1, 4, 1),
    new THREE.MeshStandardMaterial({ color: 0x554d3c, roughness: 1, flatShading: true }),
  );
  tent.position.set(-1.3, 1, -0.5);
  tent.rotation.y = Math.PI / 4;
  tent.castShadow = true;
  campsite.add(tent);
  const fireRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.12, 5, 9),
    new THREE.MeshStandardMaterial({ color: 0x514b40, roughness: 1 }),
  );
  fireRing.rotation.x = -Math.PI / 2;
  fireRing.position.set(1, 0.12, 0.7);
  campsite.add(fireRing);
  const embers = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.18, 0),
    new THREE.MeshBasicMaterial({ color: 0x8b3e22 }),
  );
  embers.position.set(1, 0.18, 0.7);
  campsite.add(embers);
  scene.add(campsite);
}

function createVillageBushes(scene: THREE.Scene, windSway?: WindSwayController): void {
  const bushPositions = WORLD_VEGETATION.filter((_, index) => index % 2 === 0);
  if (bushPositions.length === 0) return;

  const bushGeometry = new THREE.IcosahedronGeometry(0.48, 0);
  const bushMaterial = new THREE.MeshStandardMaterial({
    color: 0x1f3023,
    roughness: 1,
    flatShading: true,
  });
  windSway?.applyBushSway(bushMaterial);

  const bushes = new THREE.InstancedMesh(bushGeometry, bushMaterial, bushPositions.length);
  bushes.name = 'village-bushes';
  bushes.receiveShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < bushPositions.length; i += 1) {
    const point = bushPositions[i]!;
    const angle = i * 2.39996;
    const dist = 1.05 + (i % 3) * 0.28;
    const sx = 1.05 + (i % 4) * 0.14;
    const sy = 0.58 + (i % 3) * 0.1;
    const sz = 0.95 + ((i + 1) % 3) * 0.14;
    dummy.position.set(point.x + Math.cos(angle) * dist, sy * 0.26, point.z + Math.sin(angle) * dist);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    bushes.setMatrixAt(i, dummy.matrix);
  }
  bushes.instanceMatrix.needsUpdate = true;
  bushes.computeBoundingSphere();
  scene.add(bushes);
}

function createVillageCables(scene: THREE.Scene, windSway?: WindSwayController): void {
  const villageBuildings = WORLD_BUILDINGS.filter((b) => b.area === 'village');
  if (villageBuildings.length < 2) return;

  const cableGroup = new THREE.Group();
  cableGroup.name = 'village-utility-cables';

  const cableMaterial = new THREE.MeshStandardMaterial({
    color: 0x141718,
    roughness: 0.9,
    metalness: 0.2,
  });
  windSway?.applyCableSway(cableMaterial);

  const anchors = villageBuildings.map((b) => {
    const world = worldFromLocal(b.area, b.localX, b.localZ);
    return new THREE.Vector3(world.x, 3.25, world.z);
  });

  // Connect nearby buildings with subtle sagging overhead utility lines.
  const added = new Set<string>();
  const tubularSegments = 12;
  const radialSegments = 4;
  for (let i = 0; i < anchors.length; i += 1) {
    let bestJ = -1;
    let bestDist = Infinity;
    for (let j = 0; j < anchors.length; j += 1) {
      if (i === j) continue;
      const d = anchors[i]!.distanceTo(anchors[j]!);
      if (d > 2 && d < 26 && d < bestDist) {
        bestDist = d;
        bestJ = j;
      }
    }
    if (bestJ < 0) continue;
    const key = i < bestJ ? `${i}-${bestJ}` : `${bestJ}-${i}`;
    if (added.has(key)) continue;
    added.add(key);

    const start = anchors[i]!;
    const end = anchors[bestJ]!;
    const mid = start.clone().lerp(end, 0.5);
    mid.y -= Math.min(1.15, 0.28 + bestDist * 0.045);

    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const geometry = new THREE.TubeGeometry(curve, tubularSegments, 0.024, radialSegments, false);
    const uvAttr = geometry.getAttribute('uv');
    const pinData = new Float32Array(uvAttr.count);
    for (let v = 0; v < uvAttr.count; v += 1) {
      pinData[v] = computeCableSwayMask(uvAttr.getX(v));
    }
    geometry.setAttribute('aCablePin', new THREE.BufferAttribute(pinData, 1));

    const cable = new THREE.Mesh(geometry, cableMaterial);
    cable.name = `village-cable-${key}`;
    cableGroup.add(cable);
  }

  scene.add(cableGroup);
}

function createTerrainPatch(
  name: string,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  segX: number,
  segZ: number,
  material: THREE.Material,
  uvScale: number,
): THREE.Mesh {
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const geometry = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geometry.rotateX(-Math.PI / 2);
  const positions = geometry.getAttribute('position');
  const uvs = geometry.getAttribute('uv');
  for (let index = 0; index < positions.count; index += 1) {
    const wx = positions.getX(index) + centerX;
    const wz = positions.getZ(index) + centerZ;
    positions.setY(index, getTerrainHeightAt(wx, wz));
    uvs.setXY(index, wx / uvScale, wz / uvScale);
  }
  positions.needsUpdate = true;
  uvs.needsUpdate = true;
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(centerX, 0, centerZ);
  return mesh;
}

function createPerimeterWalls(scene: THREE.Scene): void {
  const wallHeight = 12;
  const wallThickness = 1.0;
  const wallY = 4.0;
  const minX = WORLD_BOUNDS.minX + WORLD_BORDER_WALL_INSET;
  const maxX = WORLD_BOUNDS.maxX - WORLD_BORDER_WALL_INSET;
  const minZ = WORLD_BOUNDS.minZ + WORLD_BORDER_WALL_INSET;
  const maxZ = WORLD_BOUNDS.maxZ - WORLD_BORDER_WALL_INSET;
  const spanX = maxX - minX + wallThickness * 2;
  const spanZ = maxZ - minZ + wallThickness * 2;
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const material = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });

  const defs: readonly (readonly [string, number, number, number, number])[] = [
    ['world-border-wall-west', wallThickness, spanZ, minX - wallThickness / 2, centerZ],
    ['world-border-wall-east', wallThickness, spanZ, maxX + wallThickness / 2, centerZ],
    ['world-border-wall-north', spanX, wallThickness, centerX, minZ - wallThickness / 2],
    ['world-border-wall-south', spanX, wallThickness, centerX, maxZ + wallThickness / 2],
  ];

  for (const [name, width, depth, x, z] of defs) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(width, wallHeight, depth), material);
    wall.name = name;
    wall.position.set(x, wallY, z);
    wall.visible = false;
    scene.add(wall);
    collisionMeshes.push(wall);
  }
}

function createVillageDressing(scene: THREE.Scene, pbr: WorldPBRPalette, windSway?: WindSwayController): void {
  const dressingGroup = new THREE.Group();
  dressingGroup.name = 'village-rural-dressing';

  const woodMaterial = makePBRMaterial(0x5b4a3a, pbr.wood);
  const poleMaterial = makePBRMaterial(0x4b3f33, pbr.wood);
  const rockMaterial = new THREE.MeshStandardMaterial({
    color: 0x4b4c47,
    roughness: 0.94,
    metalness: 0.0,
    flatShading: true,
  });
  const cableMaterial = new THREE.MeshStandardMaterial({
    color: 0x16191b,
    roughness: 0.9,
    metalness: 0.12,
  });
  windSway?.applyCableSway(cableMaterial);

  // 1. Rural wooden fence runs along village yards & station road edge (offset clear of walls, doorways, and roads)
  const fenceRuns: readonly (readonly [WorldPoint, WorldPoint])[] = [
    [worldFromLocal('village', -14.5, -14.2), worldFromLocal('village', -14.5, -5.2)],
    [worldFromLocal('village', -14.5, 5.2), worldFromLocal('village', -14.5, 14.2)],
    [worldFromLocal('village', 14.2, -14.2), worldFromLocal('village', 14.2, -5.8)],
    [worldFromLocal('village', -7.8, 14.8), worldFromLocal('village', 4.8, 14.8)],
    [{ x: -16.5, z: -7.5 }, { x: -24.5, z: -12.8 }],
  ];
  const postGeo = new THREE.BoxGeometry(0.11, 1.05, 0.11);
  const railGeo = new THREE.BoxGeometry(1, 0.08, 0.06);
  const fenceColliderMat = new THREE.MeshBasicMaterial({ visible: false });
  for (const [runIdx, [a, b]] of fenceRuns.entries()) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);
    const postCount = Math.max(2, Math.floor(dist / 2.2) + 1);
    for (let i = 0; i < postCount; i += 1) {
      const t = i / (postCount - 1);
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const post = new THREE.Mesh(postGeo, woodMaterial);
      post.name = `village-fence-post-${runIdx}-${i}`;
      post.position.set(px, getTerrainHeightAt(px, pz) + 0.48, pz);
      post.rotation.y = angle;
      post.rotation.z = Math.sin(runIdx * 3.1 + i * 1.7) * 0.04;
      post.castShadow = true;
      post.receiveShadow = true;
      dressingGroup.add(post);
    }
    const midX = (a.x + b.x) / 2;
    const midZ = (a.z + b.z) / 2;
    const midY = getTerrainHeightAt(midX, midZ);
    const slopeAngle = Math.atan2(getTerrainHeightAt(b.x, b.z) - getTerrainHeightAt(a.x, a.z), dist);
    for (const railY of [0.36, 0.72]) {
      const rail = new THREE.Mesh(railGeo, woodMaterial);
      rail.name = `village-fence-rail-${runIdx}-${railY}`;
      rail.scale.set(dist, 1, 1);
      rail.position.set(midX, midY + railY, midZ);
      rail.rotation.y = angle + Math.PI / 2;
      rail.rotation.z = slopeAngle;
      rail.castShadow = true;
      dressingGroup.add(rail);
    }
    const collider = new THREE.Mesh(new THREE.BoxGeometry(dist, 1.15, 0.16), fenceColliderMat);
    collider.name = `village-fence-collider-${runIdx}`;
    collider.position.set(midX, midY + 0.55, midZ);
    collider.rotation.y = angle + Math.PI / 2;
    dressingGroup.add(collider);
    collisionMeshes.push(collider);
  }

  // 2. Crooked wooden utility poles with sagging power cables along the main road
  const poleCoords: readonly WorldPoint[] = [
    { x: -13.5, z: -5.2 },
    { x: -23.5, z: -11.4 },
    { x: -33.2, z: -17.6 },
    worldFromLocal('village', -12.6, -2.2),
    worldFromLocal('forest', -11.5, 4.0),
  ];
  const poleGeo = new THREE.CylinderGeometry(0.085, 0.125, 5.4, 7);
  const armGeo = new THREE.BoxGeometry(1.15, 0.09, 0.09);
  const poleTops: THREE.Vector3[] = [];
  for (const [idx, pt] of poleCoords.entries()) {
    const gy = getTerrainHeightAt(pt.x, pt.z);
    const poleGroup = new THREE.Group();
    poleGroup.name = `utility-pole-${idx}`;
    poleGroup.position.set(pt.x, gy, pt.z);
    const leanX = Math.sin(idx * 2.1 + 0.5) * 0.055;
    const leanZ = Math.cos(idx * 1.7 + 0.2) * 0.045;
    poleGroup.rotation.set(leanX, idx * 0.65, leanZ);

    const mast = new THREE.Mesh(poleGeo, poleMaterial);
    mast.position.y = 2.65;
    mast.castShadow = true;
    poleGroup.add(mast);

    const crossArm = new THREE.Mesh(armGeo, poleMaterial);
    crossArm.position.y = 5.0;
    poleGroup.add(crossArm);

    dressingGroup.add(poleGroup);
    poleTops.push(new THREE.Vector3(pt.x, gy + 4.95, pt.z));
  }
  for (let i = 0; i < poleTops.length - 1; i += 1) {
    const start = poleTops[i]!;
    const end = poleTops[i + 1]!;
    const dist = start.distanceTo(end);
    if (dist > 30) continue;
    const mid = start.clone().lerp(end, 0.5);
    mid.y -= Math.min(1.4, 0.35 + dist * 0.05);
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const cableGeo = new THREE.TubeGeometry(curve, 12, 0.022, 4, false);
    const uvAttr = cableGeo.getAttribute('uv');
    const pinData = new Float32Array(uvAttr.count);
    for (let v = 0; v < uvAttr.count; v += 1) {
      pinData[v] = computeCableSwayMask(uvAttr.getX(v));
    }
    cableGeo.setAttribute('aCablePin', new THREE.BufferAttribute(pinData, 1));
    const cable = new THREE.Mesh(cableGeo, cableMaterial);
    cable.name = `utility-pole-cable-${i}`;
    dressingGroup.add(cable);
  }

  // 3. Sparse flickering warm amber (#C8A858) streetlamps along key village/road transitions
  const lampPositions: readonly WorldPoint[] = [
    { x: -16.8, z: -0.4 },
    { x: -29.2, z: -10.8 },
    worldFromLocal('village', -2.8, 3.2),
    worldFromLocal('village', -11.8, 1.8),
  ];
  const lampArmGeo = new THREE.BoxGeometry(0.95, 0.07, 0.07);
  const lampHeadGeo = new THREE.BoxGeometry(0.28, 0.09, 0.18);
  const lampBulbGeo = new THREE.BoxGeometry(0.2, 0.06, 0.12);
  for (const [idx, pt] of lampPositions.entries()) {
    const gy = getTerrainHeightAt(pt.x, pt.z);
    const lampGroup = new THREE.Group();
    lampGroup.name = `village-streetlamp-${idx}`;
    lampGroup.position.set(pt.x, gy, pt.z);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.095, 3.9, 7), poleMaterial);
    post.position.y = 1.95;
    post.castShadow = true;
    lampGroup.add(post);

    const arm = new THREE.Mesh(lampArmGeo, poleMaterial);
    arm.position.set(0.42, 3.82, 0);
    lampGroup.add(arm);

    const head = new THREE.Mesh(lampHeadGeo, new THREE.MeshStandardMaterial({ color: 0x262928, roughness: 0.75, metalness: 0.4 }));
    head.position.set(0.78, 3.76, 0);
    lampGroup.add(head);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: STREETLAMP_AMBER_COLOR,
      emissive: STREETLAMP_AMBER_COLOR,
      emissiveIntensity: 1.1,
      roughness: 0.4,
      metalness: 0.0,
    });
    const bulb = new THREE.Mesh(lampBulbGeo, bulbMat);
    bulb.position.set(0.78, 3.7, 0);
    lampGroup.add(bulb);

    const light = new THREE.PointLight(STREETLAMP_AMBER_COLOR, 7.5, 16, 1.8);
    light.position.set(0.78, 3.45, 0);
    lampGroup.add(light);

    dressingGroup.add(lampGroup);
    worldStreetlamps.push({ light, bulb, baseIntensity: 7.5, phase: idx * 2.13 });
  }

  // 4. Grounded mossy rocks near forest edge and roadsides
  const rockCoords: readonly (readonly [number, number, number])[] = [
    [-19, -5.5, 0.42], [-27, -14.5, 0.56], [-32, -23.5, 0.36],
    [-49, -28, 0.52], [-57, -38, 0.64], [-63, -49, 0.48],
    [-42, -52, 0.45], [-38, -60, 0.58], [-67, -61, 0.62],
    [-14, 7.5, 0.38], [-22, 4.2, 0.46], [-52, -4, 0.5],
  ];
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  for (const [idx, [rx, rz, scale]] of rockCoords.entries()) {
    const rock = new THREE.Mesh(rockGeo, rockMaterial);
    rock.name = `world-rock-${idx}`;
    rock.scale.set(scale * 1.25, scale * 0.68, scale);
    rock.rotation.set(idx * 0.7, idx * 1.3, idx * 0.4);
    rock.position.set(rx, getTerrainHeightAt(rx, rz) + scale * 0.24, rz);
    rock.receiveShadow = true;
    dressingGroup.add(rock);
  }

  scene.add(dressingGroup);
}

export function buildWorld(scene: THREE.Scene, windSway?: WindSwayController): readonly THREE.Mesh[] {
  collisionMeshes.length = 0;
  worldStreetlamps.length = 0;
  const pbr = getWorldPBRPalette();

  const innerMinX = WORLD_BOUNDS.minX - TERRAIN_INNER_MARGIN;
  const innerMaxX = WORLD_BOUNDS.maxX + TERRAIN_INNER_MARGIN;
  const innerMinZ = WORLD_BOUNDS.minZ - TERRAIN_INNER_MARGIN;
  const innerMaxZ = WORLD_BOUNDS.maxZ + TERRAIN_INNER_MARGIN;

  const terrainMaterial = makeGroundMaterial(TERRAIN_GRASS_COLOR, pbr.grass, 0.94);
  const terrain = createTerrainPatch(
    'world-terrain',
    innerMinX,
    innerMaxX,
    innerMinZ,
    innerMaxZ,
    64,
    48,
    terrainMaterial,
    6.5,
  );
  terrain.receiveShadow = true;
  scene.add(terrain);
  collisionMeshes.push(terrain);

  // Outer horizon skirt extending into midnight fog using identical height formula (zero void edges).
  const outerMinX = innerMinX - TERRAIN_SKIRT_SPAN;
  const outerMaxX = innerMaxX + TERRAIN_SKIRT_SPAN;
  const outerMinZ = innerMinZ - TERRAIN_SKIRT_SPAN;
  const outerMaxZ = innerMaxZ + TERRAIN_SKIRT_SPAN;
  const skirts = [
    createTerrainPatch('horizon-skirt-north', outerMinX, outerMaxX, outerMinZ, innerMinZ, 32, 12, terrainMaterial, 6.5),
    createTerrainPatch('horizon-skirt-south', outerMinX, outerMaxX, innerMaxZ, outerMaxZ, 32, 12, terrainMaterial, 6.5),
    createTerrainPatch('horizon-skirt-west', outerMinX, innerMinX, innerMinZ, innerMaxZ, 12, 24, terrainMaterial, 6.5),
    createTerrainPatch('horizon-skirt-east', innerMaxX, outerMaxX, innerMinZ, innerMaxZ, 12, 24, terrainMaterial, 6.5),
  ];
  for (const skirt of skirts) {
    skirt.receiveShadow = false;
    skirt.castShadow = false;
    scene.add(skirt);
  }

  createPerimeterWalls(scene);
  for (const road of WORLD_ROADS) scene.add(createRoad(road.id, road.width, road.points, pbr.dirt));
  for (const building of WORLD_BUILDINGS) scene.add(createBuilding(building, pbr));
  createForest(scene, pbr, windSway);
  createVillageBushes(scene, windSway);
  createVillageCables(scene, windSway);
  createVillageDressing(scene, pbr, windSway);
  return [...collisionMeshes];
}
