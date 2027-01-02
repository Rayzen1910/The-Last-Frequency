import { describe, expect, it } from 'vitest';
import {
  FILM_EFFECT_PROFILES,
  MAX_FILM_GRAIN_OPACITY,
  MAX_VIGNETTE_DARKNESS,
  computeFilmGrainSample,
  getFilmEffectProfile,
  resolveFilmEffectSettings,
} from '../../render/filmEffectConfig';

describe('FILM_EFFECT_PROFILES', () => {
  it('keeps vignette soft and film grain very subtle across all presets', () => {
    const presets = ['low', 'medium', 'high'] as const;
    for (const preset of presets) {
      const profile = FILM_EFFECT_PROFILES[preset];
      expect(profile.vignetteDarkness).toBeGreaterThan(0);
      expect(profile.vignetteDarkness).toBeLessThanOrEqual(MAX_VIGNETTE_DARKNESS);
      expect(profile.grainOpacity).toBeGreaterThan(0);
      expect(profile.grainOpacity).toBeLessThanOrEqual(MAX_FILM_GRAIN_OPACITY);
    }

    expect(getFilmEffectProfile('low').grainOpacity).toBeLessThan(
      getFilmEffectProfile('medium').grainOpacity,
    );
    expect(getFilmEffectProfile('medium').grainOpacity).toBeLessThan(
      getFilmEffectProfile('high').grainOpacity,
    );
  });
});

describe('resolveFilmEffectSettings', () => {
  it('completely disables vignette darkness and film grain when toggled off', () => {
    const off = resolveFilmEffectSettings('high', false, false, 1);
    expect(off.vignetteDarkness).toBe(0);
    expect(off.grainOpacity).toBe(0);
    expect(off.animateGrain).toBe(false);
  });

  it('stops grain animation and softens intensity when reducedMotion is active', () => {
    const normal = resolveFilmEffectSettings('medium', true, false, 0);
    const reduced = resolveFilmEffectSettings('medium', true, true, 0);

    expect(normal.animateGrain).toBe(true);
    expect(reduced.animateGrain).toBe(false);
    expect(reduced.grainOpacity).toBeLessThan(normal.grainOpacity);
    expect(reduced.vignetteDarkness).toBeCloseTo(normal.vignetteDarkness);
  });

  it('tightens vignette and grain slightly under danger while respecting caps', () => {
    const calm = resolveFilmEffectSettings('high', true, false, 0);
    const danger = resolveFilmEffectSettings('high', true, false, 1);

    expect(danger.vignetteDarkness).toBeGreaterThan(calm.vignetteDarkness);
    expect(danger.vignetteDarkness).toBeLessThanOrEqual(MAX_VIGNETTE_DARKNESS);
    expect(danger.grainOpacity).toBeGreaterThan(calm.grainOpacity);
    expect(danger.grainOpacity).toBeLessThanOrEqual(MAX_FILM_GRAIN_OPACITY);
  });
});

describe('computeFilmGrainSample', () => {
  it('produces centered bounded noise in [-0.5, 0.5] and handles NaN safely', () => {
    for (let i = 0; i < 20; i += 1) {
      const sample = computeFilmGrainSample(i * 0.05, 0.37, i * 0.1);
      expect(sample).toBeGreaterThanOrEqual(-0.5);
      expect(sample).toBeLessThanOrEqual(0.5);
    }
    expect(computeFilmGrainSample(Number.NaN, 0.2, 1)).toBe(0);
  });
});
