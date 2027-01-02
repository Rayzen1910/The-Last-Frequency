import * as THREE from 'three';
import type { GameArea } from '../gameplay/SaveGame';
import type { RenderQualityPreset } from './quality';
import {
  createParticleState,
  createSeededRandom,
  getParticleBudget,
  updateParticleState,
  type MutableParticleState,
  type ParticleBudget,
  type SparkEmitterDef,
} from './particleConfig';

export interface GpuParticlesUpdateParams {
  readonly dt: number;
  readonly clock: number;
  readonly area: GameArea;
  readonly playerPosition: THREE.Vector3;
  readonly flashlightOn: boolean;
  readonly flashlightIntensityFactor: number;
  readonly flashlightPosition: THREE.Vector3;
  readonly flashlightDirection: THREE.Vector3;
  readonly neonFlickering: boolean;
  readonly generatorOn: boolean;
  readonly reducedMotion: boolean;
}

const RAIN_WIDTH = 26;
const RAIN_DEPTH = 26;
const RAIN_HEIGHT = 11.5;

const DUST_WIDTH = 11;
const DUST_DEPTH = 11;
const DUST_HEIGHT = 4.2;

const RAIN_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uCenter;
uniform vec3 uVolume;
uniform float uIntensity;
uniform vec2 uWind;

attribute vec3 aOffset;
attribute vec3 aParams;
attribute float aIsHead;

varying float vAlpha;

void main() {
  float speed = aParams.x;
  float streakLen = aParams.y;
  float baseAlpha = aParams.z;

  vec3 p = aOffset;
  p.x = mod(p.x - uCenter.x + uVolume.x * 0.5, uVolume.x) - uVolume.x * 0.5 + uCenter.x;
  p.z = mod(p.z - uCenter.z + uVolume.z * 0.5, uVolume.z) - uVolume.z * 0.5 + uCenter.z;
  p.y = mod(p.y - uTime * speed, uVolume.y);

  // Subtle slant along the wind vector for the bottom tip of each rain streak.
  p.x += uWind.x * aIsHead * streakLen;
  p.z += uWind.y * aIsHead * streakLen;
  p.y -= aIsHead * streakLen;

  vec2 delta = p.xz - uCenter.xz;
  float edgeDist = length(delta / (uVolume.xz * 0.5));
  float edgeFade = 1.0 - smoothstep(0.62, 1.0, edgeDist);
  float heightFade = smoothstep(0.0, 0.45, p.y) * (1.0 - smoothstep(uVolume.y - 1.4, uVolume.y, p.y));
  float headFade = mix(0.32, 1.0, aIsHead);

  vAlpha = baseAlpha * edgeFade * heightFade * headFade * uIntensity;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const RAIN_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;

void main() {
  if (vAlpha <= 0.004) discard;
  gl_FragColor = vec4(uColor, vAlpha);
}
`;

const DUST_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uCenter;
uniform vec3 uVolume;
uniform float uDensity;
uniform float uPointSizeScale;
uniform float uPixelRatio;
uniform vec3 uFlashlightPos;
uniform vec3 uFlashlightDir;
uniform float uFlashlightStrength;
uniform float uFlashlightRange;
uniform float uFlashlightCosInner;
uniform float uFlashlightCosOuter;

attribute vec3 aOffset;
attribute vec3 aDrift;
attribute vec2 aParams;

varying float vAlpha;

void main() {
  vec3 p = aOffset;
  p.x = mod(p.x - uCenter.x + uVolume.x * 0.5, uVolume.x) - uVolume.x * 0.5 + uCenter.x;
  p.z = mod(p.z - uCenter.z + uVolume.z * 0.5, uVolume.z) - uVolume.z * 0.5 + uCenter.z;
  p.y = mod(p.y - (uCenter.y - 1.2) + uVolume.y * 0.5, uVolume.y) - uVolume.y * 0.5 + (uCenter.y - 1.2);
  p.y = max(0.12, p.y);

  float phase = aDrift.z;
  p.x += sin(uTime * aDrift.x + phase) * 0.28;
  p.y += sin(uTime * aDrift.y + phase * 1.7) * 0.16;
  p.z += cos(uTime * aDrift.x * 0.85 + phase * 1.3) * 0.26;

  vec3 toParticle = p - uFlashlightPos;
  float dist = length(toParticle);
  vec3 dirToParticle = toParticle / max(dist, 0.0001);
  float cosAngle = dot(dirToParticle, normalize(uFlashlightDir));

  float coneMask = smoothstep(uFlashlightCosOuter, uFlashlightCosInner, cosAngle);
  float nearFade = smoothstep(0.25, 1.1, dist);
  float distNorm = dist / max(uFlashlightRange, 0.001);
  float distFade = max(0.0, 1.0 - distNorm * distNorm);
  float beam = coneMask * nearFade * distFade * uFlashlightStrength;

  float baseAlpha = aParams.y;
  vAlpha = baseAlpha * beam * uDensity;

  vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
  float rawSize = aParams.x * uPointSizeScale * uPixelRatio * (10.0 / max(-mvPos.z, 0.6));
  gl_PointSize = vAlpha > 0.004 ? clamp(rawSize, 1.5, 9.5) : 0.0;
  gl_Position = projectionMatrix * mvPos;
}
`;

const DUST_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;

void main() {
  if (vAlpha <= 0.004) discard;
  vec2 centered = gl_PointCoord - vec2(0.5);
  float r = length(centered);
  if (r > 0.5) discard;
  float soft = pow(max(0.0, 1.0 - r * 2.0), 1.85);
  gl_FragColor = vec4(uColor, vAlpha * soft);
}
`;

const SPARK_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uNeonActivity;
uniform float uGeneratorActivity;
uniform float uPointSizeScale;
uniform float uPixelRatio;

attribute vec3 aOrigin;
attribute vec3 aVelocity;
attribute vec3 aLife;
attribute float aPhase;
attribute float aKind;

varying float vAlpha;
varying vec3 vColor;

void main() {
  float activity = aKind < 0.5 ? uNeonActivity : uGeneratorActivity;
  float rate = aLife.x;
  float maxDuration = aLife.y;
  float baseSize = aLife.z;

  float cycle = fract(uTime * rate + aPhase);
  float activeSpan = aKind < 0.5 ? 0.24 : 0.42;

  if (activity <= 0.01 || cycle > activeSpan) {
    vAlpha = 0.0;
    vColor = vec3(0.0);
    gl_PointSize = 0.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  float normAge = cycle / activeSpan;
  float age = normAge * maxDuration;

  vec3 pos = aOrigin + aVelocity * age;
  pos.y -= 3.8 * age * age;

  float fade = (1.0 - normAge) * (1.0 - normAge);
  vAlpha = fade * activity * (aKind < 0.5 ? 0.92 : 0.85);
  vColor = aKind < 0.5
    ? mix(vec3(0.68, 0.94, 0.90), vec3(0.96, 1.0, 0.98), 1.0 - normAge)
    : mix(vec3(0.96, 0.54, 0.22), vec3(1.0, 0.86, 0.56), 1.0 - normAge);

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  float rawSize = baseSize * uPointSizeScale * uPixelRatio * (11.0 / max(-mvPos.z, 0.6));
  gl_PointSize = clamp(rawSize, 1.6, 8.0);
  gl_Position = projectionMatrix * mvPos;
}
`;

const SPARK_FRAGMENT_SHADER = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;

void main() {
  if (vAlpha <= 0.01) discard;
  vec2 centered = gl_PointCoord - vec2(0.5);
  float r = length(centered);
  if (r > 0.5) discard;
  float core = pow(max(0.0, 1.0 - r * 2.0), 2.2);
  gl_FragColor = vec4(vColor, vAlpha * core);
}
`;

/**
 * Lightweight GPU-driven ambient particle system for THE LAST FREQUENCY:
 * - Thin outdoor rain streaks (LineSegments, wrapped on GPU around player)
 * - Floating dust motes revealed inside the flashlight cone (Points, GPU drift + spotlight mask)
 * - Subtle sparks at flickering neon tubes and generators (Points, GPU burst arcs)
 *
 * Total draw calls: at most 3 (and rain/sparks hide automatically when inactive).
 * Zero per-frame CPU particle iteration or buffer uploads.
 */
export class GpuParticles {
  private readonly scene: THREE.Scene;
  private readonly group = new THREE.Group();
  private readonly emitters: readonly SparkEmitterDef[];
  private readonly state: MutableParticleState;
  private budget: ParticleBudget;
  private pixelRatio = 1;
  private simTime = 0;

  private rainMesh: THREE.LineSegments | null = null;
  private rainMaterial: THREE.ShaderMaterial | null = null;
  private dustMesh: THREE.Points | null = null;
  private dustMaterial: THREE.ShaderMaterial | null = null;
  private sparkMesh: THREE.Points | null = null;
  private sparkMaterial: THREE.ShaderMaterial | null = null;

  constructor(
    scene: THREE.Scene,
    initialArea: GameArea,
    preset: RenderQualityPreset,
    emitters: readonly SparkEmitterDef[],
    pixelRatio = 1,
  ) {
    this.scene = scene;
    this.emitters = emitters;
    this.budget = getParticleBudget(preset);
    this.pixelRatio = Math.max(1, Math.min(2, pixelRatio));
    this.state = createParticleState(initialArea);
    this.group.name = 'gpu-ambient-particles';

    this.buildLayers();
    this.scene.add(this.group);
  }

  private buildLayers(): void {
    this.disposeLayers();
    this.buildRain(this.budget.rainCount);
    this.buildDust(this.budget.dustCount);
    this.buildSparks(this.budget.sparksPerEmitter);
  }

  private buildRain(count: number): void {
    const rng = createSeededRandom(200901);
    const vertexCount = count * 2;
    const dummyPositions = new Float32Array(vertexCount * 3);
    const offsets = new Float32Array(vertexCount * 3);
    const params = new Float32Array(vertexCount * 3);
    const isHead = new Float32Array(vertexCount);

    for (let i = 0; i < count; i += 1) {
      const ox = (rng() - 0.5) * RAIN_WIDTH;
      const oy = rng() * RAIN_HEIGHT;
      const oz = (rng() - 0.5) * RAIN_DEPTH;
      const speed = 10.5 + rng() * 5.0;
      const length = 0.42 + rng() * 0.34;
      const alpha = 0.14 + rng() * 0.14;

      for (let v = 0; v < 2; v += 1) {
        const idx = i * 2 + v;
        offsets[idx * 3] = ox;
        offsets[idx * 3 + 1] = oy;
        offsets[idx * 3 + 2] = oz;

        params[idx * 3] = speed;
        params[idx * 3 + 1] = length;
        params[idx * 3 + 2] = alpha;

        isHead[idx] = v;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(dummyPositions, 3));
    geometry.setAttribute('aOffset', new THREE.BufferAttribute(offsets, 3));
    geometry.setAttribute('aParams', new THREE.BufferAttribute(params, 3));
    geometry.setAttribute('aIsHead', new THREE.BufferAttribute(isHead, 1));

    const material = new THREE.ShaderMaterial({
      vertexShader: RAIN_VERTEX_SHADER,
      fragmentShader: RAIN_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uVolume: { value: new THREE.Vector3(RAIN_WIDTH, RAIN_HEIGHT, RAIN_DEPTH) },
        uIntensity: { value: this.state.rainIntensity },
        uWind: { value: new THREE.Vector2(0.14, 0.08) },
        uColor: { value: new THREE.Color(0x8ea4b2) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    const lines = new THREE.LineSegments(geometry, material);
    lines.name = 'gpu-rain-particles';
    lines.frustumCulled = false;
    lines.renderOrder = 3;
    lines.raycast = () => undefined;
    lines.visible = this.state.rainIntensity > 0.005;

    this.rainMesh = lines;
    this.rainMaterial = material;
    this.group.add(lines);
  }

  private buildDust(count: number): void {
    const rng = createSeededRandom(200902);
    const dummyPositions = new Float32Array(count * 3);
    const offsets = new Float32Array(count * 3);
    const drift = new Float32Array(count * 3);
    const params = new Float32Array(count * 2);

    for (let i = 0; i < count; i += 1) {
      offsets[i * 3] = (rng() - 0.5) * DUST_WIDTH;
      offsets[i * 3 + 1] = rng() * DUST_HEIGHT;
      offsets[i * 3 + 2] = (rng() - 0.5) * DUST_DEPTH;

      drift[i * 3] = 0.22 + rng() * 0.35;
      drift[i * 3 + 1] = 0.16 + rng() * 0.28;
      drift[i * 3 + 2] = rng() * Math.PI * 2;

      params[i * 2] = 0.85 + rng() * 1.15;
      params[i * 2 + 1] = 0.26 + rng() * 0.28;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(dummyPositions, 3));
    geometry.setAttribute('aOffset', new THREE.BufferAttribute(offsets, 3));
    geometry.setAttribute('aDrift', new THREE.BufferAttribute(drift, 3));
    geometry.setAttribute('aParams', new THREE.BufferAttribute(params, 2));

    const material = new THREE.ShaderMaterial({
      vertexShader: DUST_VERTEX_SHADER,
      fragmentShader: DUST_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uVolume: { value: new THREE.Vector3(DUST_WIDTH, DUST_HEIGHT, DUST_DEPTH) },
        uDensity: { value: this.state.dustDensity },
        uPointSizeScale: { value: this.budget.pointSizeScale },
        uPixelRatio: { value: this.pixelRatio },
        uFlashlightPos: { value: new THREE.Vector3() },
        uFlashlightDir: { value: new THREE.Vector3(0, 0, -1) },
        uFlashlightStrength: { value: 0 },
        uFlashlightRange: { value: 14.5 },
        uFlashlightCosInner: { value: Math.cos(0.16) },
        uFlashlightCosOuter: { value: Math.cos(0.32) },
        uColor: { value: new THREE.Color(0xcad8cf) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    points.name = 'gpu-dust-particles';
    points.frustumCulled = false;
    points.renderOrder = 4;
    points.raycast = () => undefined;

    this.dustMesh = points;
    this.dustMaterial = material;
    this.group.add(points);
  }

  private buildSparks(perEmitter: number): void {
    const total = this.emitters.length * perEmitter;
    if (total <= 0) {
      return;
    }

    const rng = createSeededRandom(200903);
    const dummyPositions = new Float32Array(total * 3);
    const origins = new Float32Array(total * 3);
    const velocities = new Float32Array(total * 3);
    const lives = new Float32Array(total * 3);
    const phases = new Float32Array(total);
    const kinds = new Float32Array(total);

    let cursor = 0;
    for (const emitter of this.emitters) {
      const isGenerator = emitter.kind === 'generator';
      for (let i = 0; i < perEmitter; i += 1) {
        const angle = rng() * Math.PI * 2;
        const speed = isGenerator ? 0.65 + rng() * 1.15 : 0.35 + rng() * 0.72;
        const jitterX = (rng() - 0.5) * (isGenerator ? 0.45 : 0.85);
        const jitterZ = (rng() - 0.5) * (isGenerator ? 0.35 : 0.14);

        origins[cursor * 3] = emitter.x + jitterX;
        origins[cursor * 3 + 1] = emitter.y;
        origins[cursor * 3 + 2] = emitter.z + jitterZ;

        velocities[cursor * 3] = Math.cos(angle) * speed;
        velocities[cursor * 3 + 1] = isGenerator ? 0.9 + rng() * 1.1 : -0.15 + rng() * 0.6;
        velocities[cursor * 3 + 2] = Math.sin(angle) * speed;

        lives[cursor * 3] = isGenerator ? 0.55 + rng() * 0.55 : 0.35 + rng() * 0.48;
        lives[cursor * 3 + 1] = isGenerator ? 0.52 + rng() * 0.25 : 0.38 + rng() * 0.22;
        lives[cursor * 3 + 2] = isGenerator ? 1.15 + rng() * 0.65 : 0.95 + rng() * 0.55;

        phases[cursor] = rng();
        kinds[cursor] = isGenerator ? 1.0 : 0.0;
        cursor += 1;
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(dummyPositions, 3));
    geometry.setAttribute('aOrigin', new THREE.BufferAttribute(origins, 3));
    geometry.setAttribute('aVelocity', new THREE.BufferAttribute(velocities, 3));
    geometry.setAttribute('aLife', new THREE.BufferAttribute(lives, 3));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1));

    const material = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERTEX_SHADER,
      fragmentShader: SPARK_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uNeonActivity: { value: this.state.neonSparkActivity },
        uGeneratorActivity: { value: this.state.generatorSparkActivity },
        uPointSizeScale: { value: this.budget.pointSizeScale },
        uPixelRatio: { value: this.pixelRatio },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    points.name = 'gpu-spark-particles';
    points.frustumCulled = false;
    points.renderOrder = 5;
    points.raycast = () => undefined;

    this.sparkMesh = points;
    this.sparkMaterial = material;
    this.group.add(points);
  }

  public setQuality(preset: RenderQualityPreset, pixelRatio = 1): void {
    const nextBudget = getParticleBudget(preset);
    this.pixelRatio = Math.max(1, Math.min(2, pixelRatio));
    if (
      nextBudget.rainCount !== this.budget.rainCount ||
      nextBudget.dustCount !== this.budget.dustCount ||
      nextBudget.sparksPerEmitter !== this.budget.sparksPerEmitter
    ) {
      this.budget = nextBudget;
      this.buildLayers();
      return;
    }
    this.budget = nextBudget;
    if (this.dustMaterial) {
      this.dustMaterial.uniforms.uPointSizeScale.value = this.budget.pointSizeScale;
      this.dustMaterial.uniforms.uPixelRatio.value = this.pixelRatio;
    }
    if (this.sparkMaterial) {
      this.sparkMaterial.uniforms.uPointSizeScale.value = this.budget.pointSizeScale;
      this.sparkMaterial.uniforms.uPixelRatio.value = this.pixelRatio;
    }
  }

  public update(params: GpuParticlesUpdateParams): void {
    updateParticleState(
      this.state,
      params.area,
      params.dt,
      params.neonFlickering,
      params.generatorOn,
      params.reducedMotion,
    );

    const timeScale = params.reducedMotion ? 0.25 : 1.0;
    if (Number.isFinite(params.dt) && params.dt > 0) {
      this.simTime += Math.min(params.dt, 0.1) * timeScale;
    }

    if (this.rainMesh && this.rainMaterial) {
      const visible = this.state.rainIntensity > 0.005;
      this.rainMesh.visible = visible;
      if (visible) {
        this.rainMaterial.uniforms.uTime.value = this.simTime;
        this.rainMaterial.uniforms.uCenter.value.copy(params.playerPosition);
        this.rainMaterial.uniforms.uIntensity.value = this.state.rainIntensity;
      }
    }

    if (this.dustMesh && this.dustMaterial) {
      const strength = params.flashlightOn ? Math.max(0, Math.min(1.5, params.flashlightIntensityFactor)) : 0;
      const visible = strength > 0.01 && this.state.dustDensity > 0.01;
      this.dustMesh.visible = visible;
      if (visible) {
        this.dustMaterial.uniforms.uTime.value = this.simTime;
        this.dustMaterial.uniforms.uCenter.value.copy(params.playerPosition);
        this.dustMaterial.uniforms.uDensity.value = this.state.dustDensity;
        this.dustMaterial.uniforms.uFlashlightPos.value.copy(params.flashlightPosition);
        this.dustMaterial.uniforms.uFlashlightDir.value.copy(params.flashlightDirection);
        this.dustMaterial.uniforms.uFlashlightStrength.value = strength;
      }
    }

    if (this.sparkMesh && this.sparkMaterial) {
      const active = this.state.neonSparkActivity > 0.01 || this.state.generatorSparkActivity > 0.01;
      this.sparkMesh.visible = active;
      if (active) {
        this.sparkMaterial.uniforms.uTime.value = this.simTime;
        this.sparkMaterial.uniforms.uNeonActivity.value = this.state.neonSparkActivity;
        this.sparkMaterial.uniforms.uGeneratorActivity.value = this.state.generatorSparkActivity;
      }
    }
  }

  private disposeLayers(): void {
    if (this.rainMesh) {
      this.rainMesh.geometry.dispose();
      this.rainMaterial?.dispose();
      this.group.remove(this.rainMesh);
      this.rainMesh = null;
      this.rainMaterial = null;
    }
    if (this.dustMesh) {
      this.dustMesh.geometry.dispose();
      this.dustMaterial?.dispose();
      this.group.remove(this.dustMesh);
      this.dustMesh = null;
      this.dustMaterial = null;
    }
    if (this.sparkMesh) {
      this.sparkMesh.geometry.dispose();
      this.sparkMaterial?.dispose();
      this.group.remove(this.sparkMesh);
      this.sparkMesh = null;
      this.sparkMaterial = null;
    }
  }

  public dispose(): void {
    this.disposeLayers();
    this.scene.remove(this.group);
  }
}
