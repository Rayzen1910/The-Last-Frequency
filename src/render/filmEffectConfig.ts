import type { RenderQualityPreset } from './quality';

export interface FilmEffectProfile {
  /** Vignette radial offset [0..1]; larger values keep the center wider and clearer. */
  readonly vignetteOffset: number;
  /** Soft edge darkening strength [0..MAX_VIGNETTE_DARKNESS]. */
  readonly vignetteDarkness: number;
  /** Subtle 2009 camera luminance grain opacity [0..MAX_FILM_GRAIN_OPACITY]. */
  readonly grainOpacity: number;
}

export interface ResolvedFilmEffect {
  readonly vignetteOffset: number;
  readonly vignetteDarkness: number;
  readonly grainOpacity: number;
  readonly animateGrain: boolean;
}

/** Upper guard so vignette frames the screen softly without hiding edges or text. */
export const MAX_VIGNETTE_DARKNESS = 0.34;
/** Upper guard so film grain feels like a whisper of sensor texture, never coarse static. */
export const MAX_FILM_GRAIN_OPACITY = 0.018;

export const FILM_EFFECT_PROFILES: Readonly<Record<RenderQualityPreset, FilmEffectProfile>> =
  Object.freeze({
    low: Object.freeze({
      vignetteOffset: 0.5,
      vignetteDarkness: 0.17,
      grainOpacity: 0.007,
    }),
    medium: Object.freeze({
      vignetteOffset: 0.47,
      vignetteDarkness: 0.22,
      grainOpacity: 0.011,
    }),
    high: Object.freeze({
      vignetteOffset: 0.45,
      vignetteDarkness: 0.25,
      grainOpacity: 0.014,
    }),
  });

export function getFilmEffectProfile(preset: RenderQualityPreset): FilmEffectProfile {
  return FILM_EFFECT_PROFILES[preset];
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * Resolves live vignette & film grain settings from graphics preset,
 * Accessibility toggle, reduced-motion preference, and current danger level.
 */
export function resolveFilmEffectSettings(
  preset: RenderQualityPreset,
  enabled: boolean,
  reducedMotion: boolean,
  visualDanger: number,
): ResolvedFilmEffect {
  const profile = getFilmEffectProfile(preset);
  if (!enabled) {
    return {
      vignetteOffset: profile.vignetteOffset,
      vignetteDarkness: 0,
      grainOpacity: 0,
      animateGrain: false,
    };
  }

  const danger = clamp(visualDanger, 0, 1);
  const dangerScale = reducedMotion ? danger * 0.4 : danger;

  const vignetteOffset = clamp(profile.vignetteOffset - dangerScale * 0.04, 0.36, 0.58);
  const vignetteDarkness = clamp(
    profile.vignetteDarkness + dangerScale * 0.06,
    0,
    MAX_VIGNETTE_DARKNESS,
  );

  const baseGrain = reducedMotion ? profile.grainOpacity * 0.6 : profile.grainOpacity;
  const grainOpacity = clamp(
    baseGrain + dangerScale * 0.004,
    0,
    MAX_FILM_GRAIN_OPACITY,
  );

  return {
    vignetteOffset,
    vignetteDarkness,
    grainOpacity,
    animateGrain: !reducedMotion,
  };
}

/**
 * Deterministic ALU hash reference matching the FilmGrainEffect GLSL shader.
 * Returns centered luminance noise in [-0.5, 0.5].
 */
export function computeFilmGrainSample(u: number, v: number, timeSeed: number): number {
  if (!Number.isFinite(u) || !Number.isFinite(v) || !Number.isFinite(timeSeed)) {
    return 0;
  }
  const dotVal = (u + timeSeed * 0.13) * 12.9898 + (v + timeSeed * 0.07) * 78.233;
  const raw = Math.sin(dotVal) * 43758.5453;
  const frac = raw - Math.floor(raw);
  return frac - 0.5;
}
