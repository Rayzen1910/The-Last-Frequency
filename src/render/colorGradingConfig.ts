import type { RenderQualityPreset } from './quality';

export interface ColorGradingConfig {
  /** Renderer exposure multiplier applied before ACES Filmic curve. */
  readonly exposure: number;
  /** Subtle contrast multiplier pivoted around dark mid-tones (1.0 = neutral). */
  readonly contrast: number;
  /** Slight desaturation multiplier suited for 2009 psychological horror (1.0 = neutral). */
  readonly saturation: number;
  /** Cool night-shadow split-tone color (hex). */
  readonly shadowTintHex: number;
  /** Strength of cool night-shadow tinting [0..0.35]. */
  readonly shadowStrength: number;
  /** Warm aged-yellow lamp highlight accent (hex, defaults to #C8A858). */
  readonly highlightTintHex: number;
  /** Strength of warm highlight accent tinting [0..0.35]. */
  readonly highlightStrength: number;
  /** Subtle desaturated rust-red danger shift capped conservatively. */
  readonly dangerTintHex: number;
  /** Max blend strength of danger tint at visualDanger = 1.0. */
  readonly maxDangerStrength: number;
}

export interface Rgb01 {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** Signature aged yellow lamp accent matching THE LAST FREQUENCY palette. */
export const WARM_LAMP_ACCENT_HEX = 0xc8a858;
/** Desaturated cold teal-blue night shadow base. */
export const COOL_NIGHT_SHADOW_HEX = 0x162d38;
/** Muted dark crimson tint for extreme Listener proximity. */
export const DANGER_GRADE_HEX = 0x7d2624;

export const COLOR_GRADING_PRESETS: Readonly<Record<RenderQualityPreset, ColorGradingConfig>> =
  Object.freeze({
    low: Object.freeze({
      exposure: 1.36,
      contrast: 1.05,
      saturation: 0.9,
      shadowTintHex: COOL_NIGHT_SHADOW_HEX,
      shadowStrength: 0.11,
      highlightTintHex: WARM_LAMP_ACCENT_HEX,
      highlightStrength: 0.09,
      dangerTintHex: DANGER_GRADE_HEX,
      maxDangerStrength: 0.11,
    }),
    medium: Object.freeze({
      exposure: 1.4,
      contrast: 1.07,
      saturation: 0.89,
      shadowTintHex: COOL_NIGHT_SHADOW_HEX,
      shadowStrength: 0.13,
      highlightTintHex: WARM_LAMP_ACCENT_HEX,
      highlightStrength: 0.11,
      dangerTintHex: DANGER_GRADE_HEX,
      maxDangerStrength: 0.14,
    }),
    high: Object.freeze({
      exposure: 1.44,
      contrast: 1.08,
      saturation: 0.88,
      shadowTintHex: COOL_NIGHT_SHADOW_HEX,
      shadowStrength: 0.15,
      highlightTintHex: WARM_LAMP_ACCENT_HEX,
      highlightStrength: 0.13,
      dangerTintHex: DANGER_GRADE_HEX,
      maxDangerStrength: 0.15,
    }),
  });

export function getColorGradingConfig(preset: RenderQualityPreset): ColorGradingConfig {
  return COLOR_GRADING_PRESETS[preset];
}

export function hexToRgb01(hex: number): Rgb01 {
  return {
    r: ((hex >> 16) & 0xff) / 255,
    g: ((hex >> 8) & 0xff) / 255,
    b: (hex & 0xff) / 255,
  };
}

export function clampExposure(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 1.0;
  }
  return Math.max(0.6, Math.min(1.6, value));
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const span = edge1 - edge0;
  if (Math.abs(span) <= 1e-6) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / span);
  return t * t * (3 - 2 * t);
}

/**
 * Narkowicz ACES Filmic curve reference implementation (monotonic HDR compression).
 */
export function applyAcesFilmicChannel(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const a = 2.51;
  const b = 0.03;
  const c = 2.43;
  const d = 0.59;
  const e = 0.14;
  return clamp01((value * (a * value + b)) / (value * (c * value + d) + e));
}

/**
 * Pure reference implementation mirroring the GLSL HorrorColorGradingEffect shader.
 * Output stays strictly non-negative for downstream ACES Filmic tone mapping.
 */
export function computeColorGradeSample(
  r: number,
  g: number,
  b: number,
  config: ColorGradingConfig,
  visualDanger = 0,
): Rgb01 {
  const sr = Math.max(0, Number.isFinite(r) ? r : 0);
  const sg = Math.max(0, Number.isFinite(g) ? g : 0);
  const sb = Math.max(0, Number.isFinite(b) ? b : 0);

  const exposure = clampExposure(config.exposure);
  let cr = sr * exposure;
  let cg = sg * exposure;
  let cb = sb * exposure;

  // Gentle contrast pivot tailored for dark horror scenes.
  const pivot = 0.22;
  cr = Math.max(0, (cr - pivot) * config.contrast + pivot);
  cg = Math.max(0, (cg - pivot) * config.contrast + pivot);
  cb = Math.max(0, (cb - pivot) * config.contrast + pivot);

  const luma = cr * 0.2126 + cg * 0.7152 + cb * 0.0722;
  cr = luma + (cr - luma) * config.saturation;
  cg = luma + (cg - luma) * config.saturation;
  cb = luma + (cb - luma) * config.saturation;

  const shadowTint = hexToRgb01(config.shadowTintHex);
  const highlightTint = hexToRgb01(config.highlightTintHex);

  const shadowMask = 1 - smoothstep(0.0, 0.5, luma);
  const highlightMask = smoothstep(0.28, 1.0, luma);

  const sAmt = shadowMask * config.shadowStrength;
  const hAmt = highlightMask * config.highlightStrength;

  // Cool night shadow lift/tint (subtle multiplicative-additive hybrid).
  cr = cr * (1 - sAmt * 0.45) + shadowTint.r * sAmt * 0.14;
  cg = cg * (1 - sAmt * 0.35) + shadowTint.g * sAmt * 0.14;
  cb = cb * (1 - sAmt * 0.15) + shadowTint.b * sAmt * 0.18;

  // Warm aged-yellow lamp highlight accent (#C8A858).
  cr = cr + (highlightTint.r * Math.max(0.2, luma) - cr * 0.25) * hAmt * 0.55;
  cg = cg + (highlightTint.g * Math.max(0.2, luma) - cg * 0.25) * hAmt * 0.55;
  cb = cb + (highlightTint.b * Math.max(0.2, luma) - cb * 0.25) * hAmt * 0.55;

  const danger = clamp01(visualDanger) * config.maxDangerStrength;
  if (danger > 0) {
    const dangerTint = hexToRgb01(config.dangerTintHex);
    cr = cr + (dangerTint.r * Math.max(0.18, luma) - cr) * danger;
    cg = cg + (dangerTint.g * Math.max(0.18, luma) - cg) * danger;
    cb = cb + (dangerTint.b * Math.max(0.18, luma) - cb) * danger;
  }

  return {
    r: Math.max(0, cr),
    g: Math.max(0, cg),
    b: Math.max(0, cb),
  };
}
