import { describe, expect, it } from 'vitest';
import { getQualityConfig } from '../../render/quality';
import {
  AREA_FOG_PROFILES,
  computeHeightFogFactor,
  createFogState,
  getAreaFogProfile,
  getEffectiveFogProfile,
  getFlashlightClearance,
  smoothFogState,
} from '../../render/heightFogConfig';

describe('AREA_FOG_PROFILES', () => {
  it('defines profiles for all four game areas', () => {
    expect(AREA_FOG_PROFILES['radio-station']).toBeDefined();
    expect(AREA_FOG_PROFILES.village).toBeDefined();
    expect(AREA_FOG_PROFILES.forest).toBeDefined();
    expect(AREA_FOG_PROFILES.facility).toBeDefined();
  });

  it('gives outdoor Desa Wanasetra and forest thicker night and height fog than indoor areas', () => {
    const station = getAreaFogProfile('radio-station');
    const facility = getAreaFogProfile('facility');
    const village = getAreaFogProfile('village');
    const forest = getAreaFogProfile('forest');

    expect(village.baseDensity).toBeGreaterThan(station.baseDensity);
    expect(village.baseDensity).toBeGreaterThan(facility.baseDensity);
    expect(village.heightDensity).toBeGreaterThan(station.heightDensity);
    expect(village.heightDensity).toBeGreaterThan(facility.heightDensity);
    expect(village.mistOpacity).toBeGreaterThan(station.mistOpacity);

    expect(forest.baseDensity).toBeGreaterThanOrEqual(village.baseDensity);
    expect(forest.heightDensity).toBeGreaterThanOrEqual(village.heightDensity);
  });
});

describe('getEffectiveFogProfile', () => {
  it('scales fog density using render quality presets', () => {
    const low = getEffectiveFogProfile('village', getQualityConfig('low').fogDensityScale);
    const high = getEffectiveFogProfile('village', getQualityConfig('high').fogDensityScale);

    expect(low.baseDensity).toBeGreaterThan(high.baseDensity);
    expect(low.heightDensity).toBeGreaterThan(high.heightDensity);
    expect(low.maxHeightOpacity).toBeLessThanOrEqual(0.82);
  });

  it('clamps invalid or extreme scale values safely', () => {
    const base = getAreaFogProfile('village');
    expect(getEffectiveFogProfile('village', Number.NaN).baseDensity).toBeCloseTo(base.baseDensity);
    expect(getEffectiveFogProfile('village', -5).baseDensity).toBeCloseTo(base.baseDensity);
    expect(getEffectiveFogProfile('village', 100).baseDensity).toBeCloseTo(base.baseDensity * 2);
  });
});

describe('computeHeightFogFactor', () => {
  it('thickens near the ground compared to eye or roof level', () => {
    const village = getAreaFogProfile('village');
    const clearance = getFlashlightClearance(true);
    const params = {
      baseHeight: village.baseHeight,
      heightFalloff: village.heightFalloff,
      heightDensity: village.heightDensity,
      distanceScale: village.distanceScale,
      maxHeightOpacity: village.maxHeightOpacity,
      clearNear: clearance.clearNear,
      clearFar: clearance.clearFar,
    };

    const nearGround = computeHeightFogFactor(0.1, 14, params);
    const eyeLevel = computeHeightFogFactor(1.65, 14, params);
    const roofLevel = computeHeightFogFactor(3.4, 14, params);

    expect(nearGround).toBeGreaterThan(eyeLevel);
    expect(eyeLevel).toBeGreaterThan(roofLevel);
    expect(nearGround).toBeLessThanOrEqual(village.maxHeightOpacity);
  });

  it('keeps close range clearer when the flashlight is turned on', () => {
    const village = getAreaFogProfile('village');
    const onClearance = getFlashlightClearance(true);
    const offClearance = getFlashlightClearance(false);

    const fogWithFlashlight = computeHeightFogFactor(0.15, 4.5, {
      baseHeight: village.baseHeight,
      heightFalloff: village.heightFalloff,
      heightDensity: village.heightDensity,
      distanceScale: village.distanceScale,
      maxHeightOpacity: village.maxHeightOpacity,
      clearNear: onClearance.clearNear,
      clearFar: onClearance.clearFar,
    });

    const fogWithoutFlashlight = computeHeightFogFactor(0.15, 4.5, {
      baseHeight: village.baseHeight,
      heightFalloff: village.heightFalloff,
      heightDensity: village.heightDensity,
      distanceScale: village.distanceScale,
      maxHeightOpacity: village.maxHeightOpacity,
      clearNear: offClearance.clearNear,
      clearFar: offClearance.clearFar,
    });

    expect(fogWithFlashlight).toBeLessThan(fogWithoutFlashlight);
    expect(
      computeHeightFogFactor(0.15, 1.5, {
        baseHeight: village.baseHeight,
        heightFalloff: village.heightFalloff,
        heightDensity: village.heightDensity,
        distanceScale: village.distanceScale,
        maxHeightOpacity: village.maxHeightOpacity,
        clearNear: onClearance.clearNear,
        clearFar: onClearance.clearFar,
      }),
    ).toBe(0);
  });

  it('handles zero/negative distances and NaN gracefully', () => {
    const village = getAreaFogProfile('village');
    const params = {
      baseHeight: village.baseHeight,
      heightFalloff: village.heightFalloff,
      heightDensity: village.heightDensity,
      distanceScale: village.distanceScale,
      maxHeightOpacity: village.maxHeightOpacity,
      clearNear: 2.0,
      clearFar: 9.0,
    };

    expect(computeHeightFogFactor(0, 0, params)).toBe(0);
    expect(computeHeightFogFactor(0, -10, params)).toBe(0);
    expect(computeHeightFogFactor(Number.NaN, 10, params)).toBe(0);
  });
});

describe('smoothFogState', () => {
  it('smoothly transitions from indoor radio station to outdoor Desa Wanasetra', () => {
    const station = getAreaFogProfile('radio-station');
    const village = getAreaFogProfile('village');
    const state = createFogState(station);

    smoothFogState(state, village, 0.1, 2.0);
    expect(state.baseDensity).toBeGreaterThan(station.baseDensity);
    expect(state.baseDensity).toBeLessThan(village.baseDensity);
    expect(state.heightDensity).toBeGreaterThan(station.heightDensity);
    expect(state.heightDensity).toBeLessThan(village.heightDensity);

    for (let i = 0; i < 40; i += 1) {
      smoothFogState(state, village, 0.1, 2.0);
    }
    expect(state.baseDensity).toBeCloseTo(village.baseDensity, 3);
    expect(state.heightDensity).toBeCloseTo(village.heightDensity, 3);
    expect(state.mistOpacity).toBeCloseTo(village.mistOpacity, 3);
  });
});
