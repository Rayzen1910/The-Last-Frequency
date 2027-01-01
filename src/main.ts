import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BloomEffect, EffectComposer, EffectPass, RenderPass, VignetteEffect } from 'postprocessing';
import { getQualityConfig, resolveRenderQuality } from './render/quality';
import type { SoundEvent } from './core/EventBus';
import { GameLoop } from './core/GameLoop';
import { PlayerController } from './player/PlayerController';
import { CameraController } from './player/CameraController';
import { Slice, TARGET_FREQUENCY } from './gameplay/Slice';
import { STRINGS } from './i18n/strings';
import { AudioManager } from './audio/AudioManager';
import { SoundEventManager } from './audio/SoundEventManager';
import { ListenerBrain } from './ai/ListenerBrain';
import { NavigationGrid, type NavigationObstacle } from './ai/NavigationGrid';
import { Inventory } from './gameplay/Inventory';
import { DifficultyManager, isDifficultyMode, ObjectiveManager, type ObjectiveId } from './gameplay/Progression';
import { PlayerStats } from './gameplay/PlayerStats';
import { SaveGameManager, type EndingId, type GameArea } from './gameplay/SaveGame';
import { IndexedDBSaveAdapter } from './platform/SaveStorageAdapter';
import { areaAt } from './world/AreaLayout';
import { InteractionSystem } from './world/Interactable';
import { createListenerModel } from './render/ListenerModel';

const language = new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'id';
const t = STRINGS[language];
document.documentElement.lang = language;

function requiredElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (element === null) {
    throw new Error(`Required UI element not found: ${selector}`);
  }
  return element;
}

const el = (id: string) => requiredElement<HTMLElement>(`#${id}`);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, getQualityConfig('medium').pixelRatioCap));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const fogColor = new THREE.Color(0x0b121a);
const dangerFogColor = new THREE.Color(0x8b1e1e);
scene.background = fogColor.clone();
scene.fog = new THREE.FogExp2(fogColor, 0.045);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 100);
scene.add(camera);
const composer = new EffectComposer(renderer, { multisampling: 0 });
const bloom = new BloomEffect({ intensity: 0.22, luminanceThreshold: 1.15, mipmapBlur: true, levels: 4 });
const vignette = new VignetteEffect({ offset: 0.35, darkness: 0.38 });
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new EffectPass(camera, bloom, vignette));
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

type SurfaceType = 'plaster' | 'concrete' | 'tile' | 'wood' | 'rust';
interface SurfaceMaps {
  readonly color: THREE.CanvasTexture;
  readonly roughness: THREE.CanvasTexture;
}

function createSurfaceMaps(seed: number, pattern: 'stone' | 'tile' | 'grain'): SurfaceMaps {
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = 128;
  colorCanvas.height = 128;
  const colorContext = colorCanvas.getContext('2d');
  if (colorContext === null) {
    throw new Error('Canvas 2D context is required to build surface textures.');
  }

  colorContext.fillStyle = '#b8b8b0';
  colorContext.fillRect(0, 0, 128, 128);
  if (pattern === 'tile') {
    for (let x = 0; x < 4; x += 1) {
      for (let y = 0; y < 4; y += 1) {
        const shade = 148 + ((x * 19 + y * 13) % 24);
        colorContext.fillStyle = `rgb(${shade}, ${shade}, ${shade - 5})`;
        colorContext.fillRect(x * 32 + 1, y * 32 + 1, 30, 30);
      }
    }
    colorContext.strokeStyle = '#555752';
    colorContext.lineWidth = 2;
    for (let i = 0; i <= 4; i += 1) {
      colorContext.beginPath();
      colorContext.moveTo(i * 32, 0);
      colorContext.lineTo(i * 32, 128);
      colorContext.moveTo(0, i * 32);
      colorContext.lineTo(128, i * 32);
      colorContext.stroke();
    }
  } else if (pattern === 'grain') {
    for (let y = 8; y < 128; y += 16) {
      colorContext.fillStyle = '#89877d';
      colorContext.globalAlpha = 0.12;
      colorContext.fillRect(0, y, 128, 1);
      colorContext.globalAlpha = 1;
    }
  }

  let randomSeed = seed;
  const random = () => {
    randomSeed = (randomSeed * 1664525 + 1013904223) >>> 0;
    return randomSeed / 4294967296;
  };
  for (let i = 0; i < 420; i += 1) {
    const shade = Math.round(32 + random() * 150);
    colorContext.fillStyle = `rgba(${shade}, ${shade}, ${shade}, ${0.025 + random() * 0.07})`;
    const width = 1 + Math.floor(random() * 3);
    colorContext.fillRect(random() * 128, random() * 128, width, pattern === 'grain' ? 5 + random() * 18 : width);
  }

  const roughnessCanvas = document.createElement('canvas');
  roughnessCanvas.width = 128;
  roughnessCanvas.height = 128;
  const roughnessContext = roughnessCanvas.getContext('2d');
  if (roughnessContext === null) {
    throw new Error('Canvas 2D context is required to build roughness maps.');
  }
  roughnessContext.fillStyle = '#c9c9c9';
  roughnessContext.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 360; i += 1) {
    const value = Math.round(130 + random() * 110);
    roughnessContext.fillStyle = `rgb(${value}, ${value}, ${value})`;
    roughnessContext.fillRect(random() * 128, random() * 128, 1 + random() * 3, 1 + random() * 3);
  }

  const color = new THREE.CanvasTexture(colorCanvas);
  color.colorSpace = THREE.SRGBColorSpace;
  const roughness = new THREE.CanvasTexture(roughnessCanvas);
  for (const texture of [color, roughness]) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(2, 2);
    texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  }
  return { color, roughness };
}

const surfaces: Record<SurfaceType, SurfaceMaps> = {
  plaster: createSurfaceMaps(7, 'stone'),
  concrete: createSurfaceMaps(17, 'stone'),
  tile: createSurfaceMaps(31, 'tile'),
  wood: createSurfaceMaps(43, 'grain'),
  rust: createSurfaceMaps(59, 'stone'),
};
const statics: THREE.Mesh[] = [];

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
    roughnessMap: maps.roughness,
    roughness: surface === 'tile' ? 0.88 : 0.94,
    metalness: surface === 'rust' ? 0.18 : 0.02,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.receiveShadow = true;
  scene.add(mesh);
  if (solid) {
    statics.push(mesh);
  }
  return mesh;
}

box(20, 0.2, 32, 0, -0.1, 0, 0x77766b, true, 'tile');
box(0.4, 3, 32, -10, 1.5, 0, 0x55584f, true, 'plaster');
box(0.4, 3, 13, 10, 1.5, -9.5, 0x55584f, true, 'plaster');
box(0.4, 3, 13, 10, 1.5, 9.5, 0x55584f, true, 'plaster');
box(0.4, 0.65, 6, 10, 2.675, 0, 0x55584f, true, 'plaster');
for (const z of [-16, 16]) box(20, 3, 0.4, 0, 1.5, z, 0x55584f, true, 'plaster');
for (const x of [-6, 6]) box(8, 3, 0.4, x, 1.5, 8, 0x574b3a, true, 'plaster');
box(3, 2.2, 1, -4, 1.1, 0, 0x3c3932, true, 'concrete');
box(1, 2.2, 4, 4, 1.1, -5, 0x3c3932, true, 'concrete');

for (const centerX of [32, 64, 96]) {
  box(26, 0.2, 32, centerX, -0.1, 0, 0x55584f, true, centerX === 64 ? 'concrete' : 'tile');
  for (const z of [-16, 16]) box(26, 3, 0.4, centerX, 1.5, z, 0x41483e, true, 'plaster');
  for (const side of [-1, 1]) {
    const wallX = centerX + side * 13;
    box(0.4, 3, 13, wallX, 1.5, -9.5, 0x41483e, true, 'plaster');
    box(0.4, 3, 13, wallX, 1.5, 9.5, 0x41483e, true, 'plaster');
    box(0.4, 0.65, 6, wallX, 2.675, 0, 0x41483e, true, 'plaster');
  }
}
for (const x of [13, 16, 45, 48, 77, 80]) {
  box(6, 0.1, 4.5, x, -0.04, 0, 0x373a31, false, 'concrete');
}

for (const [x, z] of [[25, -5], [38, 6], [69, -8], [91, 7]] as const) {
  box(3.2, 2.4, 3, x, 1.2, z, 0x504337, true, 'wood');
  box(3.5, 0.15, 3.3, x, 2.48, z, 0x282b25, false, 'rust');
}
for (const [x, z] of [[53, -12], [57, -8], [72, 11], [76, -12], [52, 12], [69, 3], [59, 9], [76, 5]] as const) {
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.22, 2.2, 7),
    new THREE.MeshStandardMaterial({ color: 0x3d3024, roughness: 1 }),
  );
  trunk.position.set(x, 1.1, z);
  trunk.castShadow = true;
  scene.add(trunk);
  const crown = new THREE.Mesh(
    new THREE.SphereGeometry(1.05, 7, 5),
    new THREE.MeshStandardMaterial({ color: 0x253d2b, roughness: 1 }),
  );
  crown.position.set(x, 2.65, z);
  crown.castShadow = true;
  scene.add(crown);
}
for (const [x, z] of [[89, -8], [102, -7], [109, 7]] as const) {
  box(2.2, 2.5, 0.12, x, 1.25, z, 0x303832, true, 'rust');
  box(0.12, 2.8, 3, x + 1.1, 1.4, z, 0x272b27, true, 'concrete');
}

for (const x of [-9.72, 9.72]) {
  box(0.12, 0.16, 31.2, x, 0.08, 0, 0x332e27, false, 'wood');
  box(0.06, 0.05, 29, x * 0.998, 2.45, 0, 0x191d1b, false, 'rust');
}
for (const z of [-15.72, 15.72]) {
  box(19.3, 0.16, 0.12, 0, 0.08, z, 0x332e27, false, 'wood');
  box(18, 0.05, 0.06, 0, 2.45, z * 0.998, 0x191d1b, false, 'rust');
}
box(0.08, 0.08, 2.2, -8.8, 0.42, -4, 0x241d19, false, 'rust');
box(1.7, 0.07, 0.07, -8, 1.2, -5.05, 0x241d19, false, 'rust');

const things = {
  note: box(0.6, 0.08, 0.6, 3, 0.18, 12, 0xd4bd6a, false, 'wood'),
  genset: box(1.4, 1, 0.9, -8, 0.5, -11, 0x6b2f27, true, 'rust'),
  radio: box(1, 1.1, 0.6, 8, 0.55, -12, 0x35524a, true, 'wood'),
};
const props = {
  cassette: box(0.5, 0.12, 0.32, 30, 0.16, 9, 0x463b2d, false, 'wood'),
  fuse: box(0.16, 0.3, 0.16, 39, 0.18, -11, 0xc8c0a3, false, 'concrete'),
  report: box(0.55, 0.06, 0.4, 28, 0.16, -2, 0xb7ad8a, false, 'wood'),
  archiveKey: box(0.32, 0.08, 0.12, 42, 0.18, 10, 0x92814e, false, 'rust'),
  battery: box(0.16, 0.38, 0.16, 65, 0.2, 11, 0x61776a, false, 'concrete'),
  panel: box(0.6, 0.8, 0.2, 90, 1.1, -7, 0x4f342b, false, 'rust'),
  terminal: box(1.2, 1, 0.5, 100, 0.5, 1, 0x39463d, true, 'concrete'),
  exit: box(0.5, 0.8, 0.2, 110, 0.4, 11, 0x49372b, false, 'wood'),
  truth: box(0.5, 0.8, 0.2, 100, 0.4, -12, 0x39463d, false, 'concrete'),
  answer: box(0.5, 0.8, 0.2, 105, 0.4, 11, 0x49372b, false, 'rust'),
};

scene.add(new THREE.HemisphereLight(0x8090a8, 0x171815, 0.42));
const moonlight = new THREE.DirectionalLight(0x78899b, 0.38);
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

const neon = new THREE.PointLight(0xb7d2ca, 7, 20, 2);
neon.position.set(-1, 2.65, -5);
const lamp = new THREE.PointLight(0xc8a858, 8, 11, 2);
lamp.position.set(0, 2.6, 12);
const distantNeon = new THREE.PointLight(0x9abdb5, 4, 16, 2);
distantNeon.position.set(95, 2.6, 0);
scene.add(neon, lamp, distantNeon);

const tubeColor = new THREE.Color(0x9abdb5);
for (const [x, z] of [[-1, -5], [-7.5, -10.6], [1, 3]] as const) {
  const tube = box(1.4, 0.06, 0.12, x, 2.79, z, 0x9abdb5, false, 'concrete');
  const tubeMaterial = tube.material;
  if (tubeMaterial instanceof THREE.MeshStandardMaterial) {
    tubeMaterial.emissive.copy(tubeColor);
    tubeMaterial.emissiveIntensity = 0.55;
  }
}
const safeGlow = box(0.45, 0.08, 0.16, 0, 2.78, 12, 0xc8a858, false, 'wood');
if (safeGlow.material instanceof THREE.MeshStandardMaterial) {
  safeGlow.material.emissive.setHex(0xc8a858);
  safeGlow.material.emissiveIntensity = 0.48;
}

const listenerModel = createListenerModel();
const ghost = listenerModel.root;
scene.add(ghost);

const flashlight = new THREE.SpotLight(0xd6e0d7, 42, 18, 0.27, 0.42, 1.5);
const flashlightTarget = new THREE.Object3D();
flashlightTarget.position.set(0, 0, -1);
camera.add(flashlight, flashlightTarget);
flashlight.target = flashlightTarget;
const beamMaterial = new THREE.MeshBasicMaterial({
  color: 0x91aaa5,
  transparent: true,
  opacity: 0.035,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
});
const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 0.12, 12, 24, 1, true), beamMaterial);
beam.rotation.x = -Math.PI / 2;
beam.position.set(0, -0.02, -6);
camera.add(beam);

const player = new PlayerController({ position: new THREE.Vector3(0, 0, 13), staticMeshes: statics });
scene.add(player.object);
const view = new CameraController({ camera, target: player.object, staticMeshes: statics });

const gltf = await new GLTFLoader().loadAsync('character.glb');
gltf.scene.rotation.y = Math.PI;
gltf.scene.traverse((object) => {
  object.frustumCulled = false;
  if (object instanceof THREE.Mesh) {
    object.castShadow = true;
    object.receiveShadow = true;
  }
});
player.object.add(gltf.scene);
const mixer = new THREE.AnimationMixer(gltf.scene);
const clip = (name: string) => mixer.clipAction(THREE.AnimationClip.findByName(gltf.animations, name)!);
const act = { Idle: clip('Idle'), Walk: clip('Walk'), Run: clip('Run') };
let current = act.Idle;
current.play();

const subtitleSize = requiredElement<HTMLSelectElement>('#subtitleSize');
const cameraShake = requiredElement<HTMLInputElement>('#cameraShake');
const reduceMotionSetting = requiredElement<HTMLInputElement>('#reduceMotion');
const horrorIntensity = requiredElement<HTMLSelectElement>('#horrorIntensity');
const subtitleBackground = requiredElement<HTMLInputElement>('#subtitleBackground');
const contrastMode = requiredElement<HTMLSelectElement>('#contrastMode');
const difficultyMode = requiredElement<HTMLSelectElement>('#difficultyMode');
const graphicsPreset = requiredElement<HTMLSelectElement>('#graphicsPreset');
const languageSelect = requiredElement<HTMLSelectElement>('#language');
const volumeInputs = {
  master: requiredElement<HTMLInputElement>('#masterVolume'),
  music: requiredElement<HTMLInputElement>('#musicVolume'),
  environment: requiredElement<HTMLInputElement>('#environmentVolume'),
  creature: requiredElement<HTMLInputElement>('#creatureVolume'),
  radio: requiredElement<HTMLInputElement>('#radioVolume'),
};
const prefersReducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
cameraShake.checked = !prefersReducedMotion.matches;
view.setMovementSwayEnabled(cameraShake.checked && !prefersReducedMotion.matches && !reduceMotionSetting.checked);
prefersReducedMotion.addEventListener('change', (event) => {
  if (event.matches) {
    cameraShake.checked = false;
  }
  view.setMovementSwayEnabled(cameraShake.checked && !event.matches && !reduceMotionSetting.checked);
});
cameraShake.addEventListener('change', () => {
  view.setMovementSwayEnabled(cameraShake.checked && !prefersReducedMotion.matches && !reduceMotionSetting.checked);
});
reduceMotionSetting.addEventListener('change', () => {
  view.setMovementSwayEnabled(cameraShake.checked && !prefersReducedMotion.matches && !reduceMotionSetting.checked);
  persistPreferences();
});
subtitleSize.addEventListener('change', () => {
  const scale = subtitleSize.value === 'small' ? '0.88' : subtitleSize.value === 'large' ? '1.2' : '1';
  document.documentElement.style.setProperty('--subtitle-scale', scale);
});
horrorIntensity.addEventListener('change', () => {
  const scale = horrorIntensity.value === 'low' ? '0.7' : horrorIntensity.value === 'high' ? '1.25' : '1';
  horrorIntensity.dataset.visualScale = scale;
});

el('settingsTitle').textContent = t.settings;
el('subtitleLabel').textContent = t.subtitleSize;
el('shakeLabel').textContent = t.cameraShake;
el('reduceMotionLabel').textContent = t.reduceMotion;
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
  ['pauseSettings', t.pauseSettings],
  ['inventoryTitle', t.inventoryTitle], ['journalTitle', t.journalTitle], ['toMainMenu', t.mainMenu],
  ['credits', t.credits], ['exitGame', t.exit], ['endingTitle', t.endingTitle],
  ['endingNewGame', t.restart], ['endingMenu', t.mainMenu], ['settingsBack', t.settingsBack],
  ['controlsHint', t.controlsHint],
] as const) {
  el(id).textContent = text;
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
const audio = new AudioManager();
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
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  graphicsPreset.value = preset;
}

function persistPreferences(): void {
  const preferences = {
    subtitleSize: subtitleSize.value,
    cameraShake: cameraShake.checked,
    reduceMotion: reduceMotionSetting.checked,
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
  view.setMovementSwayEnabled(cameraShake.checked && !prefersReducedMotion.matches && !reduceMotionSetting.checked);
  for (const [name, input] of Object.entries(volumeInputs)) {
    if (name === 'master') audio.setVolume('master', Number(input.value));
    else if (name === 'music' || name === 'environment' || name === 'creature' || name === 'radio') {
      audio.setVolume(name, Number(input.value));
    }
  }
}

restorePreferences();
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
  { minX: -9.5, maxX: 108.5, minZ: -13.5, maxZ: 13.5 },
  1.25,
  navigationObstacles,
);
const listener = new ListenerBrain(
  { x: 64, y: 0, z: -13 },
  [{ x: 58, y: 0, z: 0 }, { x: 64, y: 0, z: 10 }, { x: 70, y: 0, z: -3 }],
  navigation,
);
soundEvents.subscribe((event) => {
  listener.hear(event, gameSeconds);
  slice.hear(event);
});
const emit = (type: SoundEvent['type'], source: SoundEvent['source'], position: THREE.Vector3, radius: number) =>
  soundEvents.emit({ type, source, position: position.clone(), radius, intensity: 1 });

function beep(freq: number, volume = 0.04, duration = 0.08): void {
  audio.playTone(freq, 'radio', duration, volume);
}

let message: string = t.start;
let messageTimer = Number.POSITIVE_INFINITY;
let gameStarted = false;
let gamePaused = false;
let currentEnding: EndingId | null = null;
let discoveredClues: string[] = [];
let currentArea: GameArea = 'radio-station';
let lowHealthSeconds = 0;
let failedEncounters = 0;
let lastDifficultyEvaluation = 0;
let batteryPickupPlaced = true;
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
const interactables: {
  readonly id: string;
  readonly mesh: THREE.Mesh;
  readonly prompt: keyof typeof t;
}[] = [
  { id: 'note', mesh: things.note, prompt: 'note' },
  { id: 'genset', mesh: things.genset, prompt: 'genset' },
  { id: 'radio', mesh: things.radio, prompt: 'radio' },
  { id: 'cassette', mesh: props.cassette, prompt: 'cassette' },
  { id: 'fuse', mesh: props.fuse, prompt: 'fuse' },
  { id: 'report', mesh: props.report, prompt: 'report' },
  { id: 'archiveKey', mesh: props.archiveKey, prompt: 'archiveKey' },
  { id: 'battery', mesh: props.battery, prompt: 'batteryPickup' },
  { id: 'panel', mesh: props.panel, prompt: 'panel' },
  { id: 'terminal', mesh: props.terminal, prompt: 'terminal' },
  { id: 'escape', mesh: props.exit, prompt: 'escape' },
  { id: 'truth', mesh: props.truth, prompt: 'truth' },
  { id: 'answer', mesh: props.answer, prompt: 'listenerEnding' },
];
const interactionSystem = new InteractionSystem();
const near = () => {
  const target = interactionSystem.nearest(player.position);
  return target ? interactables.find((entry) => entry.id === target.id) : undefined;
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
      ending: currentEnding ?? '',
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

function finishGame(ending: EndingId): void {
  currentEnding = ending;
  const endText = ending === 'escape' ? t.endingEscape : ending === 'truth' ? t.endingTruth : t.endingListener;
  el('endingText').textContent = endText;
  el('endingScreen').hidden = false;
  gamePaused = true;
  document.exitPointerLock();
  void persistSnapshot().catch((error: unknown) => {
    showMessage(`Save error: ${error instanceof Error ? error.message : String(error)}`);
  });
}

function applySave(save: NonNullable<Awaited<ReturnType<SaveGameManager['load']>>>): void {
  player.teleport(new THREE.Vector3(save.player.x, save.player.y, save.player.z), save.player.yaw);
  stats.restore(save.player.stats);
  inventory.restore(save.inventory);
  objectives.restore(save.completedObjectives);
  discoveredClues = [...save.discoveredClues];
  slice.noteRead = inventory.has('station-note');
  slice.gensetOn = save.worldState.gensetOn === true;
  slice.frequency = typeof save.worldState.frequency === 'number' ? save.worldState.frequency : 88;
  slice.won = save.worldState.radioSignalSent === true;
  batteryPickupPlaced = save.worldState.batteryPickupPlaced !== false;
  things.note.visible = !inventory.has('station-note');
  props.cassette.visible = !inventory.has('tangled-cassette');
  props.fuse.visible = !inventory.has('circuit-fuse');
  props.archiveKey.visible = !inventory.has('facility-key');
  props.battery.visible = batteryPickupPlaced;
  props.report.visible = !discoveredClues.includes('village-report');
  currentEnding = save.ending;
  currentArea = areaAt(player.position.x);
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
  showMessage(t.start, 8);
  const audioUnlock = audio.unlock();
  void renderer.domElement.requestPointerLock();
  await audioUnlock;
}

function setPaused(paused: boolean): void {
  gamePaused = paused;
  el('pauseMenu').hidden = !paused;
  if (paused) document.exitPointerLock();
  else void renderer.domElement.requestPointerLock();
}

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
  el('journalObjective').textContent = objectives.current ? objectiveText[objectives.current] : t.won;
  const list = requiredElement<HTMLUListElement>('#journalClues');
  list.replaceChildren();
  const clueTexts: Readonly<Record<string, string>> = {
    'village-report': t.clueReport,
    'echo-archive': t.clueArchive,
    'last-transmission': t.clueTransmission,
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
    finishGame(id === 'escape' ? 'escape' : id === 'truth' ? 'truth' : 'listener');
  }
}

for (const entry of interactables) {
  interactionSystem.register({
    id: entry.id,
    position: entry.mesh.position,
    radius: 1.8,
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
  if (currentArea !== 'radio-station' || player.position.z <= 8) {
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
  if (event.target instanceof HTMLElement && event.target.closest('#settings') !== null) {
    return;
  }
  if (event.code === 'Escape') {
    if (gameStarted && currentEnding === null) setPaused(!gamePaused);
    return;
  }
  if (!gameStarted || gamePaused || currentEnding !== null) return;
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
    flashlight.visible = !flashlight.visible;
    beam.visible = flashlight.visible;
    return;
  }
  if (event.code === 'Space' && !event.repeat) {
    event.preventDefault();
    const direction = new THREE.Vector3(Math.cos(view.yaw), 0, -Math.sin(view.yaw));
    if (player.canPanicSidestep && stats.spendStamina(38) && player.panicSidestep(direction)) {
      emit('footstep', 'player', player.position, 10);
    }
    return;
  }
  keys.add(event.code);
  if (event.code === 'KeyQ' && near()?.id === 'radio') {
    slice.tune(-0.1);
    beep(340, 0.02);
  }
  if (event.code === 'KeyR') {
    if (near()?.id === 'radio') {
      slice.tune(0.1);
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
  const id = near();
  if (id) interactionSystem.interact(id.id);
});

renderer.domElement.addEventListener('click', () => {
  if (gameStarted && !gamePaused) void renderer.domElement.requestPointerLock();
  if (message === t.start && gameStarted) {
    message = '';
    messageTimer = Number.POSITIVE_INFINITY;
  }
});
addEventListener('mousemove', (event) => {
  if (document.pointerLockElement) {
    view.rotateLook(-event.movementX * 0.0025, -event.movementY * 0.002);
  }
});

const key = (code: string) => (keys.has(code) ? 1 : 0);
let noise = 0;
let clock = 0;
let interferenceTimer = 0;
let interferencePulse = 0;
let dangerLevel = 0;
const loop = new GameLoop({
  update: (dt) => {
    if (!gameStarted || gamePaused || currentEnding !== null) {
      return;
    }
    gameSeconds += dt;
    const safeRoom = currentArea === 'radio-station' && player.position.z > 8;
    player.update(dt, {
      forward: key('KeyW') - key('KeyS'),
      strafe: key('KeyD') - key('KeyA'),
      sprint: keys.has('ShiftLeft') && stats.stamina > 0,
      crouch: keys.has('KeyC') || keys.has('ControlLeft'),
      interact: false,
    }, view.yaw);
    currentArea = areaAt(player.position.x);
    if (currentArea === 'facility' && !inventory.has('facility-key')) {
      player.position.x = 79.5;
      player.velocity.x = 0;
      showMessage(t.needArchiveKey, 3);
      currentArea = 'forest';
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
    const toPlayer = player.getEyePosition();
    const listenerOrigin = new THREE.Vector3(listenerPosition.x, listenerPosition.y, listenerPosition.z);
    const sightVector = toPlayer.clone().sub(listenerOrigin);
    const listenerGap = Math.hypot(sightVector.x, sightVector.z);
    const sightRay = new THREE.Raycaster(listenerOrigin, sightVector.clone().normalize(), 0, listenerGap);
    const blockedSight = sightRay.intersectObjects(statics, false).length > 0;
    listener.update(
      dt,
      { x: player.position.x, y: player.position.y, z: player.position.z },
      !blockedSight && listenerGap < 7 && !safeRoom,
      slice.gensetOn,
      gameSeconds,
    );
    if (listenerGap < 0.9 && slice.gensetOn && !safeRoom) {
      const dead = stats.damage(28 * dt);
      stats.frighten(1.5 * dt);
      if (dead) {
        failedEncounters += 1;
        stats.restore({ ...stats.snapshot(), health: 55, stability: Math.min(60, stats.stability) });
        player.teleport(new THREE.Vector3(0, 0, 13), 0);
        currentArea = 'radio-station';
        listener.retreat(gameSeconds);
        objectives.complete('reach-safe-room');
        showMessage(t.caught, 6);
      }
    }
    const dangerDistance = Math.hypot(listener.position.x - player.position.x, listener.position.z - player.position.z);
    if (dangerDistance < 12 && !safeRoom) {
      stats.frighten(dt * (12 - dangerDistance) * 0.45);
    }
    if (slice.won && safeRoom) completeObjective('reach-safe-room');
    audio.setListenerPosition(player.getEyePosition());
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
    const speed = Math.hypot(player.velocity.x, player.velocity.z);
    const safeRoom = currentArea === 'radio-station' && player.position.z > 8;
    const next = speed < 0.1 ? act.Idle : player.state === 'RUNNING' ? act.Run : act.Walk;
    if (next !== current) {
      next.reset().play();
      current.crossFadeTo(next, 0.2, false);
      current = next;
    }
    act.Walk.timeScale = speed / 1.413;
    act.Run.timeScale = speed / 3.534;
    mixer.update(dt);
    view.update(dt, speed / 3.9);
    ghost.position.set(listener.position.x, 0, listener.position.z);
    ghost.rotation.y = Math.atan2(
      listener.position.x - player.position.x,
      listener.position.z - player.position.z,
    );
    ghost.visible = slice.gensetOn;
    const reducedMotion = prefersReducedMotion.matches || reduceMotionSetting.checked;
    const flicker = !reducedMotion && Math.sin(clock * 5.2) > 0.985 ? 0.42 : 1;
    neon.intensity = (slice.gensetOn ? 8 : 5) * flicker;
    if (neon.intensity < 1) {
      neon.intensity = 1;
    }
    const visualDanger = Math.min(1, dangerLevel * Number(horrorIntensity.dataset.visualScale ?? '1'));
    listenerModel.setDanger(visualDanger);
    scene.fog?.color.copy(fogColor).lerp(dangerFogColor, visualDanger * 0.28);
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(scene.fog instanceof THREE.FogExp2 ? scene.fog.color : fogColor);
    }
    const lowBatteryCut = !reducedMotion && Math.sin(clock * 3.1) > 0.995 ? 0.38 : 1;
    flashlight.intensity = 42 * lowBatteryCut;
    beamMaterial.opacity = lowBatteryCut < 1 ? 0.012 : 0.035;
    const id = near();
    el('prompt').textContent = id ? t[id.prompt] : '';
    el('msg').textContent = message;
    el('warning').textContent = visualDanger > 0.08 ? t.interference : '';
    el('warning').style.opacity = String(visualDanger);
    const objective = objectives.current;
    const goal = objective ? objectiveText[objective] : t.won;
    const areaLabel = currentArea === 'radio-station' ? t.areaStation
      : currentArea === 'village' ? t.areaVillage
        : currentArea === 'forest' ? t.areaForest : t.areaFacility;
    el('hud').textContent =
      `${areaLabel} | ${goal} | ${t.health} ${Math.ceil(stats.health)} | ${t.stamina} ${Math.ceil(stats.stamina)}` +
      ` | ${t.battery} ${Math.ceil(stats.flashlightBattery)} | ${slice.frequency.toFixed(1)} MHz` +
      ` | ${t.stability} ${Math.round(stats.stability)}${safeRoom ? ` | ${t.safe}` : ''}`;
    composer.render(dt);
  },
});
loop.start();
