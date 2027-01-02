import { describe, expect, it } from 'vitest';
import {
  WIND_AMPLITUDE,
  WIND_SWAY_PROFILES,
  computeBushSwayMask,
  computeCableSwayMask,
  computeWindDisplacement,
  createWindState,
  getWindSwayProfile,
  updateWindState,
} from '../../render/windSwayConfig';

describe('WIND_SWAY_PROFILES', () => {
  it('gives outdoor Desa Wanasetra and forest stronger wind than indoor areas', () => {
    expect(WIND_SWAY_PROFILES.village.strength).toBeGreaterThan(
      WIND_SWAY_PROFILES['radio-station'].strength,
    );
    expect(WIND_SWAY_PROFILES.forest.strength).toBeGreaterThanOrEqual(
      WIND_SWAY_PROFILES.village.strength,
    );
    expect(WIND_SWAY_PROFILES.facility.strength).toBe(0);
    expect(getWindSwayProfile('village').speed).toBeGreaterThan(0);
  });

  it('keeps sway amplitudes subtle and bounded', () => {
    expect(WIND_AMPLITUDE.canopy).toBeGreaterThan(0);
    expect(WIND_AMPLITUDE.canopy).toBeLessThanOrEqual(0.2);
    expect(WIND_AMPLITUDE.bush).toBeLessThan(WIND_AMPLITUDE.canopy);
    expect(WIND_AMPLITUDE.cable).toBeLessThanOrEqual(0.15);
  });
});

describe('sway masks', () => {
  it('pins cable endpoints at 0 and peaks at mid-span', () => {
    expect(computeCableSwayMask(0)).toBeCloseTo(0, 5);
    expect(computeCableSwayMask(1)).toBeCloseTo(0, 5);
    expect(computeCableSwayMask(0.5)).toBeCloseTo(1, 5);
    expect(computeCableSwayMask(Number.NaN)).toBe(0);
  });

  it('anchors bushes at ground level and increases toward the top', () => {
    expect(computeBushSwayMask(0, 1)).toBe(0);
    expect(computeBushSwayMask(-0.2, 1)).toBe(0);
    expect(computeBushSwayMask(0.5, 1)).toBeCloseTo(0.25, 4);
    expect(computeBushSwayMask(1.0, 1)).toBe(1);
    expect(computeBushSwayMask(0.5, 0)).toBe(0);
  });
});

describe('computeWindDisplacement', () => {
  it('produces smooth bounded oscillation varied by world position', () => {
    const a = computeWindDisplacement(0, 0, 1.0, WIND_AMPLITUDE.canopy, 1, 1);
    const b = computeWindDisplacement(12, -8, 1.0, WIND_AMPLITUDE.canopy, 1, 1);
    expect(Math.abs(a)).toBeLessThanOrEqual(WIND_AMPLITUDE.canopy);
    expect(Math.abs(b)).toBeLessThanOrEqual(WIND_AMPLITUDE.canopy);
    expect(a).not.toBeCloseTo(b, 4);
    expect(computeWindDisplacement(5, 5, 1.0, WIND_AMPLITUDE.canopy, 0, 1)).toBe(0);
    expect(computeWindDisplacement(Number.NaN, 0, 1, 0.1, 1, 1)).toBe(0);
  });
});

describe('updateWindState', () => {
  it('eases smoothly toward target area and stops under reducedMotion', () => {
    const state = createWindState('facility');
    expect(state.strength).toBe(0);

    updateWindState(state, 'village', 0.1, 0, false);
    expect(state.strength).toBeGreaterThan(0);
    expect(state.time).toBeGreaterThan(0);

    const timeBeforeReduced = state.time;
    for (let i = 0; i < 40; i += 1) {
      updateWindState(state, 'village', 0.1, 0, true);
    }
    expect(state.strength).toBeLessThan(0.01);
    expect(state.time).toBeCloseTo(timeBeforeReduced, 2);
  });
});
