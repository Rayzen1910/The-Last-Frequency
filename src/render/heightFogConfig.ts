import type { GameArea } from '../gameplay/SaveGame';

export interface AreaFogProfile {
  /** Base exponential distance fog density (mirrors THREE.FogExp2 density). */
  readonly baseDensity: number;
  /** Hex color for the primary night/ambient fog. */
  readonly baseColorHex: number;
  /** Hex color for the cooler, denser ground-hugging mist band. */
  readonly groundColorHex: number;
  /** World Y height (meters) below which ground fog reaches maximum thickness. */
  readonly baseHeight: number;
  /** Vertical exponential falloff rate (higher = hugs the ground more tightly). */
  readonly heightFalloff: number;
  /** Peak strength multiplier for the ground-hugging height fog layer. */
  readonly heightDensity: number;
  /** Distance scaling factor for how fast ground fog accumulates with depth. */
  readonly distanceScale: number;
  /** Upper bound on extra height fog opacity so silhouettes never flatten completely. */
  readonly maxHeightOpacity: number;
  /** Opacity multiplier for Desa Wanasetra ground mist planes in this area. */
  readonly mistOpacity: number;
}

export interface MutableFogState {
  baseDensity: number;
  baseR: number;
  baseG: number;
  baseB: number;
  groundR: number;
  groundG: number;
  groundB: number;
  baseHeight: number;
  heightFalloff: number;
  heightDensity: number;
  distanceScale: number;
  maxHeightOpacity: number;
  mistOpacity: number;
}

export interface FlashlightClearance {
  readonly clearNear: number;
  readonly clearFar: number;
}

export const DANGER_FOG_COLOR_HEX = 0x8b1e1e;

/**
 * Per-area night/height fog tuning.
 * Outdoor areas (Desa Wanasetra and Hutan Terlarang) carry noticeably thicker,
 * lower-lying mist than sheltered indoor spaces (Stasiun Radio, Fasilitas ECHO).
 */
export const AREA_FOG_PROFILES: Readonly<Record<GameArea, AreaFogProfile>> = Object.freeze({
  'radio-station': Object.freeze({
    baseDensity: 0.014,
    baseColorHex: 0x060a0e,
    groundColorHex: 0x0a1015,
    baseHeight: 0.08,
    heightFalloff: 0.88,
    heightDensity: 0.13,
    distanceScale: 0.045,
    maxHeightOpacity: 0.22,
    mistOpacity: 0.14,
  }),
  village: Object.freeze({
    baseDensity: 0.022,
    baseColorHex: 0x070b10,
    groundColorHex: 0x0c1318,
    baseHeight: 0.2,
    heightFalloff: 0.54,
    heightDensity: 0.28,
    distanceScale: 0.06,
    maxHeightOpacity: 0.36,
    mistOpacity: 0.48,
  }),
  forest: Object.freeze({
    baseDensity: 0.026,
    baseColorHex: 0x05080b,
    groundColorHex: 0x0a1016,
    baseHeight: 0.24,
    heightFalloff: 0.5,
    heightDensity: 0.32,
    distanceScale: 0.066,
    maxHeightOpacity: 0.42,
    mistOpacity: 0.56,
  }),
  facility: Object.freeze({
    baseDensity: 0.015,
    baseColorHex: 0x06090d,
    groundColorHex: 0x0b1116,
    baseHeight: 0.06,
    heightFalloff: 0.86,
    heightDensity: 0.15,
    distanceScale: 0.048,
    maxHeightOpacity: 0.24,
    mistOpacity: 0.12,
  }),
});

export function getAreaFogProfile(area: GameArea): AreaFogProfile {
  return AREA_FOG_PROFILES[area];
}

export function getEffectiveFogProfile(
  area: GameArea,
  fogDensityScale: number,
): AreaFogProfile {
  const base = AREA_FOG_PROFILES[area];
  const safeScale =
    Number.isFinite(fogDensityScale) && fogDensityScale > 0
      ? Math.max(0.5, Math.min(2.0, fogDensityScale))
      : 1.0;

  return {
    ...base,
    baseDensity: base.baseDensity * safeScale,
    heightDensity: Math.min(0.95, base.heightDensity * safeScale),
    maxHeightOpacity: Math.min(0.82, base.maxHeightOpacity * Math.sqrt(safeScale)),
  };
}

export function getFlashlightClearance(flashlightOn: boolean): FlashlightClearance {
  if (flashlightOn) {
    // Keep the immediate flashlight throw sharp and legible on walls and ground.
    return { clearNear: 2.4, clearFar: 10.5 };
  }
  // When flashlight is off, ground mist feels closer and more oppressive.
  return { clearNear: 0.9, clearFar: 5.8 };
}

function hexToLinearChannel(hex: number, shift: number): number {
  return ((hex >> shift) & 0xff) / 255;
}

export function createFogState(profile: AreaFogProfile): MutableFogState {
  return {
    baseDensity: profile.baseDensity,
    baseR: hexToLinearChannel(profile.baseColorHex, 16),
    baseG: hexToLinearChannel(profile.baseColorHex, 8),
    baseB: hexToLinearChannel(profile.baseColorHex, 0),
    groundR: hexToLinearChannel(profile.groundColorHex, 16),
    groundG: hexToLinearChannel(profile.groundColorHex, 8),
    groundB: hexToLinearChannel(profile.groundColorHex, 0),
    baseHeight: profile.baseHeight,
    heightFalloff: profile.heightFalloff,
    heightDensity: profile.heightDensity,
    distanceScale: profile.distanceScale,
    maxHeightOpacity: profile.maxHeightOpacity,
    mistOpacity: profile.mistOpacity,
  };
}

function lerp(current: number, target: number, alpha: number): number {
  return current + (target - current) * alpha;
}

/**
 * Exponentially eases the active fog state toward the target area profile.
 * Safe for dt <= 0 or very large frame spikes.
 */
export function smoothFogState(
  state: MutableFogState,
  target: AreaFogProfile,
  dt: number,
  speed = 1.6,
): void {
  if (!Number.isFinite(dt) || dt <= 0) {
    return;
  }
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1.6;
  const alpha = 1 - Math.exp(-safeSpeed * Math.min(dt, 0.25));

  state.baseDensity = lerp(state.baseDensity, target.baseDensity, alpha);
  state.baseR = lerp(state.baseR, hexToLinearChannel(target.baseColorHex, 16), alpha);
  state.baseG = lerp(state.baseG, hexToLinearChannel(target.baseColorHex, 8), alpha);
  state.baseB = lerp(state.baseB, hexToLinearChannel(target.baseColorHex, 0), alpha);
  state.groundR = lerp(state.groundR, hexToLinearChannel(target.groundColorHex, 16), alpha);
  state.groundG = lerp(state.groundG, hexToLinearChannel(target.groundColorHex, 8), alpha);
  state.groundB = lerp(state.groundB, hexToLinearChannel(target.groundColorHex, 0), alpha);
  state.baseHeight = lerp(state.baseHeight, target.baseHeight, alpha);
  state.heightFalloff = lerp(state.heightFalloff, target.heightFalloff, alpha);
  state.heightDensity = lerp(state.heightDensity, target.heightDensity, alpha);
  state.distanceScale = lerp(state.distanceScale, target.distanceScale, alpha);
  state.maxHeightOpacity = lerp(state.maxHeightOpacity, target.maxHeightOpacity, alpha);
  state.mistOpacity = lerp(state.mistOpacity, target.mistOpacity, alpha);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const span = edge1 - edge0;
  if (Math.abs(span) <= 1e-6) {
    return x >= edge1 ? 1 : 0;
  }
  const t = Math.max(0, Math.min(1, (x - edge0) / span));
  return t * t * (3 - 2 * t);
}

export interface HeightFogSampleParams {
  readonly baseHeight: number;
  readonly heightFalloff: number;
  readonly heightDensity: number;
  readonly distanceScale: number;
  readonly maxHeightOpacity: number;
  readonly clearNear: number;
  readonly clearFar: number;
}

/**
 * Pure reference implementation matching the fragment shader height-fog curve.
 */
export function computeHeightFogFactor(
  worldY: number,
  distance: number,
  params: HeightFogSampleParams,
): number {
  if (!Number.isFinite(worldY) || !Number.isFinite(distance) || distance <= 0) {
    return 0;
  }
  const heightAboveBase = Math.max(0, worldY - params.baseHeight);
  const heightMask = Math.exp(-heightAboveBase * Math.max(0, params.heightFalloff));
  const scaledDist = distance * Math.max(0, params.distanceScale);
  const distanceMask = 1 - Math.exp(-(scaledDist * scaledDist));
  const clearMask = smoothstep(params.clearNear, params.clearFar, distance);
  const raw = heightMask * distanceMask * Math.max(0, params.heightDensity) * clearMask;
  const maxOpacity = Math.max(0, Math.min(1, params.maxHeightOpacity));
  return Math.max(0, Math.min(maxOpacity, raw));
}
