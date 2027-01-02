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
} from './AreaLayout';

import {
  createProceduralPBRMaps,
  type SurfaceMaps,
} from '../render/ProceduralTextures';
import type { WindSwayController } from '../render/WindSway';
import { computeCableSwayMask } from '../render/windSwayConfig';
import { worldFromLocal } from './AreaLayout';

const collisionMeshes: THREE.Mesh[] = [];

interface WorldPBRPalette {
  readonly concrete: SurfaceMaps;
  readonly wood: SurfaceMaps;
  readonly floor: SurfaceMaps;
  readonly rust: SurfaceMaps;
  readonly roofTile: SurfaceMaps;
  readonly roofMetal: SurfaceMaps;
}

export const TERRAIN_BASE_Y = -0.11;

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

function createRoad(roadId: string, width: number, points: readonly WorldPoint[]): THREE.Mesh {
  const vertices: number[] = [];
  const indices: number[] = [];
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
    vertices.push(
      start.x + offsetX, -0.025, start.z + offsetZ,
      start.x - offsetX, -0.025, start.z - offsetZ,
      end.x + offsetX, -0.025, end.z + offsetZ,
      end.x - offsetX, -0.025, end.z - offsetZ,
    );
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ color: 0x454239, roughness: 1, side: THREE.DoubleSide }),
  );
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
    const trunk = new THREE.Mesh(trunkGeometry, trunkMaterial);
    trunk.name = `forest-tree-${index}`;
    trunk.position.set(point.x, 1.02, point.z);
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
    canopy.position.set(point.x, 2.5, point.z);
    scene.add(canopy);
  }

  const towerLocation = WORLD_LANDMARKS.find((landmark) => landmark.id === 'forest-watchtower');
  if (!towerLocation) throw new Error('The forest watchtower must have a world location.');
  const tower = new THREE.Group();
  tower.name = 'forest-watchtower';
  tower.position.set(towerLocation.position.x, 0, towerLocation.position.z);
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
  campsite.position.set(campsiteLocation.position.x, 0, campsiteLocation.position.z);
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

export function buildWorld(scene: THREE.Scene, windSway?: WindSwayController): readonly THREE.Mesh[] {
  collisionMeshes.length = 0;
  const width = WORLD_BOUNDS.maxX - WORLD_BOUNDS.minX;
  const depth = WORLD_BOUNDS.maxZ - WORLD_BOUNDS.minZ;
  const terrainGeometry = new THREE.PlaneGeometry(width, depth, 48, 36);
  terrainGeometry.rotateX(-Math.PI / 2);
  const positions = terrainGeometry.getAttribute('position');
  for (let index = 0; index < positions.count; index += 1) {
    const x = positions.getX(index) + (WORLD_BOUNDS.minX + WORLD_BOUNDS.maxX) / 2;
    const z = positions.getZ(index) + (WORLD_BOUNDS.minZ + WORLD_BOUNDS.maxZ) / 2;
    positions.setY(index, getTerrainHeightAt(x, z));
  }
  positions.needsUpdate = true;
  terrainGeometry.computeVertexNormals();
  const terrain = new THREE.Mesh(
    terrainGeometry,
    new THREE.MeshStandardMaterial({ color: 0x424a3e, roughness: 1, metalness: 0 }),
  );
  terrain.name = 'world-terrain';
  terrain.receiveShadow = true;
  scene.add(terrain);
  collisionMeshes.push(terrain);

  const pbr = getWorldPBRPalette();
  for (const road of WORLD_ROADS) scene.add(createRoad(road.id, road.width, road.points));
  for (const building of WORLD_BUILDINGS) scene.add(createBuilding(building, pbr));
  createForest(scene, pbr, windSway);
  createVillageBushes(scene, windSway);
  createVillageCables(scene, windSway);
  return [...collisionMeshes];
}
