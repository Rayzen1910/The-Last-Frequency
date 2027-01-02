import { describe, expect, it } from 'vitest';
import {
  AREA_BEAM_PROFILES,
  FLASHLIGHT_BEAM_QUALITY,
  MAX_SHAFT_OPACITY,
  computeVolumetricShaftFactor,
  createBeamState,
  getAreaBeamProfile,
  getFlashlightBeamQuality,
  smoothBeamState,
} from '../../render/flashlightBeamConfig';

describe('AREA_BEAM_PROFILES', () => {
  it('defines subtle glare-free profiles for all four game areas', () => {
    const areas = ['radio-station', 'village', 'forest', 'facility'] as const;
    for (const area of areas) {
      const profile = AREA_BEAM_PROFILES[area];
      expect(profile).toBeDefined();
      expect(profile.outerOpacity).toBeGreaterThan(0);
      expect(profile.outerOpacity).toBeLessThanOrEqual(MAX_SHAFT_OPACITY);
      expect(profile.coreOpacity).toBeGreaterThan(0);
      expect(profile.coreOpacity).toBeLessThan(profile.outerOpacity);
    }
  });

  it('gives outdoor foggy areas thicker volumetric scattering than indoor spaces', () => {
    const station = getAreaBeamProfile('radio-station');
    const facility = getAreaBeamProfile('facility');
    const village = getAreaBeamProfile('village');
    const forest = getAreaBeamProfile('forest');

    expect(village.outerOpacity).toBeGreaterThan(station.outerOpacity);
    expect(village.outerOpacity).toBeGreaterThan(facility.outerOpacity);
    expect(forest.outerOpacity).toBeGreaterThanOrEqual(village.outerOpacity);
    expect(village.mistDensity).toBeGreaterThan(station.mistDensity);
    expect(forest.mistDensity).toBeGreaterThanOrEqual(village.mistDensity);
  });
});

describe('getFlashlightBeamQuality', () => {
  it('scales cone detail and inner core cleanly across quality presets', () => {
    const low = getFlashlightBeamQuality('low');
    const medium = getFlashlightBeamQuality('medium');
    const high = getFlashlightBeamQuality('high');

    expect(low.includeCore).toBe(false);
    expect(low.shimmerStrength).toBe(0);
    expect(medium.includeCore).toBe(true);
    expect(high.includeCore).toBe(true);
    expect(low.radialSegments).toBeLessThan(medium.radialSegments);
    expect(medium.radialSegments).toBeLessThan(high.radialSegments);
    expect(FLASHLIGHT_BEAM_QUALITY.high.opacityScale).toBeGreaterThanOrEqual(1);
  });
});

describe('computeVolumetricShaftFactor', () => {
  const params = {
    nearFadeEnd: 0.12,
    axialFalloff: 1.85,
    edgePower: 2.35,
  };

  it('fades gently at the lens, peaks nearby, and decays toward the far end', () => {
    const veryNear = computeVolumetricShaftFactor(0.02, 1.0, params);
    const midNear = computeVolumetricShaftFactor(0.18, 1.0, params);
    const midFar = computeVolumetricShaftFactor(0.6, 1.0, params);
    const nearEnd = computeVolumetricShaftFactor(0.95, 1.0, params);

    expect(midNear).toBeGreaterThan(veryNear);
    expect(midNear).toBeGreaterThan(midFar);
    expect(midFar).toBeGreaterThan(nearEnd);
  });

  it('dissolves softly at grazing silhouette edges so no hard cone lines show', () => {
    const center = computeVolumetricShaftFactor(0.25, 0.95, params);
    const midEdge = computeVolumetricShaftFactor(0.25, 0.5, params);
    const silhouette = computeVolumetricShaftFactor(0.25, 0.1, params);

    expect(center).toBeGreaterThan(midEdge);
    expect(midEdge).toBeGreaterThan(silhouette);
    expect(silhouette).toBeLessThan(0.01);
  });

  it('returns 0 for out-of-range or NaN inputs', () => {
    expect(computeVolumetricShaftFactor(0, 1, params)).toBe(0);
    expect(computeVolumetricShaftFactor(1, 1, params)).toBe(0);
    expect(computeVolumetricShaftFactor(-0.2, 1, params)).toBe(0);
    expect(computeVolumetricShaftFactor(1.4, 1, params)).toBe(0);
    expect(computeVolumetricShaftFactor(Number.NaN, 1, params)).toBe(0);
    expect(computeVolumetricShaftFactor(0.3, Number.NaN, params)).toBe(0);
  });
});

describe('smoothBeamState', () => {
  it('transitions smoothly between indoor station and outdoor village profiles', () => {
    const station = getAreaBeamProfile('radio-station');
    const village = getAreaBeamProfile('village');
    const state = createBeamState(station);

    smoothBeamState(state, village, 0, 2.0);
    expect(state.outerOpacity).toBe(station.outerOpacity);

    smoothBeamState(state, village, 0.1, 2.0);
    expect(state.outerOpacity).toBeGreaterThan(station.outerOpacity);
    expect(state.outerOpacity).toBeLessThan(village.outerOpacity);

    for (let i = 0; i < 40; i += 1) {
      smoothBeamState(state, village, 0.1, 2.0);
    }
    expect(state.outerOpacity).toBeCloseTo(village.outerOpacity, 3);
    expect(state.mistDensity).toBeCloseTo(village.mistDensity, 3);
  });
});
