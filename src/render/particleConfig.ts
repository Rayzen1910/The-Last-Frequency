import type { GameArea } from '../gameplay/SaveGame';
import type { RenderQualityPreset } from './quality';

export interface ParticleBudget {
  /** Number of GPU rain streak line segments rendered in outdoor areas. */
  readonly rainCount: number;
  /** Number of floating dust motes rendered inside the player's local volume. */
  readonly dustCount: number;
  /** Number of spark particles distributed across each neon/generator emitter. */
  readonly sparksPerEmitter: number;
  /** Multiplier for GLSL gl_PointSize to stay balanced across pixel densities. */
  readonly pointSizeScale: number;
}

export interface AreaParticleProfile {
  /** Target rain intensity [0..1] for this area. Indoor areas stay at 0. */
  readonly rainIntensity: number;
  /** Target ambient dust density [0..1] revealed under the flashlight beam. */
  readonly dustDensity: number;
  /** Baseline neon flicker spark activity [0..1]. */
  readonly neonSparkBase: number;
}

export interface SparkEmitterDef {
  readonly kind: 'neon' | 'generator';
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface MutableParticleState {
  rainIntensity: number;
  dustDensity: number;
  neonSparkActivity: number;
  generatorSparkActivity: number;
}

export const PARTICLE_BUDGETS: Readonly<Record<RenderQualityPreset, ParticleBudget>> = Object.freeze({
  low: Object.freeze({
    rainCount: 320,
    dustCount: 160,
    sparksPerEmitter: 10,
    pointSizeScale: 1.0,
  }),
  medium: Object.freeze({
    rainCount: 620,
    dustCount: 340,
    sparksPerEmitter: 16,
    pointSizeScale: 1.0,
  }),
  high: Object.freeze({
    rainCount: 1050,
    dustCount: 540,
    sparksPerEmitter: 24,
    pointSizeScale: 1.15,
  }),
});

/**
 * Per-area particle tuning.
 * Rain only falls outdoors (Desa Wanasetra and Hutan Terlarang).
 * Dust is slightly thicker in dusty indoor spaces (Stasiun Radio, Fasilitas ECHO).
 */
export const AREA_PARTICLE_PROFILES: Readonly<Record<GameArea, AreaParticleProfile>> = Object.freeze({
  'radio-station': Object.freeze({
    rainIntensity: 0.0,
    dustDensity: 1.0,
    neonSparkBase: 0.35,
  }),
  village: Object.freeze({
    rainIntensity: 0.85,
    dustDensity: 0.45,
    neonSparkBase: 0.12,
  }),
  forest: Object.freeze({
    rainIntensity: 1.0,
    dustDensity: 0.35,
    neonSparkBase: 0.05,
  }),
  facility: Object.freeze({
    rainIntensity: 0.0,
    dustDensity: 0.9,
    neonSparkBase: 0.4,
  }),
});

export function getParticleBudget(preset: RenderQualityPreset): ParticleBudget {
  return PARTICLE_BUDGETS[preset];
}

export function getAreaParticleProfile(area: GameArea): AreaParticleProfile {
  return AREA_PARTICLE_PROFILES[area];
}

export function createParticleState(area: GameArea): MutableParticleState {
  const profile = getAreaParticleProfile(area);
  return {
    rainIntensity: profile.rainIntensity,
    dustDensity: profile.dustDensity,
    neonSparkActivity: profile.neonSparkBase,
    generatorSparkActivity: 0,
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function lerp(current: number, target: number, alpha: number): number {
  return current + (target - current) * alpha;
}

/**
 * Exponentially eases active particle intensities toward target area & gameplay states.
 * Safe for dt <= 0 or NaN/huge frame spikes.
 */
export function updateParticleState(
  state: MutableParticleState,
  area: GameArea,
  dt: number,
  neonFlickering: boolean,
  generatorOn: boolean,
  reducedMotion: boolean,
): void {
  if (!Number.isFinite(dt) || dt <= 0) {
    return;
  }

  const profile = getAreaParticleProfile(area);
  const clampedDt = Math.min(dt, 0.25);
  const envAlpha = 1 - Math.exp(-1.8 * clampedDt);
  const sparkAlpha = 1 - Math.exp(-7.5 * clampedDt);

  const rainTarget = reducedMotion ? profile.rainIntensity * 0.45 : profile.rainIntensity;
  const dustTarget = reducedMotion ? profile.dustDensity * 0.55 : profile.dustDensity;
  const neonTarget = reducedMotion
    ? 0.08
    : neonFlickering
      ? 1.0
      : profile.neonSparkBase;
  const genTarget = !generatorOn ? 0.0 : reducedMotion ? 0.2 : 0.85;

  state.rainIntensity = clamp01(lerp(state.rainIntensity, rainTarget, envAlpha));
  state.dustDensity = clamp01(lerp(state.dustDensity, dustTarget, envAlpha));
  state.neonSparkActivity = clamp01(lerp(state.neonSparkActivity, neonTarget, sparkAlpha));
  state.generatorSparkActivity = clamp01(lerp(state.generatorSparkActivity, genTarget, sparkAlpha));
}

/**
 * Deterministic mulberry32 PRNG for reproducible particle layouts without Math.random().
 */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pure reference implementation matching the GLSL flashlight cone dust illumination curve.
 */
export function computeDustBeamFactor(
  distance: number,
  cosAngle: number,
  range: number,
  cosInner: number,
  cosOuter: number,
): number {
  if (
    !Number.isFinite(distance) ||
    !Number.isFinite(cosAngle) ||
    !Number.isFinite(range) ||
    range <= 0 ||
    distance <= 0.15 ||
    distance >= range
  ) {
    return 0;
  }

  const smoothstep = (edge0: number, edge1: number, x: number): number => {
    const span = edge1 - edge0;
    if (Math.abs(span) <= 1e-6) return x >= edge1 ? 1 : 0;
    const t = clamp01((x - edge0) / span);
    return t * t * (3 - 2 * t);
  };

  const coneMask = smoothstep(cosOuter, cosInner, cosAngle);
  const nearFade = smoothstep(0.25, 1.1, distance);
  const distNorm = distance / range;
  const distFade = Math.max(0, 1 - distNorm * distNorm);
  return clamp01(coneMask * nearFade * distFade);
}
