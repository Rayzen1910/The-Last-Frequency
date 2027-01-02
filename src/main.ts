import * as THREE from 'three';
import {
  BloomEffect,
  ChromaticAberrationEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { getQualityConfig, resolveRenderQuality } from './render/quality';
import { HorrorColorGradingEffect } from './render/HorrorColorGradingEffect';
import { getColorGradingConfig } from './render/colorGradingConfig';
import { FilmGrainEffect } from './render/FilmGrainEffect';
import { getFilmEffectProfile, resolveFilmEffectSettings } from './render/filmEffectConfig';
import { NightHeightFog } from './render/NightHeightFog';
import { GpuParticles } from './render/GpuParticles';
import { VolumetricFlashlightBeam } from './render/VolumetricFlashlightBeam';
import { createFlashlightCookieTexture } from './render/FlashlightCookie';
import { WindSwayController } from './render/WindSway';
import { ContactShadows } from './render/ContactShadows';
import {
  DEFAULT_CORNER_HEIGHT,
  DEFAULT_CORNER_WIDTH,
  DEFAULT_WALL_CREASE_DEPTH,
  type ContactShadowFootprint,
  type VerticalCornerAO,
  type WallCreaseAO,
} from './render/contactShadowConfig';
import type { SparkEmitterDef } from './render/particleConfig';
import type { SoundEvent } from './core/EventBus';
import { GameLoop } from './core/GameLoop';
import { PlayerController } from './player/PlayerController';
import { CameraController } from './player/CameraController';
import { FirstPersonHands } from './player/FirstPersonHands';
import { Slice, TARGET_FREQUENCY } from './gameplay/Slice';
import { STRINGS } from './i18n/strings';
import { AudioManager } from './audio/AudioManager';
import { IntroVoicePlayer } from './audio/IntroVoicePlayer';
import { SoundEventManager } from './audio/SoundEventManager';
import { isWithinHorizontalFieldOfView, ListenerBrain } from './ai/ListenerBrain';
import { NavigationGrid, type NavigationObstacle } from './ai/NavigationGrid';
import { Inventory } from './gameplay/Inventory';
import { DifficultyManager, HouseEscapePuzzle, isDifficultyMode, ObjectiveManager, type ObjectiveId } from './gameplay/Progression';
import { PlayerStats } from './gameplay/PlayerStats';
import { SaveGameManager, type EndingId, type GameArea } from './gameplay/SaveGame';
import { IndexedDBSaveAdapter } from './platform/SaveStorageAdapter';
import {
  AREA_LAYOUTS,
  WORLD_BOUNDS,
  WORLD_LAYOUT_VERSION,
  WORLD_LANDMARKS,
  areaAt,
  areaSpawn,
  legacyAreaAt,
  worldFromLegacy,
  worldToLocal,
} from './world/AreaLayout';
import { InteractionSystem } from './world/Interactable';
import { MapDiscovery } from './world/MapDiscovery';
import { DynamicAABBList } from './world/DynamicAABBList';
import { createListenerModel } from './render/ListenerModel';
import { loadExternalWorldAssets } from './render/WorldAssets';
import { buildWorld, getWorldStreetlamps, WORLD_BORDER_WALL_INSET } from './world/WorldBuilder';
import {
  createProceduralPBRMaps,
  type SurfaceMaps,
  type SurfaceType,
} from './render/ProceduralTextures';
import { WorldMapView, type WorldMapLabels } from './ui/WorldMap';
import type { WorldMapState } from './ui/MapGeometry';
import { ColdOpenSequence, computeBorderState } from './gameplay/ColdOpenAndBorder';
import { IntroDiorama, INTRO_DIORAMA_ORIGIN } from './world/IntroDiorama';

const queryParams = new URLSearchParams(location.search);
const language = queryParams.get('lang') === 'en' ? 'en' : 'id';
const debugMonster = queryParams.get('debugMonster') === '1';
const skipIntro = queryParams.get('skipIntro') === '1';
const unlockExit = queryParams.get('unlockExit') === '1';
const t = STRINGS[language];
type UiTextKey = {
  [Key in keyof typeof t]: typeof t[Key] extends string ? Key : never
}[keyof typeof t];
document.documentElement.lang = language;

function requiredElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (element === null) {
    throw new Error(`Required UI element not found: ${selector}`);
  }
  return element;
}

const el = (id: string) => requiredElement<HTMLElement>(`#${id}`);
const letterboxTop = el('letterboxTop');
const letterboxBottom = el('letterboxBottom');
const introSkip = requiredElement<HTMLButtonElement>('#introSkip');
const introCaption = el('introCaption');
const eyelidTop = el('eyelidTop');
const eyelidBottom = el('eyelidBottom');
const introFlash = el('introFlash');
const borderVignette = el('borderVignette');
const hudArea = el('hudArea');
const hudSafe = el('hudSafe');
const hudObjective = el('hudObjective');
const hudRadio = el('hudRadio');
const hudRadioValue = el('hudRadioValue');
const barHealth = el('barHealth');
const valHealth = el('valHealth');
const barStamina = el('barStamina');
const valStamina = el('valStamina');
const barStability = el('barStability');
const valStability = el('valStability');
const barBattery = el('barBattery');
const valBattery = el('valBattery');
const rulesModal = el('rulesModal');
const rulesAccept = requiredElement<HTMLButtonElement>('#rulesAccept');
introSkip.textContent = t.introSkip;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, getQualityConfig('medium').pixelRatioCap));
renderer.setSize(innerWidth, innerHeight);
const initialColorGrade = getColorGradingConfig('medium');
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = initialColorGrade.exposure;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x060a0e);
const nightFog = new NightHeightFog(scene, 'radio-station', getQualityConfig('medium').fogDensityScale);
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 100);
scene.add(camera);
const composer = new EffectComposer(renderer, { multisampling: 0 });
const bloom = new BloomEffect({ intensity: 0.22, luminanceThreshold: 1.15, mipmapBlur: true, levels: 4 });
const colorGrading = new HorrorColorGradingEffect('medium');
const toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
const initialFilmEffect = getFilmEffectProfile('medium');
const filmGrain = new FilmGrainEffect(initialFilmEffect.grainOpacity);
const vignette = new VignetteEffect({
  offset: initialFilmEffect.vignetteOffset,
  darkness: initialFilmEffect.vignetteDarkness,
});
const chromaticAberration = new ChromaticAberrationEffect({
  offset: new THREE.Vector2(0, 0),
  radialModulation: true,
  modulationOffset: 0.35,
});
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new EffectPass(camera, bloom, colorGrading, toneMapping, filmGrain, vignette, chromaticAberration));
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

const maxAnisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
const surfaces: Record<SurfaceType, SurfaceMaps> = {
  plaster: createProceduralPBRMaps('plaster', { seed: 7, maxAnisotropy }),
  concrete: createProceduralPBRMaps('concrete', { seed: 17, maxAnisotropy }),
  tile: createProceduralPBRMaps('tile', { seed: 31, maxAnisotropy }),
  wood: createProceduralPBRMaps('wood', { seed: 43, maxAnisotropy }),
  rust: createProceduralPBRMaps('rust', { seed: 59, maxAnisotropy }),
  grass: createProceduralPBRMaps('grass', { seed: 73, maxAnisotropy }),
  dirt: createProceduralPBRMaps('dirt', { seed: 89, maxAnisotropy }),
};
const windSway = new WindSwayController('radio-station');
const statics: THREE.Mesh[] = [...buildWorld(scene, windSway)];
// Load external decorative 3D assets asynchronously so startup and static BVH stay responsive.
loadExternalWorldAssets(scene);

const SURFACE_TILE_SIZE: Record<SurfaceType, number> = {
  plaster: 2.8,
  concrete: 3.0,
  tile: 2.0,
  wood: 1.8,
  rust: 1.6,
  grass: 6.5,
  dirt: 3.2,
};

function applyWorldTiledBoxUVs(geometry: THREE.BoxGeometry, w: number, h: number, d: number, surface: SurfaceType): void {
  const uv = geometry.getAttribute('uv');
  if (!(uv instanceof THREE.BufferAttribute)) return;
  // DataTexture repeat defaults to [2, 2], so divide by tileSize * 2 for exact world-meter tiling.
  const denom = SURFACE_TILE_SIZE[surface] * 2;
  const faceSpans: readonly (readonly [number, number])[] = [
    [d / denom, h / denom], // +X
    [d / denom, h / denom], // -X
    [w / denom, d / denom], // +Y
    [w / denom, d / denom], // -Y
    [w / denom, h / denom], // +Z
    [w / denom, h / denom], // -Z
  ];
  for (let face = 0; face < 6; face += 1) {
    const [su, sv] = faceSpans[face]!;
    const base = face * 4;
    for (let i = 0; i < 4; i += 1) {
      uv.setXY(base + i, uv.getX(base + i) * su, uv.getY(base + i) * sv);
    }
  }
  uv.needsUpdate = true;
}

function box(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: number,
  solid = true,
  surface: SurfaceType = 'plaster',
): THREE.Mesh {
  const maps = surfaces[surface];
  const material = new THREE.MeshStandardMaterial({
    color,
    map: maps.color,
    normalMap: maps.normal,
    normalScale: maps.normalScale,
    roughnessMap: maps.roughness,
    metalnessMap: maps.metalness,
    roughness: 1,
    metalness: 1,
  });
  const geometry = new THREE.BoxGeometry(w, h, d);
  applyWorldTiledBoxUVs(geometry, w, h, d, surface);
  const mesh = new THREE.Mesh(geometry, material);
  const area = legacyAreaAt(x);
  const layout = AREA_LAYOUTS.find((entry) => entry.id === area);
  if (!layout) throw new Error(`Missing area layout for ${area}`);
  const position = worldFromLegacy(area, x, z);
  mesh.position.set(position.x, y, position.z);
  mesh.rotation.y = layout.rotationY;
  mesh.receiveShadow = true;
  scene.add(mesh);
  if (solid) {
    statics.push(mesh);
  }
  return mesh;
}

box(20, 0.2, 32, 0, -0.1, 0, 0x9c9b8f, true, 'tile');
box(0.4, 3, 32, -10, 1.5, 0, 0x8d9186, true, 'plaster');
box(0.4, 3, 13, 10, 1.5, -9.5, 0x8d9186, true, 'plaster');
box(0.4, 3, 13, 10, 1.5, 9.5, 0x8d9186, true, 'plaster');
box(0.4, 0.65, 6, 10, 2.675, 0, 0x8d9186, true, 'plaster');
for (const z of [-16, 16]) box(20, 3, 0.4, 0, 1.5, z, 0x8d9186, true, 'plaster');
// Full enclosed ceiling overlapping walls so no sky gaps leak inside the starting station.
box(20.8, 0.22, 32.8, 0, 3.08, 0, 0x5c605a, false, 'concrete');
// Structural ceiling cross-beams and longitudinal girders.
for (const beamZ of [-12, -8, -4, 0, 4, 8, 12]) {
  box(19.6, 0.18, 0.28, 0, 2.88, beamZ, 0x3b403d, false, 'concrete');
}
for (const girderX of [-4.8, 4.8]) {
  box(0.22, 0.16, 31.6, girderX, 2.89, 0, 0x343836, false, 'rust');
}
for (const x of [-6, 6]) box(8, 3, 0.4, x, 1.5, 8, 0x8e7e68, true, 'plaster');
box(3, 2.2, 1, -4, 1.1, 0, 0x787368, true, 'concrete');
box(1, 2.2, 4, 4, 1.1, -5, 0x787368, true, 'concrete');

{
  const centerX = 96;
  box(26, 0.2, 32, centerX, -0.1, 0, 0x888d82, true, 'tile');
  for (const z of [-16, 16]) box(26, 3, 0.4, centerX, 1.5, z, 0x7d8578, true, 'plaster');
  for (const side of [-1, 1]) {
    const wallX = centerX + side * 13;
    box(0.4, 3, 13, wallX, 1.5, -9.5, 0x7d8578, true, 'plaster');
    box(0.4, 3, 13, wallX, 1.5, 9.5, 0x7d8578, true, 'plaster');
    box(0.4, 0.65, 6, wallX, 2.675, 0, 0x7d8578, true, 'plaster');
  }
  box(26.4, 0.14, 32.4, centerX, 3.05, 0, 0x5c635c, false, 'concrete');
}
const facilityDoor = box(2.2, 2.5, 0.12, 89, 1.25, -8, 0x6c776e, false, 'rust');
const exitDoor = box(0.18, 2.38, 6.0, 10, 1.19, 0, 0x4b3b2e, false, 'wood');
const exitDoorBar = box(0.24, 0.14, 2.4, 9.86, 1.12, 0, 0x2f3432, false, 'rust');
for (const [x, z] of [[102, -7], [109, 7]] as const) {
  box(2.2, 2.5, 0.12, x, 1.25, z, 0x6c776e, true, 'rust');
  box(0.12, 2.8, 3, x + 1.1, 1.4, z, 0x5d645d, true, 'concrete');
}
const hideSpot = box(1.2, 1.9, 0.75, -7, 0.95, 2, 0x8a7462, true, 'wood');

// Perimeter baseboards (split around East doorway) and upper ceiling trim.
box(0.12, 0.16, 31.2, -9.72, 0.08, 0, 0x5d5346, false, 'wood');
box(0.08, 0.08, 31.2, -9.74, 2.93, 0, 0x474c49, false, 'rust');
for (const sideZ of [-9.5, 9.5]) {
  box(0.12, 0.16, 12.8, 9.72, 0.08, sideZ, 0x5d5346, false, 'wood');
}
box(0.08, 0.08, 31.2, 9.74, 2.93, 0, 0x474c49, false, 'rust');
for (const z of [-15.72, 15.72]) {
  box(19.3, 0.16, 0.12, 0, 0.08, z, 0x5d5346, false, 'wood');
  box(19.3, 0.08, 0.08, 0, 2.93, z * 0.998, 0x474c49, false, 'rust');
}
// Interior divider wall baseboards (both faces) and framed safe-room doorway.
for (const x of [-6, 6]) {
  box(7.9, 0.16, 0.08, x, 0.08, 7.77, 0x5d5346, false, 'wood');
  box(7.9, 0.16, 0.08, x, 0.08, 8.23, 0x5d5346, false, 'wood');
}
for (const jambX of [-2.02, 2.02]) {
  box(0.18, 2.52, 0.56, jambX, 1.26, 8, 0x4d4338, false, 'wood');
}
box(4.24, 0.18, 0.58, 0, 2.52, 8, 0x4d4338, false, 'wood');
box(4.0, 0.44, 0.34, 0, 2.82, 8, 0x7a6e5d, false, 'plaster');
// Framed East main exit doorway.
for (const jambZ of [-3.02, 3.02]) {
  box(0.56, 2.42, 0.18, 10, 1.21, jambZ, 0x4b4238, false, 'wood');
}
box(0.58, 0.18, 6.26, 10, 2.38, 0, 0x4b4238, false, 'wood');
// Conduit piping near generator corner.
box(0.08, 0.08, 2.2, -8.8, 0.42, -4, 0x5e4f46, false, 'rust');
box(1.7, 0.07, 0.07, -8, 1.2, -5.05, 0x5e4f46, false, 'rust');
// Operator control desk, CRT monitor, controls, and stool dressing the 97.3 MHz station.
box(2.9, 0.08, 1.15, 7.35, 0.82, -12.0, 0x5f4e3d, false, 'wood');
for (const legX of [6.05, 8.65]) {
  for (const legZ of [-12.45, -11.55]) {
    box(0.08, 0.78, 0.08, legX, 0.39, legZ, 0x3a3f3d, false, 'rust');
  }
}
box(0.68, 0.52, 0.52, 6.65, 1.12, -12.05, 0x3d413e, false, 'concrete');
box(0.60, 0.42, 0.04, 6.65, 1.14, -11.78, 0x262a28, false, 'rust');
const crtScreen = box(0.52, 0.34, 0.02, 6.65, 1.14, -11.755, 0x4ca878, false, 'concrete');
if (crtScreen.material instanceof THREE.MeshStandardMaterial) {
  crtScreen.material.emissive.setHex(0x4ca878);
  crtScreen.material.emissiveIntensity = 0.65;
}
box(0.04, 0.04, 0.02, 6.86, 0.96, -11.75, 0xc4453a, false, 'rust');
box(0.03, 0.68, 0.03, 8.38, 1.44, -12.2, 0x2c302f, false, 'rust');
box(0.55, 0.07, 0.28, 7.95, 0.895, -11.68, 0x313634, false, 'rust');
for (const [bx, col] of [[7.76, 0xb84a3e], [7.90, 0xc8a858], [8.04, 0x5d8f75], [8.16, 0x737874]] as const) {
  box(0.07, 0.04, 0.07, bx, 0.94, -11.66, col, false, 'concrete');
}
box(0.32, 0.14, 0.24, 6.32, 0.93, -11.6, 0x51473b, false, 'wood');
box(0.46, 0.06, 0.46, 7.5, 0.56, -11.0, 0x534538, false, 'wood');
box(0.08, 0.54, 0.08, 7.5, 0.27, -11.0, 0x363b39, false, 'rust');
// Wall shelves with iron brackets and supply props.
for (const [sx, sz, sw, sd] of [
  [-9.52, -6.5, 0.44, 2.2],
  [-9.52, -1.8, 0.44, 2.0],
  [2.2, -15.52, 2.4, 0.44],
  [-4.2, 15.52, 2.2, 0.44],
] as const) {
  box(sw, 0.06, sd, sx, 1.45, sz, 0x5c4c3c, false, 'wood');
  box(sw * 0.9, 0.06, sd * 0.9, sx, 1.98, sz, 0x5c4c3c, false, 'wood');
  box(sw * 0.72, 0.26, sd * 0.35, sx, 1.61, sz, 0x6b6150, false, 'concrete');
}
// Grounded weathered wooden crates in non-blocking corners.
for (const [cx, cy, cz, cw, ch, cd] of [
  [-8.6, 0.35, 13.8, 0.7, 0.7, 0.7],
  [-8.15, 0.25, 13.05, 0.5, 0.5, 0.5],
  [-8.6, 0.92, 13.8, 0.48, 0.44, 0.48],
  [8.5, 0.35, 5.8, 0.72, 0.7, 0.72],
  [-8.6, 0.35, -6.2, 0.68, 0.7, 0.68],
  [8.7, 0.32, -8.4, 0.64, 0.64, 0.64],
] as const) {
  box(cw, ch, cd, cx, cy, cz, 0x6a5640, false, 'wood');
}
// Hanging ceiling-to-wall utility cables (TubeGeometry in dark insulated rubber).
const hangingCableMaterial = new THREE.MeshStandardMaterial({ color: 0x16191a, roughness: 0.9, metalness: 0.15 });
const addHangingCable = (from: readonly [number, number, number], mid: readonly [number, number, number], to: readonly [number, number, number]) => {
  const p0 = worldFromLegacy('radio-station', from[0], from[2]);
  const p1 = worldFromLegacy('radio-station', mid[0], mid[2]);
  const p2 = worldFromLegacy('radio-station', to[0], to[2]);
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(p0.x, from[1], p0.z),
    new THREE.Vector3(p1.x, mid[1], p1.z),
    new THREE.Vector3(p2.x, to[1], p2.z),
  );
  const cableMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.025, 5, false), hangingCableMaterial);
  cableMesh.castShadow = false;
  scene.add(cableMesh);
};
addHangingCable([-8.0, 2.9, -11.0], [-8.6, 1.9, -10.4], [-8.0, 0.96, -11.0]);
addHangingCable([-1.0, 2.92, -5.0], [3.6, 2.32, -8.4], [8.0, 1.15, -12.0]);
addHangingCable([6.6, 2.9, -15.5], [7.2, 2.15, -13.8], [7.8, 1.08, -12.2]);
addHangingCable([-9.6, 2.86, -2.5], [-5.3, 2.42, -3.7], [-1.0, 2.92, -5.0]);

const things = {
  note: box(0.6, 0.08, 0.6, 3, 0.18, 12, 0xd4bd6a, false, 'wood'),
  genset: box(1.4, 1, 0.9, -8, 0.5, -11, 0x6b2f27, true, 'rust'),
  radio: box(1, 1.1, 0.6, 8, 0.55, -12, 0x35524a, true, 'wood'),
};
const props = {
  exitLog: box(0.42, 0.05, 0.32, 8.5, 0.725, 5.8, 0xc8b98e, false, 'wood'),
  exitKey: box(0.36, 0.07, 0.14, -8.6, 0.735, -6.2, 0xd4b25e, false, 'rust'),
  cassette: box(0.5, 0.12, 0.32, 30, 0.16, 9, 0x463b2d, false, 'wood'),
  fuse: box(0.16, 0.3, 0.16, 39, 0.18, -11, 0xc8c0a3, false, 'concrete'),
  report: box(0.55, 0.06, 0.4, 28, 0.16, -2, 0xb7ad8a, false, 'wood'),
  archiveKey: box(0.32, 0.08, 0.12, 42, 0.18, 10, 0x92814e, false, 'rust'),
  battery: box(0.16, 0.38, 0.16, 65, 0.2, 11, 0x61776a, false, 'concrete'),
  panel: box(0.6, 0.8, 0.2, 90, 1.1, -7, 0x4f342b, false, 'rust'),
  facilityGenerator: box(2.2, 1.2, 1.2, 87, 0.6, 8, 0x524033, true, 'rust'),
  terminal: box(1.2, 1, 0.5, 100, 0.5, 1, 0x39463d, true, 'concrete'),
  exit: box(0.5, 0.8, 0.2, 106, 0.4, 11, 0x49372b, false, 'wood'),
  truth: box(0.5, 0.8, 0.2, 100, 0.4, -12, 0x39463d, false, 'concrete'),
  answer: box(0.5, 0.8, 0.2, 102, 0.4, 11, 0x49372b, false, 'rust'),
};

scene.add(new THREE.HemisphereLight(0x2d4154, 0x2a3326, 1.08));
scene.add(new THREE.AmbientLight(0x24313b, 0.3));
const moonlight = new THREE.DirectionalLight(0x6e8599, 0.48);
moonlight.position.set(-5, 8, 7);
moonlight.castShadow = true;
moonlight.shadow.mapSize.set(512, 512);
moonlight.shadow.camera.near = 0.5;
moonlight.shadow.camera.far = 40;
moonlight.shadow.camera.left = -18;
moonlight.shadow.camera.right = 18;
moonlight.shadow.camera.top = 18;
moonlight.shadow.camera.bottom = -18;
scene.add(moonlight);

const neon = new THREE.PointLight(0xa8cfc9, 12, 22, 1.8);
const neonPosition = worldFromLegacy('radio-station', -1, -5);
neon.position.set(neonPosition.x, 2.68, neonPosition.z);
const lamp = new THREE.PointLight(0xc8a858, 12, 13, 1.8);
const lampPosition = worldFromLegacy('radio-station', 0, 12);
lamp.position.set(lampPosition.x, 2.68, lampPosition.z);
const distantNeon = new THREE.PointLight(0x9abdb5, 10, 20, 1.8);
const facilityLightPosition = worldFromLegacy('facility', 95, 0);
distantNeon.position.set(facilityLightPosition.x, 2.68, facilityLightPosition.z);
// Amnesia-style warm tungsten practical lights contrasting cold teal-blue shadows in generator zones.
const gensetLight = new THREE.PointLight(0xc8a858, 13, 14, 1.8);
const gensetLightPos = worldFromLegacy('radio-station', -7.6, -10.4);
gensetLight.position.set(gensetLightPos.x, 2.55, gensetLightPos.z);
const facilityGensetLight = new THREE.PointLight(0xc8a858, 12, 15, 1.8);
const facilityGensetLightPos = worldFromLegacy('facility', 87, 8);
facilityGensetLight.position.set(facilityGensetLightPos.x, 2.55, facilityGensetLightPos.z);
// Voices of the Void-style localized amber practical glow anchoring the 97.3 MHz radio desk.
const radioDeskLight = new THREE.PointLight(0xd99b38, 6.5, 9, 1.9);
const radioDeskLightPos = worldFromLegacy('radio-station', 8, -11.55);
radioDeskLight.position.set(radioDeskLightPos.x, 1.65, radioDeskLightPos.z);
// Subtle amber glint cues for the starting house 2-step escape puzzle.
const exitLogLight = new THREE.PointLight(0xd99b38, 1.4, 3.8, 2.0);
const exitLogLightPos = worldFromLegacy('radio-station', 8.5, 5.8);
exitLogLight.position.set(exitLogLightPos.x, 1.15, exitLogLightPos.z);
const exitKeyLight = new THREE.PointLight(0xd9a845, 2.6, 5.0, 2.0);
const exitKeyLightPos = worldFromLegacy('radio-station', -8.6, -6.2);
exitKeyLight.position.set(exitKeyLightPos.x, 1.18, exitKeyLightPos.z);
// Subtle indoor bounce fill inside the starting house / Radio Station so corners and doorways stay readable.
const stationCoolFill = new THREE.PointLight(0x4c626e, 2.2, 18, 1.4);
const stationCoolFillPos = worldFromLegacy('radio-station', 0, 0);
stationCoolFill.position.set(stationCoolFillPos.x, 2.5, stationCoolFillPos.z);
const stationWarmFillEast = new THREE.PointLight(0xc8a858, 2.4, 10, 1.6);
const stationWarmFillEastPos = worldFromLegacy('radio-station', 5.5, 6.0);
stationWarmFillEast.position.set(stationWarmFillEastPos.x, 2.2, stationWarmFillEastPos.z);
const stationWarmFillWest = new THREE.PointLight(0xc8a858, 2.4, 10, 1.6);
const stationWarmFillWestPos = worldFromLegacy('radio-station', -5.5, 2.5);
stationWarmFillWest.position.set(stationWarmFillWestPos.x, 2.2, stationWarmFillWestPos.z);
scene.add(
  neon,
  lamp,
  distantNeon,
  gensetLight,
  facilityGensetLight,
  radioDeskLight,
  exitLogLight,
  exitKeyLight,
  stationCoolFill,
  stationWarmFillEast,
  stationWarmFillWest,
);

box(0.04, 0.14, 0.04, -7.8, 2.96, -10.8, 0x323736, false, 'rust');
box(0.32, 0.06, 0.32, -7.8, 2.92, -10.8, 0x2b302f, false, 'rust');
const gensetBulb = box(0.22, 0.08, 0.22, -7.8, 2.86, -10.8, 0xc8a858, false, 'rust');
if (gensetBulb.material instanceof THREE.MeshStandardMaterial) {
  gensetBulb.material.emissive.setHex(0xc8a858);
  gensetBulb.material.emissiveIntensity = 0.72;
}
const radioDialGlow = box(0.46, 0.14, 0.04, 8, 1.0, -11.68, 0xd99b38, false, 'wood');
if (radioDialGlow.material instanceof THREE.MeshStandardMaterial) {
  radioDialGlow.material.emissive.setHex(0xd99b38);
  radioDialGlow.material.emissiveIntensity = 0.75;
}
const radioGreenLed = box(0.08, 0.06, 0.04, 7.66, 1.0, -11.68, 0x57b878, false, 'wood');
if (radioGreenLed.material instanceof THREE.MeshStandardMaterial) {
  radioGreenLed.material.emissive.setHex(0x57b878);
  radioGreenLed.material.emissiveIntensity = 0.5;
}
const radioRedLed = box(0.08, 0.06, 0.04, 8.34, 1.0, -11.68, 0xc4453a, false, 'wood');
if (radioRedLed.material instanceof THREE.MeshStandardMaterial) {
  radioRedLed.material.emissive.setHex(0xc4453a);
  radioRedLed.material.emissiveIntensity = 0.55;
}

const tubeColor = new THREE.Color(0x9abdb5);
const neonTubeLegacyPositions = [[-1, -5], [-7.5, -10.6], [1, 3]] as const;
for (const [x, z] of neonTubeLegacyPositions) {
  // Ceiling-mounted reflector housing, vertical stems, end caps, and tube (no floating bars).
  for (const stemX of [-0.52, 0.52]) {
    box(0.08, 0.12, 0.08, x + stemX, 2.96, z, 0x2c3130, false, 'rust');
  }
  box(1.56, 0.07, 0.24, x, 2.92, z, 0x353b3a, false, 'rust');
  for (const capX of [-0.72, 0.72]) {
    box(0.06, 0.09, 0.18, x + capX, 2.885, z, 0x252a29, false, 'rust');
  }
  const tube = box(1.36, 0.045, 0.06, x, 2.865, z, 0x9abdb5, false, 'concrete');
  const tubeMaterial = tube.material;
  if (tubeMaterial instanceof THREE.MeshStandardMaterial) {
    tubeMaterial.emissive.copy(tubeColor);
    tubeMaterial.emissiveIntensity = 0.72;
  }
}
const sparkEmitters: SparkEmitterDef[] = [
  ...neonTubeLegacyPositions.map(([x, z]): SparkEmitterDef => {
    const pos = worldFromLegacy('radio-station', x, z);
    return { kind: 'neon', x: pos.x, y: 2.86, z: pos.z };
  }),
  { kind: 'neon', x: distantNeon.position.x, y: distantNeon.position.y + 0.08, z: distantNeon.position.z },
  { kind: 'generator', x: things.genset.position.x, y: things.genset.position.y + 0.52, z: things.genset.position.z },
  {
    kind: 'generator',
    x: props.facilityGenerator.position.x,
    y: props.facilityGenerator.position.y + 0.62,
    z: props.facilityGenerator.position.z,
  },
];
const gpuParticles = new GpuParticles(
  scene,
  'radio-station',
  'medium',
  sparkEmitters,
  Math.min(devicePixelRatio, getQualityConfig('medium').pixelRatioCap),
);
box(0.56, 0.06, 0.28, 0, 2.96, 12, 0x2e3331, false, 'rust');
const safeGlow = box(0.45, 0.08, 0.16, 0, 2.91, 12, 0xc8a858, false, 'wood');
if (safeGlow.material instanceof THREE.MeshStandardMaterial) {
  safeGlow.material.emissive.setHex(0xc8a858);
  safeGlow.material.emissiveIntensity = 0.48;
}

const aoFootprints: ContactShadowFootprint[] = [];
const aoWallCreases: WallCreaseAO[] = [];
const aoCorners: VerticalCornerAO[] = [];

const addFootprintAO = (
  w: number,
  h: number,
  d: number,
  legacyX: number,
  legacyZ: number,
): void => {
  const area = legacyAreaAt(legacyX);
  const layout = AREA_LAYOUTS.find((entry) => entry.id === area);
  if (!layout) return;
  const pos = worldFromLegacy(area, legacyX, legacyZ);
  aoFootprints.push({ x: pos.x, z: pos.z, width: w, depth: d, height: h, rotationY: layout.rotationY });
};

const addRoomAO = (area: GameArea, centerLegacyX: number, innerHalfW: number, innerHalfD: number): void => {
  const layout = AREA_LAYOUTS.find((entry) => entry.id === area);
  if (!layout) return;
  const creaseD = DEFAULT_WALL_CREASE_DEPTH;
  const pushCrease = (lx: number, lz: number, length: number, localRotY: number): void => {
    const pos = worldFromLegacy(area, centerLegacyX + lx, lz);
    aoWallCreases.push({
      x: pos.x,
      z: pos.z,
      length,
      depth: creaseD,
      rotationY: layout.rotationY + localRotY,
    });
  };
  pushCrease(0, -innerHalfD + creaseD / 2, innerHalfW * 2, Math.PI);
  pushCrease(0, innerHalfD - creaseD / 2, innerHalfW * 2, 0);
  pushCrease(-innerHalfW + creaseD / 2, 0, innerHalfD * 2, -Math.PI / 2);
  pushCrease(innerHalfW - creaseD / 2, 0, innerHalfD * 2, Math.PI / 2);

  const inset = 0.19;
  for (const [sx, sz, localRotY] of [
    [-1, -1, Math.PI / 4],
    [1, -1, -Math.PI / 4],
    [-1, 1, (3 * Math.PI) / 4],
    [1, 1, (-3 * Math.PI) / 4],
  ] as const) {
    const pos = worldFromLegacy(area, centerLegacyX + sx * (innerHalfW - inset), sz * (innerHalfD - inset));
    aoCorners.push({
      x: pos.x,
      z: pos.z,
      width: DEFAULT_CORNER_WIDTH,
      height: DEFAULT_CORNER_HEIGHT,
      rotationY: layout.rotationY + localRotY,
    });
  }
};

addRoomAO('radio-station', 0, 9.8, 15.8);
addRoomAO('facility', 96, 12.8, 15.8);

for (const [w, h, d, x, z] of [
  [8, 3, 0.4, -6, 8],
  [8, 3, 0.4, 6, 8],
  [3, 2.2, 1, -4, 0],
  [1, 2.2, 4, 4, -5],
  [1.2, 1.9, 0.75, -7, 2],
  [1.4, 1, 0.9, -8, -11],
  [1, 1.1, 0.6, 8, -12],
  [2.2, 1.2, 1.2, 87, 8],
  [1.2, 1, 0.5, 100, 1],
  [0.5, 0.8, 0.2, 106, 11],
  [0.5, 0.8, 0.2, 100, -12],
  [0.5, 0.8, 0.2, 102, 11],
  [2.2, 2.5, 0.12, 102, -7],
  [2.2, 2.5, 0.12, 109, 7],
  [0.12, 2.8, 3, 103.1, -7],
  [0.12, 2.8, 3, 110.1, 7],
] as const) {
  addFootprintAO(w, h, d, x, z);
}

const contactShadows = new ContactShadows(scene, aoFootprints, aoWallCreases, aoCorners, 'medium');

const listenerModel = createListenerModel();
const ghost = listenerModel.root;
scene.add(ghost);

const hands = new FirstPersonHands(camera);
const dynamicColliders = new DynamicAABBList();
const housePuzzle = new HouseEscapePuzzle();
let facilityDoorOpen = false;
function setFacilityDoorOpen(open: boolean): void {
  facilityDoorOpen = open;
  facilityDoor.visible = !open;
  dynamicColliders.remove('facilityDoor');
  if (!open) {
    dynamicColliders.add('facilityDoor', new THREE.Box3().setFromObject(facilityDoor));
  }
}
function setExitDoorOpen(open: boolean): void {
  exitDoor.visible = !open;
  exitDoorBar.visible = !open;
  dynamicColliders.remove('exitDoor');
  if (!open) {
    dynamicColliders.add('exitDoor', new THREE.Box3().setFromObject(exitDoor));
  }
}
setFacilityDoorOpen(false);
if (unlockExit) {
  housePuzzle.forceUnlock();
  props.exitKey.visible = false;
  exitKeyLight.visible = false;
}
setExitDoorOpen(housePuzzle.exitUnlocked);
const flashlight = new THREE.SpotLight(0xfff1d6, 95, 28, 0.48, 0.62, 1.25);
flashlight.map = createFlashlightCookieTexture();
const flashlightTarget = new THREE.Object3D();
flashlight.position.set(0, 0, -0.26);
flashlightTarget.position.set(0, 0, -8);
hands.flashlightMount.add(flashlight, flashlightTarget);
flashlight.target = flashlightTarget;
flashlight.visible = false;
const beam = new VolumetricFlashlightBeam('radio-station', 'medium');
hands.flashlightMount.add(beam.group);

const initialSpawn = areaSpawn('radio-station');
const player = new PlayerController({
  position: new THREE.Vector3(initialSpawn.x, initialSpawn.y, initialSpawn.z),
  yaw: initialSpawn.yaw,
  staticMeshes: statics,
  dynamicColliders,
});
player.object.visible = false;
scene.add(player.object);
nightFog.applyToScene(scene);
const view = new CameraController({
  camera,
  target: player.object,
  yaw: initialSpawn.yaw,
  baseFov: 75,
});

const subtitleSize = requiredElement<HTMLSelectElement>('#subtitleSize');
const cameraShake = requiredElement<HTMLInputElement>('#cameraShake');
const reduceMotionSetting = requiredElement<HTMLInputElement>('#reduceMotion');
const filmEffectsSetting = requiredElement<HTMLInputElement>('#filmEffects');
const mouseSensitivityInput = requiredElement<HTMLInputElement>('#mouseSensitivity');
const fieldOfViewInput = requiredElement<HTMLInputElement>('#fieldOfView');
const horrorIntensity = requiredElement<HTMLSelectElement>('#horrorIntensity');
const subtitleBackground = requiredElement<HTMLInputElement>('#subtitleBackground');
const contrastMode = requiredElement<HTMLSelectElement>('#contrastMode');
const difficultyMode = requiredElement<HTMLSelectElement>('#difficultyMode');
const graphicsPreset = requiredElement<HTMLSelectElement>('#graphicsPreset');
const languageSelect = requiredElement<HTMLSelectElement>('#language');
let mouseSensitivity = Number(mouseSensitivityInput.value);
const volumeInputs = {
  master: requiredElement<HTMLInputElement>('#masterVolume'),
  music: requiredElement<HTMLInputElement>('#musicVolume'),
  environment: requiredElement<HTMLInputElement>('#environmentVolume'),
  creature: requiredElement<HTMLInputElement>('#creatureVolume'),
  radio: requiredElement<HTMLInputElement>('#radioVolume'),
};
const prefersReducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
cameraShake.checked = !prefersReducedMotion.matches;
const syncCameraMotion = () => {
  const enabled = cameraShake.checked && !prefersReducedMotion.matches && !reduceMotionSetting.checked;
  view.setMovementSwayEnabled(enabled);
  hands.setMovementSwayEnabled(enabled);
};
syncCameraMotion();
prefersReducedMotion.addEventListener('change', (event) => {
  if (event.matches) {
    cameraShake.checked = false;
  }
  syncCameraMotion();
});
cameraShake.addEventListener('change', () => {
  syncCameraMotion();
});
reduceMotionSetting.addEventListener('change', () => {
  syncCameraMotion();
  persistPreferences();
});
subtitleSize.addEventListener('change', () => {
  const scale = subtitleSize.value === 'small' ? '0.88' : subtitleSize.value === 'large' ? '1.2' : '1';
  document.documentElement.style.setProperty('--subtitle-scale', scale);
});
horrorIntensity.addEventListener('change', () => {
  const scale = horrorIntensity.value === 'low' ? '0.7' : horrorIntensity.value === 'high' ? '1.25' : '1';
  horrorIntensity.dataset.visualScale = scale;
  introVoice.setHorrorIntensityScale(Number(scale));
});

el('settingsTitle').textContent = t.settings;
el('subtitleLabel').textContent = t.subtitleSize;
el('shakeLabel').textContent = t.cameraShake;
el('reduceMotionLabel').textContent = t.reduceMotion;
el('filmEffectsLabel').textContent = t.filmEffects;
el('mouseSensitivityLabel').textContent = t.mouseSensitivity;
el('fieldOfViewLabel').textContent = t.fieldOfView;
el('intensityLabel').textContent = t.horrorIntensity;
for (const [id, text] of [
  ['subtitleBackgroundLabel', t.subtitleBackground], ['contrastLabel', t.contrast],
  ['difficultyLabel', t.difficulty], ['graphicsLabel', t.graphics], ['languageLabel', t.language],
  ['masterVolumeLabel', t.masterVolume], ['musicVolumeLabel', t.musicVolume],
  ['environmentVolumeLabel', t.environmentVolume], ['creatureVolumeLabel', t.creatureVolume],
  ['radioVolumeLabel', t.radioVolume], ['fullscreenToggle', t.fullscreen],
] as const) {
  el(id).textContent = text;
}
languageSelect.value = language;
for (const option of contrastMode.options) {
  option.textContent = option.value === 'high' ? t.highContrast : t.standard;
}
for (const option of difficultyMode.options) {
  option.textContent = option.value === 'adaptive' ? t.adaptive
    : option.value === 'relaxed' ? t.relaxed
      : option.value === 'intense' ? t.intense : t.standard;
}
for (const option of graphicsPreset.options) {
  option.textContent = option.value === 'low' ? t.low : option.value === 'high' ? t.high : t.medium;
}
for (const option of subtitleSize.options) {
  option.textContent = option.value === 'small' ? t.small : option.value === 'large' ? t.large : t.regular;
}
for (const option of horrorIntensity.options) {
  option.textContent = option.value === 'low' ? t.low : option.value === 'high' ? t.high : t.standard;
}
for (const [id, text] of [
  ['menuSubtitle', t.menuSubtitle], ['newGame', t.newGame], ['continueGame', t.continueGame],
  ['pauseTitle', t.pauseTitle], ['resumeGame', t.resume], ['saveGame', t.save],
  ['openMapPause', t.mapOpen], ['closeWorldMap', t.mapClose],
  ['worldMapTitle', t.mapTitle], ['worldMapDescription', t.mapDescription],
  ['mapPlayerLabel', t.mapPlayer], ['mapObjectiveLabel', t.mapObjective],
  ['mapOptionalLabel', t.mapOptional], ['mapSafeLabel', t.mapSafeRoom],
  ['mapLockedLabel', t.mapLocked], ['mapRoadLabel', t.mapRoad],
  ['mapTrailLabel', t.mapTrail], ['mapLandmarkLabel', t.mapLandmark],
  ['mapBuildingLabel', t.mapBuilding],
  ['mapWaterLabel', t.mapWater], ['mapCanopyLabel', t.mapCanopy],
  ['mapRestrictedLabel', t.mapRestrictedRoute], ['mapJunctionLabel', t.mapJunction],
  ['mapUnknownLabel', t.mapUndiscovered], ['mapRegionsTitle', t.mapRegions],
  ['mapLocationsHeading', t.mapLandmarks],
  ['pauseSettings', t.pauseSettings],
  ['inventoryTitle', t.inventoryTitle], ['journalTitle', t.journalTitle], ['toMainMenu', t.mainMenu],
  ['credits', t.credits], ['exitGame', t.exit], ['endingTitle', t.endingTitle],
  ['endingNewGame', t.restart], ['endingMenu', t.mainMenu], ['settingsBack', t.settingsBack],
  ['hudSafe', t.hudSafeTag],
  ['keyHintMove', t.keyHintMove], ['keyHintRun', t.keyHintRun], ['keyHintCrouch', t.keyHintCrouch],
  ['keyHintDodge', t.keyHintDodge], ['keyHintInteract', t.keyHintInteract],
  ['keyHintLight', t.keyHintLight], ['keyHintMap', t.keyHintMap], ['keyHintPause', t.keyHintPause],
  ['rulesTitle', t.rulesTitle], ['rulesSubtitle', t.rulesSubtitle], ['rulesAccept', t.rulesCta],
] as const) {
  el(id).textContent = text;
}
{
  const rulesList = requiredElement<HTMLOListElement>('#rulesList');
  rulesList.replaceChildren();
  for (const rule of t.rulesItems) {
    const li = document.createElement('li');
    li.textContent = rule;
    rulesList.append(li);
  }
}
for (const closeButton of document.querySelectorAll<HTMLButtonElement>('.closePanel')) {
  closeButton.textContent = t.close;
}

const slice = new Slice();
const stats = new PlayerStats();
const inventory = new Inventory(12);
const objectives = new ObjectiveManager();
const difficulty = new DifficultyManager();
const saveManager = new SaveGameManager(new IndexedDBSaveAdapter());
filmEffectsSetting.addEventListener('change', () => {
  persistPreferences();
});
const audio = new AudioManager();
const introVoice = new IntroVoicePlayer(audio);
const settingsStorageKey = 'the-last-frequency-settings-v1';

function applyGraphicsPreset(value: unknown): void {
  const preset = resolveRenderQuality(typeof value === 'string' ? value : null);
  const config = getQualityConfig(preset);
  renderer.setPixelRatio(Math.min(devicePixelRatio, config.pixelRatioCap));
  renderer.shadowMap.enabled = config.shadowsEnabled;
  moonlight.shadow.mapSize.set(config.shadowMapSize, config.shadowMapSize);
  moonlight.shadow.needsUpdate = true;
  composer.multisampling = config.msaaSamples;
  bloom.intensity = config.bloomIntensity;
  const gradeConfig = getColorGradingConfig(preset);
  renderer.toneMappingExposure = gradeConfig.exposure;
  colorGrading.setConfig(gradeConfig);
  nightFog.setQualityScale(config.fogDensityScale);
  gpuParticles.setQuality(preset, Math.min(devicePixelRatio, config.pixelRatioCap));
  beam.setQuality(preset);
  contactShadows.setQuality(preset);
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  graphicsPreset.value = preset;
}

function persistPreferences(): void {
  const preferences = {
    subtitleSize: subtitleSize.value,
    cameraShake: cameraShake.checked,
    reduceMotion: reduceMotionSetting.checked,
    filmEffects: filmEffectsSetting.checked,
    mouseSensitivity,
    fieldOfView: Number(fieldOfViewInput.value),
    horrorIntensity: horrorIntensity.value,
    subtitleBackground: subtitleBackground.checked,
    contrast: contrastMode.value,
    difficulty: difficultyMode.value,
    graphics: graphicsPreset.value,
    volumes: Object.fromEntries(Object.entries(volumeInputs).map(([name, input]) => [name, Number(input.value)])),
  };
  try {
    localStorage.setItem(settingsStorageKey, JSON.stringify(preferences));
  } catch (error) {
    el('menuStatus').textContent = `Settings could not be saved: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function restorePreferences(): void {
  try {
    const raw = localStorage.getItem(settingsStorageKey);
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return;
    const stored = parsed as Record<string, unknown>;
    if (stored.subtitleSize === 'small' || stored.subtitleSize === 'regular' || stored.subtitleSize === 'large') {
      subtitleSize.value = stored.subtitleSize;
    }
    if (typeof stored.cameraShake === 'boolean') cameraShake.checked = stored.cameraShake;
    if (typeof stored.reduceMotion === 'boolean') reduceMotionSetting.checked = stored.reduceMotion;
    if (typeof stored.filmEffects === 'boolean') filmEffectsSetting.checked = stored.filmEffects;
    if (typeof stored.mouseSensitivity === 'number' && Number.isFinite(stored.mouseSensitivity)) {
      mouseSensitivity = Math.max(0.0005, Math.min(0.008, stored.mouseSensitivity));
      mouseSensitivityInput.value = String(mouseSensitivity);
    }
    if (typeof stored.fieldOfView === 'number' && Number.isFinite(stored.fieldOfView)) {
      fieldOfViewInput.value = String(Math.max(60, Math.min(95, stored.fieldOfView)));
    }
    if (stored.horrorIntensity === 'low' || stored.horrorIntensity === 'standard' || stored.horrorIntensity === 'high') {
      horrorIntensity.value = stored.horrorIntensity;
    }
    if (typeof stored.subtitleBackground === 'boolean') subtitleBackground.checked = stored.subtitleBackground;
    if (stored.contrast === 'standard' || stored.contrast === 'high') contrastMode.value = stored.contrast;
    if (isDifficultyMode(stored.difficulty)) difficultyMode.value = stored.difficulty;
    if (typeof stored.graphics === 'string') graphicsPreset.value = resolveRenderQuality(stored.graphics);
    if (typeof stored.volumes === 'object' && stored.volumes !== null && !Array.isArray(stored.volumes)) {
      const volumes = stored.volumes as Record<string, unknown>;
      for (const [name, input] of Object.entries(volumeInputs)) {
        const value = volumes[name];
        if (typeof value === 'number' && Number.isFinite(value)) input.value = String(Math.max(0, Math.min(1, value)));
      }
    }
  } catch (error) {
    el('menuStatus').textContent = `Settings could not be loaded: ${error instanceof Error ? error.message : String(error)}`;
  }
  applyGraphicsPreset(graphicsPreset.value);
  difficulty.mode = isDifficultyMode(difficultyMode.value) ? difficultyMode.value : 'adaptive';
  document.documentElement.dataset.contrast = contrastMode.value;
  el('msg').classList.toggle('transparent-background', !subtitleBackground.checked);
  document.documentElement.style.setProperty(
    '--subtitle-scale',
    subtitleSize.value === 'small' ? '0.88' : subtitleSize.value === 'large' ? '1.2' : '1',
  );
  horrorIntensity.dataset.visualScale = horrorIntensity.value === 'low' ? '0.7' : horrorIntensity.value === 'high' ? '1.25' : '1';
  introVoice.setHorrorIntensityScale(Number(horrorIntensity.dataset.visualScale));
  view.setFov(Number(fieldOfViewInput.value));
  syncCameraMotion();
  for (const [name, input] of Object.entries(volumeInputs)) {
    if (name === 'master') audio.setVolume('master', Number(input.value));
    else if (name === 'music' || name === 'environment' || name === 'creature' || name === 'radio') {
      audio.setVolume(name, Number(input.value));
    }
  }
}

restorePreferences();
mouseSensitivityInput.addEventListener('input', () => {
  mouseSensitivity = Number(mouseSensitivityInput.value);
});
mouseSensitivityInput.addEventListener('change', persistPreferences);
fieldOfViewInput.addEventListener('input', () => view.setFov(Number(fieldOfViewInput.value)));
fieldOfViewInput.addEventListener('change', persistPreferences);
cameraShake.addEventListener('change', persistPreferences);
subtitleSize.addEventListener('change', () => {
  document.documentElement.style.setProperty(
    '--subtitle-scale',
    subtitleSize.value === 'small' ? '0.88' : subtitleSize.value === 'large' ? '1.2' : '1',
  );
  persistPreferences();
});
horrorIntensity.addEventListener('change', persistPreferences);
subtitleBackground.addEventListener('change', () => {
  el('msg').classList.toggle('transparent-background', !subtitleBackground.checked);
  persistPreferences();
});
contrastMode.addEventListener('change', () => {
  document.documentElement.dataset.contrast = contrastMode.value;
  persistPreferences();
});
difficultyMode.addEventListener('change', () => {
  const selectedMode = difficultyMode.value;
  if (isDifficultyMode(selectedMode)) difficulty.mode = selectedMode;
  persistPreferences();
});
graphicsPreset.addEventListener('change', () => {
  applyGraphicsPreset(graphicsPreset.value);
  persistPreferences();
});
for (const [name, input] of Object.entries(volumeInputs)) {
  input.addEventListener('input', () => {
    if (name === 'master') audio.setVolume('master', Number(input.value));
    else if (name === 'music' || name === 'environment' || name === 'creature' || name === 'radio') {
      audio.setVolume(name, Number(input.value));
    }
  });
  input.addEventListener('change', persistPreferences);
}
languageSelect.addEventListener('change', () => {
  persistPreferences();
  const query = new URLSearchParams(location.search);
  query.set('lang', languageSelect.value);
  location.search = query.toString();
});
el('fullscreenToggle').addEventListener('click', () => {
  const action = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  void action.catch((error: unknown) => showMessage(`Fullscreen unavailable: ${error instanceof Error ? error.message : String(error)}`));
});
const soundEvents = new SoundEventManager();
let gameSeconds = 0;
scene.updateMatrixWorld(true);
const navigationObstacles: NavigationObstacle[] = statics.flatMap((mesh) => {
  const bounds = new THREE.Box3().setFromObject(mesh);
  if (bounds.min.y > 1 || bounds.max.y < 1) return [];
  return [{
    minX: bounds.min.x - 0.4,
    maxX: bounds.max.x + 0.4,
    minZ: bounds.min.z - 0.4,
    maxZ: bounds.max.z + 0.4,
  }];
});
const navigation = new NavigationGrid(
  { minX: WORLD_BOUNDS.minX + 1, maxX: WORLD_BOUNDS.maxX - 1, minZ: WORLD_BOUNDS.minZ + 1, maxZ: WORLD_BOUNDS.maxZ - 1 },
  1.25,
  navigationObstacles,
);
// Place The Listener on a readable exterior sightline outside the station's East doorway.
const listenerSpawn = worldFromLegacy('radio-station', 16, 0);
const listener = new ListenerBrain(
  { x: listenerSpawn.x, y: 0, z: listenerSpawn.z },
  [
    worldFromLegacy('radio-station', 15.5, -5.5),
    worldFromLegacy('radio-station', 17.5, 0),
    worldFromLegacy('radio-station', 15.5, 5.5),
  ].map((point) => ({ x: point.x, y: 0, z: point.z })),
  navigation,
);
const debugMonsterForward = new THREE.Vector3(
  -Math.sin(initialSpawn.yaw),
  0,
  -Math.cos(initialSpawn.yaw),
).normalize();
const debugMonsterPosition = new THREE.Vector3(
  initialSpawn.x + debugMonsterForward.x * 4.2,
  0,
  initialSpawn.z + debugMonsterForward.z * 4.2,
);
const debugMonsterFacing = debugMonsterForward.clone().negate();
if (debugMonster) {
  ghost.position.copy(debugMonsterPosition);
  ghost.rotation.y = Math.atan2(-debugMonsterFacing.x, -debugMonsterFacing.z);
  ghost.visible = true;
  ghost.updateMatrixWorld(true);
  console.info('[debugMonster] Preview enabled', {
    position: {
      x: Number(debugMonsterPosition.x.toFixed(3)),
      y: 0,
      z: Number(debugMonsterPosition.z.toFixed(3)),
    },
  });
}
const listenerFacing = new THREE.Vector3(0, 0, 1);
const listenerPreviousPosition = new THREE.Vector3();
const listenerEye = new THREE.Vector3();
const playerEye = new THREE.Vector3();
const sightVector = new THREE.Vector3();
const sightDirection = new THREE.Vector3();
const sightRay = new THREE.Raycaster();
const audioForward = new THREE.Vector3();
soundEvents.subscribe((event) => {
  listener.hear(event, gameSeconds);
  slice.hear(event);
});
const emit = (type: SoundEvent['type'], source: SoundEvent['source'], position: THREE.Vector3, radius: number) =>
  soundEvents.emit({ type, source, position: position.clone(), radius, intensity: 1 });

function beep(freq: number, volume = 0.04, duration = 0.08): void {
  audio.playTone(freq, 'radio', duration, volume);
}

const introWalkStart = worldFromLegacy('radio-station', 14.2, 0);
const introWalkMid = worldFromLegacy('radio-station', 10.0, 0);
const introWalkEnd = worldFromLegacy('radio-station', 5.6, 0);
let introStaticTimer = 0;
let introElapsed = 0;
let introForestTimer = 0;
let introPhoneDiedPlayed = false;
let introDiorama: IntroDiorama | null = null;
let borderStaticTimer = 0;
let borderWhisperTimer = 0;

function resetIntroOverlays(): void {
  introSkip.hidden = true;
  introCaption.style.opacity = '0';
  introCaption.textContent = '';
  introFlash.style.opacity = '0';
  letterboxTop.style.transform = 'translateY(-100%)';
  letterboxBottom.style.transform = 'translateY(100%)';
  eyelidTop.style.transform = 'translateY(-100%)';
  eyelidBottom.style.transform = 'translateY(100%)';
}

let rulesShown = false;

function showSurvivalRules(): void {
  rulesShown = true;
  gamePaused = true;
  document.exitPointerLock();
  document.body.dataset.playing = 'false';
  hands.setVisible(false);
  rulesModal.hidden = false;
  rulesAccept.focus();
}

function dismissSurvivalRules(): void {
  if (rulesModal.hidden) return;
  rulesModal.hidden = true;
  gamePaused = false;
  document.body.dataset.playing = 'true';
  hands.setVisible(true);
  showMessage(t.start, 6);
  void renderer.domElement.requestPointerLock();
}

rulesAccept.addEventListener('click', dismissSurvivalRules);

function finishColdOpenToGameplay(): void {
  introVoice.stopAll();
  resetIntroOverlays();
  if (introDiorama) {
    introDiorama.dispose();
    introDiorama = null;
  }
  player.teleport(new THREE.Vector3(initialSpawn.x, initialSpawn.y, initialSpawn.z), initialSpawn.yaw);
  view.setLook(initialSpawn.yaw, 0);
  if (!debugMonster) {
    ghost.position.set(listener.position.x, 0, listener.position.z);
    ghost.rotation.y = Math.atan2(-listenerFacing.x, -listenerFacing.z);
    ghost.visible = slice.gensetOn;
  }
  flashlight.visible = true;
  beam.setVisible(true);
  hands.setFlashlightEnabled(true);
  if (!skipIntro && !debugMonster && !rulesShown) {
    showSurvivalRules();
    return;
  }
  document.body.dataset.playing = 'true';
  hands.setVisible(true);
  showMessage(t.start, 8);
  void renderer.domElement.requestPointerLock();
}

const coldOpen = new ColdOpenSequence({
  storyLines: t.introLines,
  cryHelpLine: t.introCryHelp,
  wakeThought: t.introWakeThought,
  walkStart: { x: introWalkStart.x, y: 1.58, z: introWalkStart.z },
  walkMid: { x: introWalkMid.x, y: 1.6, z: introWalkMid.z },
  walkEnd: { x: introWalkEnd.x, y: 1.6, z: introWalkEnd.z },
  wakeSpawn: { x: initialSpawn.x, y: initialSpawn.y, z: initialSpawn.z },
  wakeYaw: initialSpawn.yaw,
  dioramaOrigin: INTRO_DIORAMA_ORIGIN,
  onPhaseChange: (phase) => {
    if (phase === 'car') {
      introSkip.hidden = false;
      introElapsed = 0;
      introStaticTimer = 0.65;
      audio.playRadioStatic(0.14, 1.4);
      introVoice.play('intro');
    } else if (phase === 'forestWalk') {
      introSkip.hidden = false;
      introForestTimer = 0;
      introPhoneDiedPlayed = false;
      introStaticTimer = 0.4;
      audio.playRadioStatic(0.24, 1.0);
      audio.playTone(940, 'radio', 0.08, 0.032);
    } else if (phase === 'approach') {
      introSkip.hidden = false;
      introStaticTimer = 0.6;
      audio.playRadioStatic(0.22, 1.0);
      introVoice.play('cry', { pan: 0.35 });
    } else if (phase === 'walkIn') {
      introSkip.hidden = false;
      introStaticTimer = 0.45;
      audio.playRadioStatic(0.45, 0.9);
      audio.playTone(290, 'creature', 0.45, 0.04, {
        x: INTRO_DIORAMA_ORIGIN.x + 1.65,
        y: 1.4,
        z: INTRO_DIORAMA_ORIGIN.z - 30.5,
      });
    } else if (phase === 'jumpscare') {
      introVoice.stopClip('cry');
      introCaption.style.opacity = '0';
      listenerModel.triggerAction('scream');
      listenerModel.triggerAction('attack');
      // Clamped horror stinger respecting mute/master volume.
      audio.playTone(110, 'creature', 0.65, 0.14);
      audio.playTone(620, 'creature', 0.45, 0.08);
      audio.playRadioStatic(0.95, 0.55);
    } else if (phase === 'drag') {
      introStaticTimer = 0.18;
      // Initial impact thud + muffled low ringing before dirt-drag scrapes.
      audio.playTone(58, 'player', 0.32, 0.11);
      audio.playTone(1320, 'player', 1.1, 0.022);
      introVoice.playDragScrape(0.48, 0.09);
    } else if (phase === 'wakeup') {
      introDiorama?.setVisible(false);
      audio.playTone(54, 'player', 0.28, 0.07);
      introVoice.play('wakeup');
    }
  },
  onComplete: () => {
    finishColdOpenToGameplay();
  },
});

introSkip.addEventListener('click', () => {
  introVoice.stopAll();
  coldOpen.skip();
});

let message: string = t.start;
let messageTimer = Number.POSITIVE_INFINITY;
let gameStarted = false;
let gamePaused = false;
let currentEnding: EndingId | null = null;
let discoveredClues: string[] = [];
let currentArea: GameArea = 'radio-station';
const mapDiscovery = new MapDiscovery();
let lowHealthSeconds = 0;
let failedEncounters = 0;
let lastDifficultyEvaluation = 0;
let batteryPickupPlaced = true;
let mapDiscoverySaveTimer = 0;
function showMessage(text: string, duration = 5): void {
  message = text;
  messageTimer = duration;
}

function completeObjective(id: ObjectiveId): void {
  objectives.complete(id);
}

const objectiveText: Readonly<Record<ObjectiveId, string>> = {
  'find-note': t.objectiveFindNote,
  'find-cassette': t.objectiveCassette,
  'restore-power': t.objectivePower,
  'tune-signal': t.objectiveTune,
  'reach-safe-room': t.objectiveSafe,
  'decode-echo': t.objectiveDecode,
};
const objectiveLandmarkIds: Readonly<Partial<Record<ObjectiveId, string>>> = {
  'find-note': 'station-workbench',
  'find-cassette': 'village-school',
  'restore-power': 'station-generator',
  'tune-signal': 'station-control',
  'reach-safe-room': 'station-safe-room',
  'decode-echo': 'facility-archive',
};
const mapDialog = requiredElement<HTMLDialogElement>('#worldMapDialog');
const mapNames = new Map<string, string>(Object.entries(t.landmarkNames));
function mapStructureName(id: string, fallback: string): string {
  if (id === 'station-radio-tower' || id === 'station-tower-base') return t.mapTower;
  if (id === 'station-generator-room') return t.mapGenerator;
  if (id === 'station-storage') return t.mapStorage;
  if (id === 'village-clinic') return t.mapClinic;
  if (id === 'school' || id === 'school-annex') return t.mapSchool;
  if (id === 'village-hall') return t.mapHall;
  if (id === 'shop' || id.startsWith('shop-row-')) return t.mapShop;
  if (id === 'village-well') return t.mapWell;
  if (id === 'research-outpost') return t.mapOutpost;
  if (id === 'forest-campsite-tent') return t.mapCampsite;
  if (id.startsWith('forest-clearing-')) return t.mapClearing;
  if (id.startsWith('forest-restricted-gate-')) return t.mapGate;
  if (id === 'facility-yard') return t.mapCourtyard;
  if (id.startsWith('facility-corridor-')) return t.mapCorridor;
  if (id === 'facility-generator-zone') return t.mapGenerator;
  if (id.endsWith('-zone') && id !== 'facility-archive-zone' && id !== 'facility-transmission-zone') {
    return t.mapRestrictedRoom;
  }
  if (id === 'radio-station-building' || id === 'underground-facility-footprint') return fallback;
  return fallback;
}

const mapLabels: WorldMapLabels = {
  areaName: (area) => area === 'radio-station' ? t.areaStation
    : area === 'village' ? t.areaVillage
      : area === 'forest' ? t.areaForest : t.areaFacility,
  landmarkName: (id, defaultName) => mapNames.get(id) ?? defaultName,
  structureName: mapStructureName,
  explored: t.mapExplored,
  undiscovered: t.mapUndiscovered,
  player: t.mapPlayer,
  objective: t.mapObjective,
  optional: t.mapOptional,
  safeRoom: t.mapSafeRoom,
  locked: t.mapLocked,
  landmark: t.mapLandmark,
  road: t.mapRoad,
  trail: t.mapTrail,
  building: t.mapBuilding,
  dragHint: t.mapDrag,
  zoomHint: t.mapZoom,
  noDiscoveries: t.mapNoDiscoveries,
  locationDetails: t.mapLocationDetails,
};
const mapView = new WorldMapView(
  mapDialog,
  requiredElement<SVGSVGElement>('#worldMapSvg'),
  requiredElement<HTMLUListElement>('#mapLandmarks'),
  requiredElement<HTMLUListElement>('#mapRegions'),
  el('mapLocationDetails'),
  el('mapInstructions'),
);
let flashlightBeforeHide = false;
let recoveryTimer = 0;

function isSafeRoom(): boolean {
  if (currentArea !== 'radio-station') return false;
  return worldToLocal('radio-station', player.position.x, player.position.z).z > 8;
}

function worldMapState(): WorldMapState {
  const objectiveId = objectives.current ? objectiveLandmarkIds[objectives.current] : undefined;
  const objective = WORLD_LANDMARKS.find((landmark) => landmark.id === objectiveId)?.position ?? null;
  return {
    player: { x: player.position.x, z: player.position.z },
    playerYaw: view.yaw,
    objective,
    discoveredAreas: mapDiscovery.discoveredAreas,
    discoveredLandmarks: mapDiscovery.discoveredLandmarks,
  };
}

function revealNearbyMapContent(): boolean {
  return mapDiscovery.discoverNearby(
    currentArea,
    { x: player.position.x, z: player.position.z },
  );
}
const interactables: {
  readonly id: string;
  readonly mesh: THREE.Mesh;
  readonly prompt: UiTextKey;
}[] = [
  { id: 'note', mesh: things.note, prompt: 'note' },
  { id: 'exitLog', mesh: props.exitLog, prompt: 'exitLog' },
  { id: 'exitKey', mesh: props.exitKey, prompt: 'exitKey' },
  { id: 'exitDoor', mesh: exitDoor, prompt: 'exitDoorLocked' },
  { id: 'genset', mesh: things.genset, prompt: 'genset' },
  { id: 'radio', mesh: things.radio, prompt: 'radio' },
  { id: 'cassette', mesh: props.cassette, prompt: 'cassette' },
  { id: 'fuse', mesh: props.fuse, prompt: 'fuse' },
  { id: 'report', mesh: props.report, prompt: 'report' },
  { id: 'archiveKey', mesh: props.archiveKey, prompt: 'archiveKey' },
  { id: 'battery', mesh: props.battery, prompt: 'batteryPickup' },
  { id: 'panel', mesh: props.panel, prompt: 'panel' },
  { id: 'terminal', mesh: props.terminal, prompt: 'terminal' },
  { id: 'facilityDoor', mesh: facilityDoor, prompt: 'facilityDoor' },
  { id: 'hideSpot', mesh: hideSpot, prompt: 'hideSpot' },
  { id: 'escape', mesh: props.exit, prompt: 'escape' },
  { id: 'truth', mesh: props.truth, prompt: 'truth' },
  { id: 'answer', mesh: props.answer, prompt: 'listenerEnding' },
];
const interactionSystem = new InteractionSystem();
const interactionRaycaster = new THREE.Raycaster();
const interactionOrigin = new THREE.Vector3();
const interactionDirection = new THREE.Vector3();
const interactionTargetDirection = new THREE.Vector3();
let nearestInteractable: (typeof interactables)[number] | undefined;
let interactionRefresh = 0;
const near = (refresh = false) => {
  if (!gameStarted || gamePaused || currentEnding !== null) return undefined;
  if (!refresh && interactionRefresh > 0) return nearestInteractable;
  interactionRefresh = 0.1;
  camera.getWorldPosition(interactionOrigin);
  view.getLookDirection(interactionDirection);
  const target = interactionSystem.nearestInView(
    interactionOrigin,
    interactionDirection,
    2.4,
    0.42,
  );
  if (!target) {
    nearestInteractable = undefined;
    return nearestInteractable;
  }
  const targetInteractable = interactables.find((entry) => entry.id === target.id);
  if (!targetInteractable) {
    nearestInteractable = undefined;
    return nearestInteractable;
  }
  interactionTargetDirection.set(
    target.position.x - interactionOrigin.x,
    target.position.y - interactionOrigin.y,
    target.position.z - interactionOrigin.z,
  );
  const targetDistance = interactionTargetDirection.length();
  if (targetDistance <= 1e-6) {
    nearestInteractable = undefined;
    return nearestInteractable;
  }
  interactionTargetDirection.multiplyScalar(1 / targetDistance);
  interactionRaycaster.set(interactionOrigin, interactionTargetDirection);
  interactionRaycaster.far = targetDistance;
  const blocker = interactionRaycaster.intersectObjects(statics, false)
    .find((hit) => hit.object !== targetInteractable.mesh);
  if (blocker && blocker.distance < targetDistance - 0.08) {
    nearestInteractable = undefined;
    return nearestInteractable;
  }
  const dynamicBlocker = dynamicColliders.raycast(
    interactionOrigin,
    interactionTargetDirection,
    targetDistance,
  );
  if (
    dynamicBlocker &&
    dynamicBlocker.id !== targetInteractable.id &&
    dynamicBlocker.distance < targetDistance - 0.08
  ) {
    nearestInteractable = undefined;
    return nearestInteractable;
  }
  nearestInteractable = interactables.find((entry) => entry.id === target.id);
  return nearestInteractable;
};

function persistSnapshot(slot: 'main' | 'autosave' = 'main'): Promise<void> {
  return saveManager.save({
    area: currentArea,
    player: {
      x: player.position.x, y: player.position.y, z: player.position.z, yaw: player.yaw,
      stats: stats.snapshot(),
    },
    inventory: inventory.snapshot(),
    completedObjectives: objectives.snapshot(),
    discoveredClues,
    worldState: {
      gensetOn: slice.gensetOn,
      frequency: slice.frequency,
      radioSignalSent: slice.won,
      batteryPickupPlaced,
      facilityDoorOpen,
      houseClueRead: housePuzzle.clueRead,
      houseHasKey: housePuzzle.hasKey,
      houseExitUnlocked: housePuzzle.exitUnlocked,
      ending: currentEnding ?? '',
      worldLayoutVersion: WORLD_LAYOUT_VERSION,
      ...mapDiscovery.toWorldState(),
    },
    storyChoices: currentEnding ? { ending: currentEnding } : {},
    ending: currentEnding,
  }, slot).then(() => undefined);
}

function revealClue(id: string, text: string): void {
  if (!discoveredClues.includes(id)) discoveredClues = [...discoveredClues, id];
  showMessage(text, 8);
  void persistSnapshot('autosave').catch((error: unknown) => {
    showMessage(`Save error: ${error instanceof Error ? error.message : String(error)}`);
  });
}

const chapterBanner = document.createElement('div');
chapterBanner.setAttribute('aria-live', 'polite');
chapterBanner.style.cssText = [
  'position:fixed',
  'top:18%',
  'left:50%',
  'transform:translateX(-50%)',
  'padding:8px 18px',
  'border:1px solid rgba(200,168,88,0.45)',
  'background:rgba(11,13,12,0.82)',
  'color:#e0d8bd',
  'font:600 13px/1.4 "Courier Prime",Courier,monospace',
  'letter-spacing:0.18em',
  'text-transform:uppercase',
  'pointer-events:none',
  'opacity:0',
  'transition:opacity 0.45s ease',
  'z-index:20',
].join(';');
document.body.append(chapterBanner);
const seenChapters = new Set<GameArea>();
let chapterBannerTimer = 0;
function showChapterBanner(area: GameArea): void {
  if (seenChapters.has(area)) return;
  seenChapters.add(area);
  const label = area === 'radio-station' ? t.chapterLabelStation
    : area === 'village' ? t.chapterLabelVillage
      : area === 'forest' ? t.chapterLabelForest : t.chapterLabelFacility;
  chapterBanner.textContent = label;
  chapterBanner.style.opacity = '1';
  chapterBannerTimer = 3.6;
  const loreByArea: Partial<Record<GameArea, readonly [string, string]>> = {
    'radio-station': ['tech-warning-2003', t.loreTechWarning],
    village: ['rumah-07-diary', t.loreRumah07Diary],
    forest: ['forest-mimic-log', t.loreForestMimicLog],
    facility: ['facility-confession', t.loreFacilityConfession],
  };
  const lore = loreByArea[area];
  if (lore && !discoveredClues.includes(lore[0])) {
    discoveredClues = [...discoveredClues, lore[0]];
  }
}

function hasEchoLoreNotes(): boolean {
  return discoveredClues.includes('echo-archive')
    || discoveredClues.includes('rumah-07-diary')
    || discoveredClues.includes('facility-confession');
}

function finishGame(ending: EndingId): void {
  currentEnding = ending;
  const endTitle = ending === 'escape' ? t.endingTitleEscape
    : ending === 'truth' ? t.endingTitleTruth : t.endingTitleListener;
  const endText = ending === 'escape' ? t.endingEscape : ending === 'truth' ? t.endingTruth : t.endingListener;
  el('endingTitle').textContent = endTitle;
  el('endingText').textContent = endText;
  const endingScreen = el('endingScreen');
  endingScreen.style.animation = prefersReducedMotion.matches || reduceMotionSetting.checked ? 'none' : '';
  endingScreen.hidden = false;
  gamePaused = true;
  hands.setVisible(false);
  document.body.dataset.playing = 'false';
  document.exitPointerLock();
  void persistSnapshot().catch((error: unknown) => {
    showMessage(`Save error: ${error instanceof Error ? error.message : String(error)}`);
  });
}

function applySave(save: NonNullable<Awaited<ReturnType<SaveGameManager['load']>>>): void {
  const oldWorldLayout = save.worldState.worldLayoutVersion !== WORLD_LAYOUT_VERSION;
  const savedPosition = oldWorldLayout
    ? worldFromLegacy(save.area, save.player.x, save.player.z)
    : { x: save.player.x, z: save.player.z };
  const savedAreaLayout = AREA_LAYOUTS.find((entry) => entry.id === save.area);
  if (!savedAreaLayout) throw new Error(`Unknown saved area: ${save.area}`);
  const savedYaw = save.player.yaw + (oldWorldLayout ? savedAreaLayout.rotationY : 0);
  player.teleport(new THREE.Vector3(savedPosition.x, save.player.y, savedPosition.z), savedYaw);
  view.setLook(savedYaw, view.pitch);
  stats.restore(save.player.stats);
  inventory.restore(save.inventory);
  objectives.restore(save.completedObjectives);
  discoveredClues = [...save.discoveredClues];
  slice.noteRead = inventory.has('station-note');
  slice.gensetOn = save.worldState.gensetOn === true;
  slice.frequency = typeof save.worldState.frequency === 'number' ? save.worldState.frequency : 88;
  slice.won = save.worldState.radioSignalSent === true;
  setFacilityDoorOpen(save.worldState.facilityDoorOpen === true);
  housePuzzle.restore({
    clueRead: save.worldState.houseClueRead === true || discoveredClues.includes('house-exit-log'),
    hasKey: save.worldState.houseHasKey === true,
    exitUnlocked: save.worldState.houseExitUnlocked === true || unlockExit,
  });
  setExitDoorOpen(housePuzzle.exitUnlocked);
  props.exitKey.visible = !housePuzzle.hasKey && !housePuzzle.exitUnlocked;
  exitKeyLight.visible = props.exitKey.visible;
  batteryPickupPlaced = save.worldState.batteryPickupPlaced !== false;
  things.note.visible = !inventory.has('station-note');
  props.cassette.visible = !inventory.has('tangled-cassette');
  props.fuse.visible = !inventory.has('circuit-fuse');
  props.archiveKey.visible = !inventory.has('facility-key');
  props.battery.visible = batteryPickupPlaced;
  props.report.visible = !discoveredClues.includes('village-report');
  currentEnding = save.ending;
  currentArea = areaAt(player.position.x, player.position.z);
  mapDiscovery.restore(save.worldState, currentArea);
}

async function beginGame(continueSaved: boolean): Promise<void> {
  if (continueSaved) {
    const saved = await saveManager.load();
    if (!saved) {
      showMessage(t.noSave);
      return;
    }
    try {
      applySave(saved);
    } catch (error) {
      throw new Error(`Saved game could not be restored: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  gameStarted = true;
  gamePaused = false;
  el('mainMenu').hidden = true;
  const audioUnlock = audio.unlock().catch(() => {
    // Allow intro playback to proceed silently if browser blocks autoplay.
  });
  if (continueSaved || skipIntro || debugMonster) {
    introVoice.stopAll();
    resetIntroOverlays();
    document.body.dataset.playing = 'true';
    hands.setVisible(true);
    flashlight.visible = true;
    beam.setVisible(true);
    hands.setFlashlightEnabled(true);
    showMessage(t.start, 8);
    void renderer.domElement.requestPointerLock();
    await audioUnlock;
    return;
  }
  await audioUnlock;
  introVoice.preload();
  document.body.dataset.playing = 'false';
  hands.setVisible(false);
  flashlight.visible = true;
  beam.setVisible(true);
  keys.clear();
  if (!introDiorama) {
    introDiorama = new IntroDiorama(scene);
  }
  coldOpen.start();
}

function setPaused(paused: boolean): void {
  gamePaused = paused;
  if (paused) nearestInteractable = undefined;
  document.body.dataset.playing = String(gameStarted && !paused);
  hands.setVisible(
    gameStarted &&
    !paused &&
    player.state !== 'HIDING' &&
    player.state !== 'DEAD',
  );
  el('pauseMenu').hidden = !paused;
  if (paused) document.exitPointerLock();
  else void renderer.domElement.requestPointerLock();
}

let pausedBeforeMap = false;
function toggleWorldMap(): void {
  if (!gameStarted || currentEnding !== null) return;
  if (mapDialog.open) {
    mapView.hide();
    return;
  }
  pausedBeforeMap = gamePaused;
  if (!gamePaused) setPaused(true);
  mapView.show(worldMapState(), mapLabels);
}

mapDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  mapView.hide();
});
mapDialog.addEventListener('close', () => {
  if (gameStarted && currentEnding === null) setPaused(pausedBeforeMap);
});
el('closeWorldMap').addEventListener('click', () => mapView.hide());
el('openMapPause').addEventListener('click', toggleWorldMap);

const keys = new Set<string>();
addEventListener('keyup', (event) => keys.delete(event.code));
addEventListener('blur', () => keys.clear());
function renderInventory(): void {
  const list = requiredElement<HTMLUListElement>('#inventoryItems');
  list.replaceChildren();
  for (const entry of inventory.list()) {
    const item = document.createElement('li');
    item.textContent = `${entry.item.name} ×${entry.quantity} — ${entry.item.description}`;
    list.append(item);
  }
  if (list.childElementCount === 0) {
    const empty = document.createElement('li');
    empty.textContent = '—';
    list.append(empty);
  }
}

function renderJournal(): void {
  el('journalObjective').textContent = !housePuzzle.exitUnlocked
    ? (!housePuzzle.clueRead && !housePuzzle.hasKey
        ? t.objectiveExitClue
        : !housePuzzle.hasKey
          ? t.objectiveExitKey
          : t.objectiveExitUnlock)
    : objectives.current ? objectiveText[objectives.current] : t.won;
  const list = requiredElement<HTMLUListElement>('#journalClues');
  list.replaceChildren();
  const clueTexts: Readonly<Record<string, string>> = {
    'house-exit-log': t.exitLogText,
    'village-report': t.clueReport,
    'echo-archive': t.clueArchive,
    'last-transmission': t.clueTransmission,
    'tech-warning-2003': t.loreTechWarning,
    'rumah-07-diary': t.loreRumah07Diary,
    'forest-mimic-log': t.loreForestMimicLog,
    'facility-confession': t.loreFacilityConfession,
  };
  for (const id of discoveredClues) {
    const clue = document.createElement('li');
    clue.textContent = clueTexts[id] ?? id;
    list.append(clue);
  }
}

function recordCollectionObjective(): void {
  if (inventory.has('tangled-cassette') && inventory.has('circuit-fuse')) {
    completeObjective('find-cassette');
  }
}

function interactWith(id: string): void {
  if (id === 'exitLog') {
    housePuzzle.readClue();
    revealClue('house-exit-log', t.exitLogText);
    return;
  }
  if (id === 'exitKey' && !housePuzzle.hasKey) {
    housePuzzle.takeKey();
    props.exitKey.visible = false;
    exitKeyLight.visible = false;
    audio.playTone(760, 'player', 0.09, 0.045);
    showMessage(t.exitKeyFound, 6);
    void persistSnapshot('autosave').catch((error: unknown) => {
      showMessage(`Save error: ${error instanceof Error ? error.message : String(error)}`);
    });
    return;
  }
  if (id === 'exitDoor') {
    if (!housePuzzle.exitUnlocked) {
      if (!housePuzzle.tryUnlock()) {
        audio.playTone(135, 'player', 0.12, 0.04);
        showMessage(housePuzzle.clueRead ? t.exitDoorNeedKey : t.exitDoorNeedClue, 6);
        return;
      }
      setExitDoorOpen(true);
      // Subtle latch click + low wood creak on unbolt.
      audio.playTone(520, 'player', 0.08, 0.05);
      audio.playTone(118, 'environment', 0.42, 0.06);
      emit('door', 'player', exitDoor.position, 18);
      showMessage(t.exitDoorOpened, 8);
      void persistSnapshot('autosave').catch((error: unknown) => {
        showMessage(`Save error: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
    return;
  }
  if (id === 'facilityDoor') {
    if (!facilityDoorOpen) {
      if (!inventory.has('facility-key')) {
        showMessage(t.needArchiveKey);
        return;
      }
      setFacilityDoorOpen(true);
      emit('door', 'environment', facilityDoor.position, 28);
      showMessage(t.doorOpened);
      void persistSnapshot().catch((error: unknown) => {
        showMessage(`Save error: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
    return;
  }
  if (id === 'hideSpot') {
    if (player.state === 'HIDING') {
      player.setState('IDLE');
      hands.setVisible(true);
      flashlight.visible = flashlightBeforeHide;
      beam.setVisible(flashlight.visible);
      hands.setFlashlightEnabled(flashlight.visible);
      showMessage(t.hideExited);
    } else if (player.setState('HIDING')) {
      flashlightBeforeHide = flashlight.visible;
      flashlight.visible = false;
      beam.setVisible(false);
      hands.setFlashlightEnabled(false);
      hands.setVisible(false);
      showMessage(t.hideEntered);
    } else {
      showMessage(t.hideNeedStop);
    }
    return;
  }
  if (id === 'note' && !inventory.has('station-note')) {
    if (!inventory.add('station-note')) {
      showMessage(t.inventoryFull);
      return;
    }
    slice.noteRead = true;
    things.note.visible = false;
    completeObjective('find-note');
    showMessage(t.noteText, 7);
    return;
  }
  if (id === 'cassette' && !inventory.has('tangled-cassette')) {
    if (!inventory.add('tangled-cassette')) {
      showMessage(t.inventoryFull);
      return;
    }
    props.cassette.visible = false;
    recordCollectionObjective();
    showMessage(t.tapeFound);
    return;
  }
  if (id === 'fuse' && !inventory.has('circuit-fuse')) {
    if (!inventory.add('circuit-fuse')) {
      showMessage(t.inventoryFull);
      return;
    }
    props.fuse.visible = false;
    recordCollectionObjective();
    showMessage(t.fuseFound);
    return;
  }
  if (id === 'report') {
    props.report.visible = false;
    revealClue('village-report', t.clueReport);
    return;
  }
  if (id === 'archiveKey' && !inventory.has('facility-key')) {
    if (!inventory.add('facility-key')) {
      showMessage(t.inventoryFull);
      return;
    }
    props.archiveKey.visible = false;
    showMessage(t.keyFound);
    return;
  }
  if (id === 'battery' && batteryPickupPlaced) {
    if (!inventory.add('battery-cell')) {
      showMessage(t.inventoryFull);
      return;
    }
    batteryPickupPlaced = false;
    props.battery.visible = false;
    stats.rechargeFlashlight(35);
    showMessage(t.batteryPickup.replace(/^E:\s*/, ''));
    return;
  }
  if (id === 'genset' || id === 'panel') {
    if (!inventory.has('circuit-fuse')) {
      showMessage(t.needFuse);
    } else if (!slice.gensetOn) {
      slice.gensetOn = true;
      completeObjective('restore-power');
      emit('generator', 'environment', things.genset.position, 48);
      showMessage(t.powerRestored);
      void persistSnapshot('autosave').catch((error: unknown) => {
        showMessage(`Save error: ${error instanceof Error ? error.message : String(error)}`);
      });
    } else {
      showMessage(t.powerRestored);
    }
    return;
  }
  if (id === 'radio') {
    if (!slice.noteRead) {
      showMessage(t.radioNeedNote);
    } else if (!slice.gensetOn) {
      showMessage(t.radioNeedPower);
    } else if (slice.frequency !== TARGET_FREQUENCY) {
      showMessage(t.radioWrongFrequency);
      audio.playRadioStatic(1);
    } else if (slice.useRadio()) {
      completeObjective('tune-signal');
      showMessage(t.won, 8);
      void persistSnapshot('autosave').catch((error: unknown) => {
        showMessage(`Save error: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
    return;
  }
  if (id === 'terminal') {
    if (!inventory.has('tangled-cassette')) {
      showMessage(t.needCassette);
    } else if (!slice.won || !objectives.isComplete('reach-safe-room')) {
      showMessage(t.objectiveSafe);
    } else {
      completeObjective('decode-echo');
      revealClue('echo-archive', t.clueArchive);
    }
    return;
  }
  if (id === 'escape' || id === 'truth' || id === 'answer') {
    if (!objectives.isComplete('decode-echo')) {
      showMessage(t.objectiveDecode);
      return;
    }
    if (stats.stability <= 34) {
      finishGame('listener');
      return;
    }
    if (id === 'truth' && hasEchoLoreNotes()) {
      finishGame('truth');
      return;
    }
    finishGame(id === 'escape' ? 'escape' : id === 'truth' ? 'truth' : 'listener');
  }
}

for (const entry of interactables) {
  interactionSystem.register({
    id: entry.id,
    position: entry.mesh.position,
    radius: entry.id === 'exitDoor' ? 2.8 : entry.id === 'exitLog' || entry.id === 'exitKey' ? 2.2 : 1.8,
    canInteract: () => entry.mesh.visible,
    interact: () => {
      interactWith(entry.id);
      return true;
    },
    getPrompt: () => String(t[entry.prompt]),
  });
}

el('newGame').addEventListener('click', () => {
  void beginGame(false).catch((error: unknown) => {
    el('menuStatus').textContent = error instanceof Error ? error.message : String(error);
  });
});
el('continueGame').addEventListener('click', () => {
  void beginGame(true).catch((error: unknown) => {
    el('menuStatus').textContent = error instanceof Error ? error.message : String(error);
  });
});
el('resumeGame').addEventListener('click', () => setPaused(false));
el('saveGame').addEventListener('click', () => {
  if (!isSafeRoom()) {
    showMessage(t.saveNotSafe);
    return;
  }
  void persistSnapshot().then(() => showMessage(t.safeSaved)).catch((error: unknown) => {
    showMessage(`Save error: ${error instanceof Error ? error.message : String(error)}`);
  });
});
el('showInventory').addEventListener('click', () => {
  renderInventory();
  el('inventoryPanel').hidden = false;
});
el('showJournal').addEventListener('click', () => {
  renderJournal();
  el('journalPanel').hidden = false;
});
el('toMainMenu').addEventListener('click', () => {
  document.exitPointerLock();
  gameStarted = false;
  gamePaused = true;
  el('pauseMenu').hidden = true;
  el('mainMenu').hidden = false;
});
el('exitGame').addEventListener('click', () => {
  document.exitPointerLock();
  el('menuStatus').textContent = t.exitHint;
});
el('credits').addEventListener('click', () => {
  el('menuStatus').textContent = t.creditsText;
});
el('pauseSettings').addEventListener('click', () => {
  el('pauseMenu').hidden = true;
  requiredElement<HTMLDetailsElement>('#settings').open = true;
});
el('openSettings').addEventListener('click', () => {
  el('mainMenu').hidden = true;
  requiredElement<HTMLDetailsElement>('#settings').open = true;
});
el('settingsBack').addEventListener('click', () => {
  requiredElement<HTMLDetailsElement>('#settings').open = false;
  if (!gameStarted) el('mainMenu').hidden = false;
  else if (gamePaused) el('pauseMenu').hidden = false;
});
el('endingNewGame').addEventListener('click', () => location.reload());
el('endingMenu').addEventListener('click', () => location.reload());
for (const closeButton of document.querySelectorAll<HTMLButtonElement>('.closePanel')) {
  closeButton.addEventListener('click', () => {
    closeButton.closest('.panel')?.setAttribute('hidden', '');
  });
}
void saveManager.load().then((save) => {
  requiredElement<HTMLButtonElement>('#continueGame').disabled = save === null;
}).catch((error: unknown) => {
  el('menuStatus').textContent = `Save storage unavailable: ${error instanceof Error ? error.message : String(error)}`;
});

addEventListener('keydown', (event) => {
  if (!rulesModal.hidden) {
    if ((event.code === 'Enter' || event.code === 'Space' || event.code === 'Escape') && !event.repeat) {
      event.preventDefault();
      dismissSurvivalRules();
    }
    return;
  }
  if (event.target instanceof HTMLElement && event.target.closest('#settings') !== null) {
    return;
  }
  if (coldOpen.isActive) {
    if ((event.code === 'Escape' || event.code === 'Space') && !event.repeat) {
      event.preventDefault();
      introVoice.stopAll();
      coldOpen.skip();
      return;
    }
    introVoice.handleUserGesture();
    return;
  }
  if (event.code === 'Escape' && mapDialog.open) {
    event.preventDefault();
    mapView.hide();
    return;
  }
  if (event.code === 'Escape') {
    if (gameStarted && currentEnding === null) setPaused(!gamePaused);
    return;
  }
  if (event.code === 'KeyM' && !event.repeat) {
    toggleWorldMap();
    return;
  }
  if (mapDialog.open) return;
  if (!gameStarted || gamePaused || currentEnding !== null) return;
  if (player.state === 'DEAD' || player.state === 'STUNNED') return;
  if (event.code === 'Tab') {
    event.preventDefault();
    renderInventory();
    el('inventoryPanel').hidden = !el('inventoryPanel').hidden;
    return;
  }
  if (event.code === 'KeyJ') {
    renderJournal();
    el('journalPanel').hidden = !el('journalPanel').hidden;
    return;
  }
  if (event.code === 'KeyF' && !event.repeat) {
    if (player.state === 'HIDING') return;
    flashlight.visible = !flashlight.visible;
    beam.setVisible(flashlight.visible);
    hands.setFlashlightEnabled(flashlight.visible);
    hands.playAction('toggle');
    return;
  }
  if (event.code === 'Space' && !event.repeat) {
    event.preventDefault();
    if (player.canJump && stats.spendStamina(10) && player.jump()) {
      emit('footstep', 'player', player.position, 6);
    }
    return;
  }
  keys.add(event.code);
  if (event.code === 'KeyQ' && near(true)?.id === 'radio') {
    slice.tune(-0.1);
    hands.playAction('inspect');
    beep(340, 0.02);
  }
  if (event.code === 'KeyR') {
    if (near(true)?.id === 'radio') {
      slice.tune(0.1);
      hands.playAction('inspect');
      beep(440, 0.02);
    } else if (inventory.has('battery-cell') && stats.flashlightBattery < 55) {
      inventory.remove('battery-cell');
      stats.rechargeFlashlight(55);
      showMessage(t.batteryPickup.replace(/^E:\s*/, ''));
    }
  }
  if (event.code !== 'KeyE' || event.repeat) {
    return;
  }
  if (player.state === 'HIDING') {
    interactWith('hideSpot');
    hands.playAction('interact');
    return;
  }
  const id = near(true);
  if (id && interactionSystem.interact(id.id)) {
    hands.playAction(id.id === 'note' || id.id === 'report' || id.id === 'terminal' ? 'inspect' : 'interact');
  }
});

renderer.domElement.addEventListener('click', () => {
  if (coldOpen.isActive) {
    introVoice.handleUserGesture();
    return;
  }
  if (gameStarted && !gamePaused && !coldOpen.isActive) void renderer.domElement.requestPointerLock();
  if (message === t.start && gameStarted && !coldOpen.isActive) {
    message = '';
    messageTimer = Number.POSITIVE_INFINITY;
  }
});
addEventListener('mousemove', (event) => {
  if (document.pointerLockElement === renderer.domElement && gameStarted && !gamePaused && !coldOpen.isActive) {
    view.rotateLook(-event.movementX * mouseSensitivity, -event.movementY * mouseSensitivity);
  }
});
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== renderer.domElement) keys.clear();
});

const key = (code: string) => (keys.has(code) ? 1 : 0);
let noise = 0;
let clock = 0;
let interferenceTimer = 0;
let interferencePulse = 0;
let dangerLevel = 0;
const flashlightWorldPos = new THREE.Vector3();
const flashlightWorldTarget = new THREE.Vector3();
const flashlightWorldDir = new THREE.Vector3(0, 0, -1);
const loop = new GameLoop({
  update: (dt) => {
    if (!gameStarted || gamePaused || currentEnding !== null) {
      return;
    }
    if (coldOpen.isActive) {
      introElapsed += dt;
      coldOpen.update(dt);
      if (coldOpen.currentPhase === 'car') {
        introStaticTimer -= dt;
        if (introStaticTimer <= 0) {
          introStaticTimer = 0.625;
          // Subtle rain/fog bed + soft car hazard relay tick.
          audio.playTone(170, 'environment', 0.03, 0.018);
          audio.playRadioStatic(0.1, 0.45);
        }
      } else if (coldOpen.currentPhase === 'forestWalk') {
        introForestTimer += dt;
        introStaticTimer -= dt;
        if (introStaticTimer <= 0) {
          introStaticTimer = 0.92;
          audio.playRadioStatic(0.22, 0.55);
          audio.playTone(940, 'radio', 0.06, 0.026);
        }
        if (!introPhoneDiedPlayed && introForestTimer >= 3.25) {
          introPhoneDiedPlayed = true;
          audio.playTone(520, 'radio', 0.14, 0.035);
          audio.playTone(260, 'radio', 0.28, 0.028);
        }
      } else if (coldOpen.currentPhase === 'approach') {
        introStaticTimer -= dt;
        if (introStaticTimer <= 0) {
          introStaticTimer = 2.0;
          audio.playRadioStatic(0.18, 0.7);
        }
      } else if (coldOpen.currentPhase === 'walkIn') {
        introStaticTimer -= dt;
        if (introStaticTimer <= 0) {
          introStaticTimer = 1.05;
          audio.playRadioStatic(0.28, 0.55);
          // Subtle GSM interference pulse near the lure tree.
          audio.playTone(940, 'radio', 0.06, 0.022);
        }
      } else if (coldOpen.currentPhase === 'drag') {
        introStaticTimer -= dt;
        if (introStaticTimer <= 0) {
          introStaticTimer = 0.68;
          // Rhythmic dirt-scrape + muffled heavy breath pulse while dragged.
          introVoice.playDragScrape(0.42, 0.085);
          audio.playTone(62, 'player', 0.22, 0.065);
        }
      }
      return;
    }
    gameSeconds += dt;
    if (recoveryTimer > 0) {
      recoveryTimer = Math.max(0, recoveryTimer - dt);
      if (recoveryTimer === 0 && player.state === 'DEAD') {
        stats.restore({ ...stats.snapshot(), health: 55, stability: Math.min(60, stats.stability) });
        const safeSpawn = areaSpawn('radio-station');
        player.teleport(new THREE.Vector3(safeSpawn.x, safeSpawn.y, safeSpawn.z), safeSpawn.yaw);
        view.setLook(safeSpawn.yaw, 0);
        player.stateMachine.reset('STUNNED');
        recoveryTimer = 1.1;
        currentArea = 'radio-station';
        objectives.complete('reach-safe-room');
      } else if (recoveryTimer === 0 && player.state === 'STUNNED') {
        player.setState('IDLE');
        hands.setVisible(true);
        showMessage(t.caught, 6);
      }
    }
    interactionRefresh = Math.max(0, interactionRefresh - dt);
    player.update(dt, {
      forward: key('KeyW') - key('KeyS'),
      strafe: key('KeyD') - key('KeyA'),
      sprint: keys.has('ShiftLeft') && stats.stamina > 0,
      crouch: keys.has('KeyC') || keys.has('ControlLeft'),
      interact: false,
    }, view.yaw);
    currentArea = areaAt(player.position.x, player.position.z);
    if (!seenChapters.has(currentArea)) {
      showChapterBanner(currentArea);
    }
    if (chapterBannerTimer > 0) {
      chapterBannerTimer -= dt;
      if (chapterBannerTimer <= 0) {
        chapterBannerTimer = 0;
        chapterBanner.style.opacity = '0';
      }
    }
    const borderState = computeBorderState(player.position.x, player.position.z, WORLD_BOUNDS);
    if (borderState.nearBorder) {
      stats.frighten(dt * 3.2 * borderState.intensity);
      player.position.x += borderState.nudgeX * dt * (1.2 + borderState.intensity * 3.6);
      player.position.z += borderState.nudgeZ * dt * (1.2 + borderState.intensity * 3.6);
      const yawDiff = Math.atan2(
        Math.sin(borderState.targetYaw - view.yaw),
        Math.cos(borderState.targetYaw - view.yaw),
      );
      view.rotateLook(yawDiff * dt * borderState.intensity * 1.1, 0);
      borderStaticTimer -= dt;
      if (borderStaticTimer <= 0) {
        borderStaticTimer = 0.75;
        audio.playRadioStatic(0.25 + borderState.intensity * 0.55, 0.4);
      }
      borderWhisperTimer -= dt;
      if (borderWhisperTimer <= 0 && borderState.intensity > 0.32) {
        borderWhisperTimer = 4.5;
        showMessage(t.borderWhisper, 3.2);
      }
    } else {
      borderStaticTimer = 0;
      borderWhisperTimer = Math.max(0, borderWhisperTimer - dt);
    }
    const borderClampMinX = WORLD_BOUNDS.minX + WORLD_BORDER_WALL_INSET + 0.35;
    const borderClampMaxX = WORLD_BOUNDS.maxX - WORLD_BORDER_WALL_INSET - 0.35;
    const borderClampMinZ = WORLD_BOUNDS.minZ + WORLD_BORDER_WALL_INSET + 0.35;
    const borderClampMaxZ = WORLD_BOUNDS.maxZ - WORLD_BORDER_WALL_INSET - 0.35;
    player.position.x = Math.max(borderClampMinX, Math.min(borderClampMaxX, player.position.x));
    player.position.z = Math.max(borderClampMinZ, Math.min(borderClampMaxZ, player.position.z));
    const safeRoom = isSafeRoom();
    if (revealNearbyMapContent()) {
      mapView.refresh(worldMapState(), mapLabels);
      mapDiscoverySaveTimer = 2.5;
    }
    if (mapDiscoverySaveTimer > 0) {
      mapDiscoverySaveTimer -= dt;
      if (mapDiscoverySaveTimer <= 0) {
        mapDiscoverySaveTimer = 0;
        void persistSnapshot('autosave').catch((error: unknown) => {
          showMessage(`Save error: ${error instanceof Error ? error.message : String(error)}`);
        });
      }
    }
    const movingFast = player.state === 'RUNNING';
    stats.update(dt, movingFast, flashlight.visible, safeRoom);
    if (stats.health < 35) lowHealthSeconds += dt;
    if (gameSeconds - lastDifficultyEvaluation >= 45) {
      difficulty.evaluate({
        failedEncounters,
        lowHealthSeconds,
        puzzleSeconds: gameSeconds,
        deaths: failedEncounters,
      });
      lastDifficultyEvaluation = gameSeconds;
    }
    clock += dt;
    noise -= dt;
    if (noise <= 0) {
      noise = 0.8;
      if (player.state === 'RUNNING') emit('footstep', 'player', player.position, 14);
      if (slice.gensetOn) emit('generator', 'environment', things.genset.position, 56);
    }
    const listenerPosition = listener.position;
    listenerEye.set(listenerPosition.x, listenerPosition.y + 1.35, listenerPosition.z);
    player.getEyePosition(playerEye);
    sightVector.subVectors(playerEye, listenerEye);
    const sightDistance = sightVector.length();
    const listenerGap = Math.hypot(sightVector.x, sightVector.z);
    let blockedSight = false;
    if (sightDistance > 1e-6) {
      sightDirection.copy(sightVector).multiplyScalar(1 / sightDistance);
      sightRay.set(listenerEye, sightDirection);
      sightRay.far = sightDistance;
      blockedSight = sightRay.intersectObjects(statics, false).length > 0;
      const dynamicHit = dynamicColliders.raycast(listenerEye, sightDirection, sightDistance);
      blockedSight ||= dynamicHit !== null && dynamicHit.distance < sightDistance - 0.05;
    }
    const withinListenerFov = isWithinHorizontalFieldOfView(
      listenerEye,
      listenerFacing,
      playerEye,
      Math.PI / 2,
    );
    listenerPreviousPosition.set(listenerPosition.x, listenerPosition.y, listenerPosition.z);
    const previousListenerState = listener.state;
    if (!debugMonster) {
      listener.update(
        dt,
        { x: player.position.x, y: player.position.y, z: player.position.z },
        !blockedSight &&
        withinListenerFov &&
        listenerGap < 7 &&
        !safeRoom &&
        player.state !== 'HIDING' &&
        player.state !== 'DEAD',
        slice.gensetOn,
        gameSeconds,
      );
      listenerModel.setState(listener.state);
      if (previousListenerState === 'CHASING' && listener.state === 'SEARCHING') {
        listenerModel.triggerAction('scream');
      }
      const listenerMoveX = listener.position.x - listenerPreviousPosition.x;
      const listenerMoveZ = listener.position.z - listenerPreviousPosition.z;
      if (Math.hypot(listenerMoveX, listenerMoveZ) > 0.02) {
        listenerFacing.set(listenerMoveX, 0, listenerMoveZ).normalize();
      }
      if (
        listenerGap < 0.9 &&
        slice.gensetOn &&
        !safeRoom &&
        player.state !== 'HIDING' &&
        player.state !== 'DEAD' &&
        player.state !== 'STUNNED'
      ) {
        const dead = stats.damage(28 * dt);
        stats.frighten(1.5 * dt);
        listenerModel.triggerAction('attack');
        if (dead) {
          failedEncounters += 1;
          player.setState('DEAD');
          recoveryTimer = 0.75;
          keys.clear();
          hands.playAction('stun');
          hands.setVisible(false);
          listener.retreat(gameSeconds);
          showMessage(t.caught, 2);
        }
      }
    } else {
      listenerModel.setState('DORMANT');
    }
    const dangerDistance = Math.hypot(listener.position.x - player.position.x, listener.position.z - player.position.z);
    if (dangerDistance < 12 && !safeRoom) {
      stats.frighten(dt * (12 - dangerDistance) * 0.45);
    }
    if (slice.won && safeRoom) completeObjective('reach-safe-room');
    audio.setListenerPosition(camera.position);
    audio.setListenerOrientation(view.getLookDirection(audioForward), camera.up);
    if (!batteryPickupPlaced && player.position.distanceTo(props.battery.position) > 2) {
      batteryPickupPlaced = false;
    }
    if (stats.stamina <= 0 && movingFast) emit('footstep', 'player', player.position, 12);
    if (messageTimer !== Number.POSITIVE_INFINITY) {
      messageTimer -= dt;
      if (messageTimer <= 0) {
        message = '';
        messageTimer = Number.POSITIVE_INFINITY;
      }
    }
    dangerLevel = slice.gensetOn ? Math.max(0, Math.min(1, (12 - dangerDistance) / 9)) : 0;
    const visualScale = Number(horrorIntensity.dataset.visualScale ?? '1');
    const audibleDanger = Math.min(1, dangerLevel * visualScale);
    if (audibleDanger > 0.08) {
      interferenceTimer -= dt;
      if (interferenceTimer <= 0) {
        if (interferencePulse < 3) {
          beep(310 + interferencePulse * 45, 0.012 + audibleDanger * 0.015, 0.045);
          interferenceTimer = 0.13;
          interferencePulse += 1;
        } else {
          interferencePulse = 0;
          interferenceTimer = 0.9 + (1 - audibleDanger) * 0.5;
        }
      }
    } else {
      interferencePulse = 0;
      interferenceTimer = 0;
    }
  },
  render: (_alpha, dt) => {
    const reducedMotion = prefersReducedMotion.matches || reduceMotionSetting.checked;
    if (coldOpen.isActive) {
      const frame = coldOpen.sample(reducedMotion);
      introSkip.hidden = false;
      const barPct = (1 - frame.letterbox) * 100;
      letterboxTop.style.transform = `translateY(-${barPct.toFixed(1)}%)`;
      letterboxBottom.style.transform = `translateY(${barPct.toFixed(1)}%)`;
      if (introCaption.textContent !== frame.subtitleText) {
        introCaption.textContent = frame.subtitleText;
      }
      introCaption.style.fontStyle = frame.subtitleItalic ? 'italic' : 'normal';
      introCaption.style.opacity = frame.subtitleVisible ? '1' : '0';
      introFlash.style.opacity = String(frame.flash);
      const closePct = (1 - frame.eyelidClose) * 100;
      eyelidTop.style.transform = `translateY(-${closePct.toFixed(1)}%)`;
      eyelidBottom.style.transform = `translateY(${closePct.toFixed(1)}%)`;
      borderVignette.style.opacity = '0';
      camera.position.set(frame.cameraPos.x, frame.cameraPos.y, frame.cameraPos.z);
      camera.lookAt(frame.lookAt.x, frame.lookAt.y, frame.lookAt.z);
      camera.rotation.z += frame.roll;
      introDiorama?.update(dt, introElapsed, frame.phase, frame.cameraPos, frame.lookAt, reducedMotion);
      ghost.visible = frame.showMonster;
      if (frame.showMonster) {
        ghost.position.set(frame.monsterPos.x, frame.monsterPos.y, frame.monsterPos.z);
        ghost.rotation.y = Math.atan2(-frame.monsterFacing.x, -frame.monsterFacing.z);
        listenerModel.setDanger(frame.phase === 'jumpscare' ? 1 : 0.45);
      }
      listenerModel.update(dt);
      nightFog.update({
        dt,
        area: 'radio-station',
        visualDanger: frame.phase === 'jumpscare' ? 1 : 0.25,
        flashlightOn: true,
        clock: clock + dt,
        reducedMotion,
      });
      el('prompt').textContent = '';
      el('msg').textContent = '';
      el('warning').textContent = '';
      composer.render(dt);
      return;
    }
    const speed = Math.hypot(player.velocity.x, player.velocity.z);
    const safeRoom = isSafeRoom();
    view.update(dt, speed / 3.9, player.eyeHeight);
    hands.update(dt, speed / 3.9);
    if (mapDialog.open) {
      const state = worldMapState();
      mapView.updatePlayer(state.player, state.objective, state.playerYaw);
    }
    if (debugMonster) {
      ghost.position.copy(debugMonsterPosition);
      ghost.rotation.y = Math.atan2(-debugMonsterFacing.x, -debugMonsterFacing.z);
      ghost.visible = true;
    } else {
      ghost.position.set(listener.position.x, 0, listener.position.z);
      ghost.rotation.y = Math.atan2(-listenerFacing.x, -listenerFacing.z);
      ghost.visible = slice.gensetOn;
    }
    const ballastHum = !reducedMotion
      ? (Math.sin(clock * 5.2) > 0.985 ? 0.42 : Math.sin(clock * 27.3) > 0.992 ? 0.72 : 1)
      : 1;
    neon.intensity = (slice.gensetOn ? 14 : 9) * ballastHum;
    if (neon.intensity < 1) {
      neon.intensity = 1;
    }
    const gensetDip = !reducedMotion && slice.gensetOn && Math.sin(clock * 14.7) > 0.94 ? 0.84 : 1;
    gensetLight.intensity = (slice.gensetOn ? 13.5 : 5.5) * gensetDip;
    facilityGensetLight.intensity = (slice.gensetOn ? 12 : 4.5) * gensetDip;
    if (gensetBulb.material instanceof THREE.MeshStandardMaterial) {
      gensetBulb.material.emissiveIntensity = (slice.gensetOn ? 0.78 : 0.25) * gensetDip;
    }
    const tuneProximity = Math.max(0, 1 - Math.abs(slice.frequency - TARGET_FREQUENCY) / 1.5);
    const deskPulse = !reducedMotion ? 0.92 + Math.sin(clock * 2.1) * 0.08 : 1;
    radioDeskLight.intensity = (5.8 + tuneProximity * 2.4) * deskPulse;
    if (exitKeyLight.visible) {
      exitKeyLight.intensity = reducedMotion ? 2.4 : 2.1 + Math.sin(clock * 3.2) * 0.65;
    }
    if (radioGreenLed.material instanceof THREE.MeshStandardMaterial) {
      radioGreenLed.material.emissiveIntensity = 0.25 + tuneProximity * 0.95;
    }
    if (radioRedLed.material instanceof THREE.MeshStandardMaterial) {
      radioRedLed.material.emissiveIntensity = slice.gensetOn ? 0.35 + (1 - tuneProximity) * 0.55 : 0.2;
    }
    const visualDanger = Math.min(1, dangerLevel * Number(horrorIntensity.dataset.visualScale ?? '1'));
    colorGrading.setDanger(visualDanger);
    windSway.update({
      dt,
      area: currentArea,
      visualDanger,
      reducedMotion,
    });
    const activePreset = resolveRenderQuality(graphicsPreset.value);
    const filmState = resolveFilmEffectSettings(
      activePreset,
      filmEffectsSetting.checked,
      reducedMotion,
      visualDanger,
    );
    vignette.offset = filmState.vignetteOffset;
    vignette.darkness = filmState.vignetteDarkness;
    filmGrain.setOpacity(filmState.grainOpacity);
    if (filmState.animateGrain) {
      filmGrain.setTime(clock);
    }
    const stabilityStress = Math.max(0, Math.min(1, (45 - stats.stability) / 45));
    const caAmount =
      filmEffectsSetting.checked && !reducedMotion && stabilityStress > 0
        ? stabilityStress * stabilityStress * 0.0022 * Number(horrorIntensity.dataset.visualScale ?? '1')
        : 0;
    chromaticAberration.offset.set(caAmount, caAmount * 0.45);
    listenerModel.setDanger(visualDanger);
    listenerModel.update(dt);
    const renderBorderState = computeBorderState(player.position.x, player.position.z, WORLD_BOUNDS);
    nightFog.update({
      dt,
      area: currentArea,
      visualDanger: Math.max(visualDanger, renderBorderState.intensity * 0.7),
      flashlightOn: flashlight.visible,
      clock,
      reducedMotion,
    });
    if (scene.fog instanceof THREE.FogExp2 && renderBorderState.intensity > 0) {
      scene.fog.density += renderBorderState.intensity * 0.095;
    }
    borderVignette.style.opacity = String(renderBorderState.intensity * 0.88);
    for (const lampEntry of getWorldStreetlamps()) {
      const wave = Math.sin(clock * 7.3 + lampEntry.phase) * Math.sin(clock * 19.1 + lampEntry.phase * 0.7);
      const flicker = reducedMotion ? 1 : wave > 0.82 ? 0.32 : 0.92 + Math.sin(clock * 2.1 + lampEntry.phase) * 0.08;
      lampEntry.light.intensity = lampEntry.baseIntensity * flicker;
      if (lampEntry.bulb.material instanceof THREE.MeshStandardMaterial) {
        lampEntry.bulb.material.emissiveIntensity = 1.05 * flicker;
      }
    }
    const lowBatteryCut = !reducedMotion && Math.sin(clock * 3.1) > 0.995 ? 0.38 : 1;
    const listenerFlicker =
      !reducedMotion &&
      visualDanger > 0.08 &&
      Math.sin(clock * 23.7 + Math.sin(clock * 6.3) * 2.1) > 1 - visualDanger * 0.28
        ? 0.62 - visualDanger * 0.24
        : 1;
    const flashlightFactor = Math.min(lowBatteryCut, listenerFlicker);
    flashlight.intensity = 95 * flashlightFactor;
    beam.update({
      dt,
      area: currentArea,
      flashlightOn: flashlight.visible,
      intensityFactor: flashlightFactor,
      visualDanger,
      clock,
      reducedMotion,
    });
    if (flashlight.visible) {
      flashlight.getWorldPosition(flashlightWorldPos);
      flashlightTarget.getWorldPosition(flashlightWorldTarget);
      flashlightWorldDir.subVectors(flashlightWorldTarget, flashlightWorldPos).normalize();
    }
    gpuParticles.update({
      dt,
      clock,
      area: currentArea,
      playerPosition: player.position,
      flashlightOn: flashlight.visible,
      flashlightIntensityFactor: flashlightFactor,
      flashlightPosition: flashlightWorldPos,
      flashlightDirection: flashlightWorldDir,
      neonFlickering: ballastHum < 1,
      generatorOn: slice.gensetOn,
      reducedMotion,
    });
    const id = near();
    el('prompt').textContent = !id ? '' : id.id === 'facilityDoor'
      ? inventory.has('facility-key') ? t.facilityDoor : t.facilityDoorLocked
      : id.id === 'exitDoor'
        ? housePuzzle.hasKey ? t.exitDoorOpen : t.exitDoorLocked
        : id.id === 'hideSpot' && player.state === 'HIDING' ? t.hideExit
          : t[id.prompt];
    el('msg').textContent = message;
    el('warning').textContent = visualDanger > 0.08 ? t.interference : '';
    el('warning').style.opacity = String(visualDanger);
    const objective = objectives.current;
    const goal = !housePuzzle.exitUnlocked
      ? (!housePuzzle.clueRead && !housePuzzle.hasKey
          ? t.objectiveExitClue
          : !housePuzzle.hasKey
            ? t.objectiveExitKey
            : t.objectiveExitUnlock)
      : objective ? objectiveText[objective] : t.won;
    const areaLabel = currentArea === 'radio-station' ? t.areaStation
      : currentArea === 'village' ? t.areaVillage
        : currentArea === 'forest' ? t.areaForest : t.areaFacility;
    if (hudArea.textContent !== areaLabel) hudArea.textContent = areaLabel;
    hudSafe.hidden = !safeRoom;
    if (hudObjective.textContent !== goal) hudObjective.textContent = goal;
    const radioText = `${slice.frequency.toFixed(1)} MHz`;
    if (hudRadioValue.textContent !== radioText) hudRadioValue.textContent = radioText;
    hudRadio.classList.toggle('tuned', Math.abs(slice.frequency - TARGET_FREQUENCY) < 0.05);

    const updateBar = (
      bar: HTMLElement,
      label: HTMLElement,
      value: number,
      warnAt: number,
      dangerAt: number,
      baseClass: string,
    ) => {
      const clamped = Math.max(0, Math.min(100, value));
      const pct = `${clamped.toFixed(0)}%`;
      if (bar.style.width !== pct) bar.style.width = pct;
      const text = String(Math.round(clamped));
      if (label.textContent !== text) label.textContent = text;
      const stateClass = clamped <= dangerAt ? 'danger' : clamped <= warnAt ? 'warn' : baseClass;
      const fullClass = `vital-fill ${stateClass}`;
      if (bar.className !== fullClass) bar.className = fullClass;
    };

    updateBar(barHealth, valHealth, Math.ceil(stats.health), 60, 34, 'health');
    updateBar(barStamina, valStamina, Math.ceil(stats.stamina), 35, 15, 'stamina');
    updateBar(barStability, valStability, Math.round(stats.stability), 69, 34, 'stability');
    updateBar(barBattery, valBattery, Math.ceil(stats.flashlightBattery), 40, 19, 'battery');
    composer.render(dt);
  },
});
loop.start();
