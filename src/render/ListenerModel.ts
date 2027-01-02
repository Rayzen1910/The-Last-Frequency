import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ListenerState } from '../ai/ListenerBrain';

export type ListenerOneShotAction = 'attack' | 'scream';

export interface ListenerModelOptions {
  readonly modelUrl?: string;
  readonly targetHeight?: number;
  readonly autoLoad?: boolean;
}

export interface ListenerModel {
  readonly root: THREE.Group;
  readonly isLoaded: boolean;
  setDanger(intensity: number): void;
  setState(state: ListenerState): void;
  triggerAction(action: ListenerOneShotAction): void;
  update(delta: number): void;
}

export const LISTENER_DEFAULT_HEIGHT = 2.2;
const BASE_EMISSIVE_INTENSITY = 0.34;
const DANGER_EMISSIVE_BOOST = 0.32;
const RIM_LIGHT_BASE_INTENSITY = 1.4;
const RIM_LIGHT_DANGER_BOOST = 1.2;
const FADE_DURATION = 0.25;
const ONE_SHOT_FADE_IN = 0.14;
const ONE_SHOT_FADE_OUT = 0.22;

const STATE_ANIMATION_CONFIG: Record<
  ListenerState,
  { readonly candidates: readonly string[]; readonly timeScale: number }
> = {
  DORMANT: { candidates: ['idle'], timeScale: 0.9 },
  SEARCHING: { candidates: ['idle', 'walk'], timeScale: 1.05 },
  ROAMING: { candidates: ['walk', 'idle'], timeScale: 1.0 },
  INVESTIGATING: { candidates: ['walk', 'idle'], timeScale: 1.05 },
  STALKING: { candidates: ['walk', 'idle'], timeScale: 0.78 },
  RETREATING: { candidates: ['walk', 'run'], timeScale: 1.2 },
  RECOVERING: { candidates: ['walk', 'idle'], timeScale: 0.85 },
  CHASING: { candidates: ['run', 'walk'], timeScale: 1.0 },
};

const ACTION_CANDIDATES: Record<ListenerOneShotAction, readonly string[]> = {
  attack: ['attack', 'attack2'],
  scream: ['scream', 'idle'],
};

/**
 * Finds the best matching clip name case-insensitively:
 * exact match first, then substring match.
 */
export function findClipByCandidates(
  clipNames: readonly string[],
  candidates: readonly string[],
): string | null {
  const normalized = clipNames.map((name) => ({ original: name, lower: name.trim().toLowerCase() }));
  for (const candidate of candidates) {
    const target = candidate.trim().toLowerCase();
    const exact = normalized.find((item) => item.lower === target);
    if (exact) return exact.original;
  }
  for (const candidate of candidates) {
    const target = candidate.trim().toLowerCase();
    const partial = normalized.find((item) => item.lower.includes(target));
    if (partial) return partial.original;
  }
  return null;
}

export function resolveListenerAnimation(
  clipNames: readonly string[],
  state: ListenerState,
): { readonly name: string; readonly timeScale: number } | null {
  const config = STATE_ANIMATION_CONFIG[state];
  const name = findClipByCandidates(clipNames, config.candidates);
  if (!name) return null;
  return { name, timeScale: config.timeScale };
}

/**
 * Scales the loaded model uniformly to targetHeight and shifts it on Y
 * so its bounding box bottom sits flush at y = 0.
 */
export function normalizeGauntTransform(
  model: THREE.Object3D,
  targetHeight = LISTENER_DEFAULT_HEIGHT,
): { readonly scale: number; readonly offsetY: number } {
  model.position.set(0, 0, 0);
  model.scale.set(1, 1, 1);
  model.updateMatrixWorld(true);

  const initialBox = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  initialBox.getSize(size);
  const scale = size.y > 1e-4 ? targetHeight / size.y : 1;

  model.scale.setScalar(scale);
  model.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(model);
  const offsetY = Number.isFinite(scaledBox.min.y) ? -scaledBox.min.y : 0;
  model.position.y = offsetY;
  model.updateMatrixWorld(true);

  return { scale, offsetY };
}

function createPlaceholderGroup(): {
  readonly group: THREE.Group;
  setDanger(intensity: number): void;
} {
  const group = new THREE.Group();
  group.name = 'The Listener (Placeholder)';
  const skin = new THREE.MeshStandardMaterial({
    color: 0x29312d,
    emissive: 0x0b0e0c,
    roughness: 0.96,
  });
  const eyes = new THREE.MeshStandardMaterial({
    color: 0x8b1e1e,
    emissive: 0x8b1e1e,
    emissiveIntensity: 1.4,
    roughness: 0.5,
  });

  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    position: THREE.Vector3,
    scale?: THREE.Vector3,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    if (scale) mesh.scale.copy(scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const segment = (start: THREE.Vector3, end: THREE.Vector3, radius: number) => {
    const direction = end.clone().sub(start);
    const mesh = add(
      new THREE.CylinderGeometry(radius * 0.72, radius, direction.length(), 6),
      skin,
      start.clone().add(end).multiplyScalar(0.5),
    );
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  };

  add(new THREE.CylinderGeometry(0.17, 0.35, 1.28, 6, 2), skin, new THREE.Vector3(0, 1.2, 0), new THREE.Vector3(1, 1, 0.72));
  add(new THREE.CylinderGeometry(0.27, 0.18, 0.36, 6), skin, new THREE.Vector3(0, 0.67, 0));
  add(new THREE.ConeGeometry(0.23, 0.52, 6), skin, new THREE.Vector3(0, 2.12, -0.02));
  add(new THREE.DodecahedronGeometry(0.21, 0), skin, new THREE.Vector3(0, 2.42, -0.03), new THREE.Vector3(0.88, 1.15, 0.82));
  for (const side of [-1, 1]) {
    add(new THREE.SphereGeometry(0.035, 6, 4), eyes, new THREE.Vector3(side * 0.075, 2.46, -0.205));
    segment(new THREE.Vector3(side * 0.28, 1.86, 0), new THREE.Vector3(side * 0.43, 1.02, -0.02), 0.13);
    segment(new THREE.Vector3(side * 0.43, 1.02, -0.02), new THREE.Vector3(side * 0.52, 0.24, -0.12), 0.09);
    add(new THREE.SphereGeometry(0.12, 6, 4), skin, new THREE.Vector3(side * 0.52, 0.2, -0.12), new THREE.Vector3(0.72, 0.55, 1.5));
    segment(new THREE.Vector3(side * 0.2, 0.62, 0), new THREE.Vector3(side * 0.24, 0.08, 0.08), 0.15);
    add(new THREE.ConeGeometry(0.13, 0.45, 5), skin, new THREE.Vector3(side * 0.2, 1.62, 0.28));
  }
  for (const z of [-0.08, 0.18, 0.38]) {
    add(new THREE.ConeGeometry(0.14, 0.48, 5), skin, new THREE.Vector3(0, 1.35, z));
  }

  return {
    group,
    setDanger(intensity: number) {
      eyes.emissiveIntensity = 0.35 + Math.max(0, Math.min(1, intensity)) * 1.4;
    },
  };
}

function configureGauntScene(model: THREE.Object3D): THREE.MeshStandardMaterial[] {
  const silhouetteMaterials: THREE.MeshStandardMaterial[] = [];
  const seenMaterials = new Set<THREE.Material>();

  model.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.castShadow = true;
    child.receiveShadow = true;
    if (child instanceof THREE.SkinnedMesh) {
      child.frustumCulled = false;
    }

    const materials = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of materials) {
      if (!(mat instanceof THREE.MeshStandardMaterial) || seenMaterials.has(mat)) continue;
      seenMaterials.add(mat);

      // Keep PSX-style textures sharp with mipmaps disabled.
      if (mat.map) {
        mat.map.magFilter = THREE.NearestFilter;
        mat.map.minFilter = THREE.NearestFilter;
        mat.map.generateMipmaps = false;
        mat.map.colorSpace = THREE.SRGBColorSpace;
        mat.map.needsUpdate = true;
        // Map-driven subtle emissive preserves texture detail and silhouette readability in darkness.
        mat.emissiveMap = mat.map;
      }

      mat.emissive = new THREE.Color(0x4f5d57);
      mat.emissiveIntensity = BASE_EMISSIVE_INTENSITY;
      mat.roughness = Math.max(mat.roughness, 0.82);
      mat.metalness = Math.min(mat.metalness, 0.08);
      mat.needsUpdate = true;
      silhouetteMaterials.push(mat);
    }
  });

  return silhouetteMaterials;
}

export function createListenerModel(options: ListenerModelOptions = {}): ListenerModel {
  const root = new THREE.Group();
  root.name = 'The Listener';

  const placeholder = createPlaceholderGroup();
  root.add(placeholder.group);

  // Subtle silhouette rim light so Gaunt remains readable in deep darkness.
  const rimLight = new THREE.PointLight(0x88b0a6, RIM_LIGHT_BASE_INTENSITY, 4.8, 2);
  rimLight.name = 'Gaunt Rim Light';
  rimLight.position.set(0, 1.55, 0.75);
  root.add(rimLight);

  let loaded = false;
  let dangerIntensity = 0;
  let currentState: ListenerState = 'DORMANT';
  let mixer: THREE.AnimationMixer | null = null;
  let activeAction: THREE.AnimationAction | null = null;
  let activeOneShot: THREE.AnimationAction | null = null;
  let activeClipName: string | null = null;
  let clipNames: string[] = [];
  const actions = new Map<string, THREE.AnimationAction>();
  let gauntMaterials: THREE.MeshStandardMaterial[] = [];

  const applyDanger = (intensity: number) => {
    dangerIntensity = Math.max(0, Math.min(1, intensity));
    placeholder.setDanger(dangerIntensity);
    rimLight.intensity = RIM_LIGHT_BASE_INTENSITY + dangerIntensity * RIM_LIGHT_DANGER_BOOST;
    const emissiveValue = BASE_EMISSIVE_INTENSITY + dangerIntensity * DANGER_EMISSIVE_BOOST;
    for (const mat of gauntMaterials) {
      mat.emissiveIntensity = emissiveValue;
    }
  };

  const transitionToAction = (
    name: string,
    timeScale: number,
    fadeDuration: number,
    loop: THREE.AnimationActionLoopStyles,
  ) => {
    const nextAction = actions.get(name);
    if (!nextAction) return;

    if (activeAction === nextAction && loop !== THREE.LoopOnce) {
      nextAction.setEffectiveTimeScale(timeScale);
      return;
    }

    const previous = activeAction;
    if (previous && previous !== nextAction) {
      previous.fadeOut(fadeDuration);
    }

    nextAction.reset();
    nextAction.setLoop(loop, loop === THREE.LoopOnce ? 1 : Infinity);
    nextAction.clampWhenFinished = loop === THREE.LoopOnce;
    nextAction.setEffectiveTimeScale(timeScale);
    nextAction.setEffectiveWeight(1);
    nextAction.fadeIn(fadeDuration);
    nextAction.play();

    activeAction = nextAction;
    activeClipName = name;
  };

  const playStateAnimation = (state: ListenerState, fadeDuration = FADE_DURATION) => {
    if (!mixer || clipNames.length === 0) return;
    const resolved = resolveListenerAnimation(clipNames, state);
    if (!resolved) return;
    transitionToAction(resolved.name, resolved.timeScale, fadeDuration, THREE.LoopRepeat);
  };

  const shouldLoad = options.autoLoad ?? (typeof window !== 'undefined' && typeof fetch === 'function');
  if (shouldLoad) {
    const modelUrl = options.modelUrl ?? '/Gaunt.glb';
    const targetHeight = options.targetHeight ?? LISTENER_DEFAULT_HEIGHT;
    const loader = new GLTFLoader();

    loader.load(
      modelUrl,
      (gltf) => {
        const gauntScene = gltf.scene;
        const normalized = normalizeGauntTransform(gauntScene, targetHeight);
        gauntMaterials = configureGauntScene(gauntScene);

        // Gaunt.glb faces +Z while Listener root convention in main.ts faces -Z.
        const modelPivot = new THREE.Group();
        modelPivot.name = 'Gaunt Pivot';
        modelPivot.rotation.y = Math.PI;
        modelPivot.add(gauntScene);

        root.add(modelPivot);
        root.updateMatrixWorld(true);
        const worldBox = new THREE.Box3().setFromObject(gauntScene);
        const computedSize = new THREE.Vector3();
        worldBox.getSize(computedSize);
        const worldPosition = new THREE.Vector3();
        root.getWorldPosition(worldPosition);
        placeholder.group.visible = false;
        loaded = true;

        mixer = new THREE.AnimationMixer(gauntScene);
        clipNames = gltf.animations.map((clip) => clip.name);
        for (const clip of gltf.animations) {
          actions.set(clip.name, mixer.clipAction(clip));
        }

        console.info('[ListenerModel] Loaded Gaunt.glb', {
          url: modelUrl,
          clips: clipNames,
          worldPosition: {
            x: Number(worldPosition.x.toFixed(3)),
            y: Number(worldPosition.y.toFixed(3)),
            z: Number(worldPosition.z.toFixed(3)),
          },
          computedHeight: Number(computedSize.y.toFixed(3)),
          minY: Number(worldBox.min.y.toFixed(3)),
          scale: Number(normalized.scale.toFixed(4)),
        });

        mixer.addEventListener('finished', (event) => {
          if (activeOneShot && event.action === activeOneShot) {
            activeOneShot = null;
            playStateAnimation(currentState, ONE_SHOT_FADE_OUT);
          }
        });

        applyDanger(dangerIntensity);
        playStateAnimation(currentState, 0);
      },
      undefined,
      (error) => {
        console.warn('[ListenerModel] Failed to load Gaunt.glb, keeping placeholder:', error);
      },
    );
  }

  return {
    root,
    get isLoaded() {
      return loaded;
    },
    setDanger: applyDanger,
    setState(state: ListenerState) {
      currentState = state;
      if (activeOneShot) return;
      playStateAnimation(state);
    },
    triggerAction(action: ListenerOneShotAction) {
      if (!mixer || clipNames.length === 0) return;
      const clipName = findClipByCandidates(clipNames, ACTION_CANDIDATES[action]);
      if (!clipName) return;
      if (activeOneShot && activeClipName === clipName) return;
      const targetAction = actions.get(clipName);
      if (!targetAction) return;
      activeOneShot = targetAction;
      transitionToAction(clipName, 1.0, ONE_SHOT_FADE_IN, THREE.LoopOnce);
    },
    update(delta: number) {
      if (!mixer || !Number.isFinite(delta) || delta <= 0) return;
      mixer.update(Math.min(delta, 0.1));
    },
  };
}
