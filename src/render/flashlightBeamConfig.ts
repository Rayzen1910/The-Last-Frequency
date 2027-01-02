import type { GameArea } from '../gameplay/SaveGame';
import type { RenderQualityPreset } from './quality';

export interface AreaBeamProfile {
  /** Base additive opacity of the outer volumetric fog shaft (kept low to prevent glare). */
  readonly outerOpacity: number;
  /** Base additive opacity of the tighter inner beam core on medium/high presets. */
  readonly coreOpacity: number;
  /** Hex color for the outer scattered mist cone. */
  readonly beamColorHex: number;
  /** Hex color for the tighter inner core cone. */
  readonly coreColorHex: number;
  /** Relative atmospheric mist scattering density [0..1] modulating wisps. */
  readonly mistDensity: number;
}

export interface FlashlightBeamQuality {
  /** Radial cylinder segments for the truncated cone mesh. */
  readonly radialSegments: number;
  /** Whether to render the subtle inner hot-spot core cone. */
  readonly includeCore: boolean;
  /** Overall opacity multiplier for the quality preset. */
  readonly opacityScale: number;
  /** Subtle animated mist-wisp modulation strength (0 disables animation). */
  readonly shimmerStrength: number;
}

export interface MutableBeamState {
  outerOpacity: number;
  coreOpacity: number;
  outerR: number;
  outerG: number;
  outerB: number;
  coreR: number;
  coreG: number;
  coreB: number;
  mistDensity: number;
}

export interface VolumetricShaftParams {
  /** Normalized position [0..1] along the beam where the near-lens fade reaches 1. */
  readonly nearFadeEnd: number;
  /** Exponential falloff exponent from the lens toward the far end of the cone. */
  readonly axialFalloff: number;
  /** Fresnel-like view-normal power controlling radial edge softness. */
  readonly edgePower: number;
}

/** Upper opacity guard so the additive shaft stays wispy and never obstructs vision. */
export const MAX_SHAFT_OPACITY = 0.075;

export const FLASHLIGHT_BEAM_DIMENSIONS = Object.freeze({
  mountOffsetZ: -0.26,
  outerNearRadius: 0.11,
  outerFarRadius: 2.55,
  outerLength: 13.5,
  coreNearRadius: 0.06,
  coreFarRadius: 1.05,
  coreLength: 10.5,
});

export const FLASHLIGHT_BEAM_QUALITY: Readonly<Record<RenderQualityPreset, FlashlightBeamQuality>> =
  Object.freeze({
    low: Object.freeze({
      radialSegments: 16,
      includeCore: false,
      opacityScale: 0.78,
      shimmerStrength: 0.0,
    }),
    medium: Object.freeze({
      radialSegments: 24,
      includeCore: true,
      opacityScale: 1.0,
      shimmerStrength: 0.14,
    }),
    high: Object.freeze({
      radialSegments: 32,
      includeCore: true,
      opacityScale: 1.08,
      shimmerStrength: 0.18,
    }),
  });

/**
 * Per-area volumetric shaft profiles.
 * Outdoor night areas (Desa Wanasetra, Hutan Terlarang) carry thicker scattered haze
 * than enclosed indoor spaces (Stasiun Radio, Fasilitas ECHO).
 */
export const AREA_BEAM_PROFILES: Readonly<Record<GameArea, AreaBeamProfile>> = Object.freeze({
  'radio-station': Object.freeze({
    outerOpacity: 0.032,
    coreOpacity: 0.02,
    beamColorHex: 0x9eb8b1,
    coreColorHex: 0xcfe0d8,
    mistDensity: 0.35,
  }),
  village: Object.freeze({
    outerOpacity: 0.048,
    coreOpacity: 0.028,
    beamColorHex: 0x90adb4,
    coreColorHex: 0xcadcd8,
    mistDensity: 0.85,
  }),
  forest: Object.freeze({
    outerOpacity: 0.056,
    coreOpacity: 0.032,
    beamColorHex: 0x89a8ad,
    coreColorHex: 0xc6dad4,
    mistDensity: 1.0,
  }),
  facility: Object.freeze({
    outerOpacity: 0.036,
    coreOpacity: 0.022,
    beamColorHex: 0x96b0ae,
    coreColorHex: 0xc9dcd7,
    mistDensity: 0.42,
  }),
});

export function getAreaBeamProfile(area: GameArea): AreaBeamProfile {
  return AREA_BEAM_PROFILES[area];
}

export function getFlashlightBeamQuality(preset: RenderQualityPreset): FlashlightBeamQuality {
  return FLASHLIGHT_BEAM_QUALITY[preset];
}

function hexChannel(hex: number, shift: number): number {
  return ((hex >> shift) & 0xff) / 255;
}

export function createBeamState(profile: AreaBeamProfile): MutableBeamState {
  return {
    outerOpacity: profile.outerOpacity,
    coreOpacity: profile.coreOpacity,
    outerR: hexChannel(profile.beamColorHex, 16),
    outerG: hexChannel(profile.beamColorHex, 8),
    outerB: hexChannel(profile.beamColorHex, 0),
    coreR: hexChannel(profile.coreColorHex, 16),
    coreG: hexChannel(profile.coreColorHex, 8),
    coreB: hexChannel(profile.coreColorHex, 0),
    mistDensity: profile.mistDensity,
  };
}

function lerp(current: number, target: number, alpha: number): number {
  return current + (target - current) * alpha;
}

/**
 * Exponentially eases active volumetric beam parameters toward the target area profile.
 * Safe for dt <= 0 or frame spikes.
 */
export function smoothBeamState(
  state: MutableBeamState,
  target: AreaBeamProfile,
  dt: number,
  speed = 2.0,
): void {
  if (!Number.isFinite(dt) || dt <= 0) {
    return;
  }
  const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 2.0;
  const alpha = 1 - Math.exp(-safeSpeed * Math.min(dt, 0.25));

  state.outerOpacity = lerp(state.outerOpacity, target.outerOpacity, alpha);
  state.coreOpacity = lerp(state.coreOpacity, target.coreOpacity, alpha);
  state.outerR = lerp(state.outerR, hexChannel(target.beamColorHex, 16), alpha);
  state.outerG = lerp(state.outerG, hexChannel(target.beamColorHex, 8), alpha);
  state.outerB = lerp(state.outerB, hexChannel(target.beamColorHex, 0), alpha);
  state.coreR = lerp(state.coreR, hexChannel(target.coreColorHex, 16), alpha);
  state.coreG = lerp(state.coreG, hexChannel(target.coreColorHex, 8), alpha);
  state.coreB = lerp(state.coreB, hexChannel(target.coreColorHex, 0), alpha);
  state.mistDensity = lerp(state.mistDensity, target.mistDensity, alpha);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const span = edge1 - edge0;
  if (Math.abs(span) <= 1e-6) {
    return x >= edge1 ? 1 : 0;
  }
  const t = clamp01((x - edge0) / span);
  return t * t * (3 - 2 * t);
}

/**
 * Pure reference implementation matching the GLSL volumetric shaft falloff curve.
 * - `normalizedAlong`: 0.0 at the flashlight lens, 1.0 at the far tip of the cone.
 * - `viewDotNormal`: dot product between world normal and view direction.
 */
export function computeVolumetricShaftFactor(
  normalizedAlong: number,
  viewDotNormal: number,
  params: VolumetricShaftParams,
): number {
  if (!Number.isFinite(normalizedAlong) || !Number.isFinite(viewDotNormal)) {
    return 0;
  }
  if (normalizedAlong <= 0 || normalizedAlong >= 1) {
    return 0;
  }

  const nearFade = smoothstep(0, Math.max(0.01, params.nearFadeEnd), normalizedAlong);
  const farFade = Math.pow(Math.max(0, 1 - normalizedAlong), Math.max(0.2, params.axialFalloff));
  const edgeFade = Math.pow(Math.max(0, Math.abs(viewDotNormal)), Math.max(0.2, params.edgePower));

  return clamp01(nearFade * farFade * edgeFade);
}
