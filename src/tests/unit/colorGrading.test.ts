import { describe, expect, it } from 'vitest';
import {
  COLOR_GRADING_PRESETS,
  WARM_LAMP_ACCENT_HEX,
  applyAcesFilmicChannel,
  clampExposure,
  computeColorGradeSample,
  getColorGradingConfig,
  hexToRgb01,
} from '../../render/colorGradingConfig';

describe('COLOR_GRADING_PRESETS', () => {
  it('defines subtle filmic presets using the aged-yellow #C8A858 lamp accent', () => {
    const presets = ['low', 'medium', 'high'] as const;
    for (const preset of presets) {
      const config = COLOR_GRADING_PRESETS[preset];
      expect(config.highlightTintHex).toBe(WARM_LAMP_ACCENT_HEX);
      expect(config.exposure).toBeGreaterThanOrEqual(1.35);
      expect(config.exposure).toBeLessThanOrEqual(1.65);
      expect(config.contrast).toBeGreaterThan(1.0);
      expect(config.contrast).toBeLessThan(1.2);
      expect(config.saturation).toBeGreaterThan(0.75);
      expect(config.saturation).toBeLessThan(1.0);
      expect(config.shadowStrength).toBeLessThanOrEqual(0.25);
      expect(config.highlightStrength).toBeLessThanOrEqual(0.2);
    }
  });
});

describe('clampExposure', () => {
  it('clamps invalid or extreme exposures safely', () => {
    expect(clampExposure(Number.NaN)).toBe(1.0);
    expect(clampExposure(-2)).toBe(1.0);
    expect(clampExposure(0.1)).toBe(0.6);
    expect(clampExposure(4)).toBe(1.6);
    expect(clampExposure(1.07)).toBeCloseTo(1.07);
  });
});

describe('applyAcesFilmicChannel', () => {
  it('compresses HDR values monotonically into [0, 1]', () => {
    const dark = applyAcesFilmicChannel(0.05);
    const mid = applyAcesFilmicChannel(0.5);
    const bright = applyAcesFilmicChannel(1.5);
    const hdr = applyAcesFilmicChannel(6.0);

    expect(applyAcesFilmicChannel(0)).toBe(0);
    expect(applyAcesFilmicChannel(-1)).toBe(0);
    expect(mid).toBeGreaterThan(dark);
    expect(bright).toBeGreaterThan(mid);
    expect(hdr).toBeGreaterThan(bright);
    expect(hdr).toBeLessThanOrEqual(1);
  });
});

describe('computeColorGradeSample', () => {
  it('shifts dark neutral shadows cool blue while preserving readability', () => {
    const config = getColorGradingConfig('medium');
    const graded = computeColorGradeSample(0.06, 0.06, 0.06, config, 0);

    expect(graded.b).toBeGreaterThan(graded.r);
    expect(graded.b).toBeGreaterThan(graded.g);
    expect(graded.r).toBeGreaterThan(0);
  });

  it('adds a subtle warm aged-yellow accent to bright neutral highlights', () => {
    const config = getColorGradingConfig('medium');
    const graded = computeColorGradeSample(0.9, 0.9, 0.9, config, 0);

    expect(graded.r).toBeGreaterThan(graded.b);
    expect(graded.g).toBeGreaterThan(graded.b);
  });

  it('applies subtle crimson danger shift relative to green when visualDanger increases', () => {
    const config = getColorGradingConfig('medium');
    const calm = computeColorGradeSample(0.25, 0.25, 0.25, config, 0);
    const danger = computeColorGradeSample(0.25, 0.25, 0.25, config, 1);

    expect(danger.r / danger.g).toBeGreaterThan(calm.r / calm.g);
    expect(danger.g).toBeLessThan(calm.g);
  });

  it('handles NaN and negative inputs safely', () => {
    const config = getColorGradingConfig('high');
    const graded = computeColorGradeSample(Number.NaN, -1, 0, config, 0);

    expect(Number.isFinite(graded.r)).toBe(true);
    expect(graded.r).toBeGreaterThanOrEqual(0);
    expect(graded.g).toBeGreaterThanOrEqual(0);
    expect(graded.b).toBeGreaterThanOrEqual(0);
    expect(hexToRgb01(WARM_LAMP_ACCENT_HEX).r).toBeCloseTo(0xc8 / 255, 4);
  });
});
