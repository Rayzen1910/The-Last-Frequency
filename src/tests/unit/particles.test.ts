import { describe, expect, it } from 'vitest';
import {
  AREA_PARTICLE_PROFILES,
  PARTICLE_BUDGETS,
  computeDustBeamFactor,
  createParticleState,
  createSeededRandom,
  getAreaParticleProfile,
  getParticleBudget,
  updateParticleState,
} from '../../render/particleConfig';

describe('PARTICLE_BUDGETS', () => {
  it('scales particle counts conservatively from low to high quality presets', () => {
    const low = getParticleBudget('low');
    const medium = getParticleBudget('medium');
    const high = getParticleBudget('high');

    expect(low.rainCount).toBeLessThan(medium.rainCount);
    expect(medium.rainCount).toBeLessThan(high.rainCount);
    expect(low.dustCount).toBeLessThan(medium.dustCount);
    expect(medium.dustCount).toBeLessThan(high.dustCount);
    expect(low.sparksPerEmitter).toBeLessThan(medium.sparksPerEmitter);
    expect(medium.sparksPerEmitter).toBeLessThan(high.sparksPerEmitter);
    expect(PARTICLE_BUDGETS.high.rainCount).toBeLessThanOrEqual(1200);
  });
});

describe('AREA_PARTICLE_PROFILES', () => {
  it('enables rain only in outdoor areas and keeps indoor areas dry', () => {
    expect(getAreaParticleProfile('radio-station').rainIntensity).toBe(0);
    expect(getAreaParticleProfile('facility').rainIntensity).toBe(0);
    expect(getAreaParticleProfile('village').rainIntensity).toBeGreaterThan(0);
    expect(getAreaParticleProfile('forest').rainIntensity).toBeGreaterThanOrEqual(
      AREA_PARTICLE_PROFILES.village.rainIntensity,
    );
  });

  it('keeps dust motes denser in indoor spaces than outdoors', () => {
    expect(getAreaParticleProfile('radio-station').dustDensity).toBeGreaterThan(
      getAreaParticleProfile('village').dustDensity,
    );
    expect(getAreaParticleProfile('facility').dustDensity).toBeGreaterThan(
      getAreaParticleProfile('forest').dustDensity,
    );
  });
});

describe('updateParticleState', () => {
  it('transitions smoothly between indoor dry station and outdoor rainy village', () => {
    const state = createParticleState('radio-station');
    expect(state.rainIntensity).toBe(0);

    updateParticleState(state, 'village', 0.1, false, false, false);
    expect(state.rainIntensity).toBeGreaterThan(0);
    expect(state.rainIntensity).toBeLessThan(AREA_PARTICLE_PROFILES.village.rainIntensity);

    for (let i = 0; i < 40; i += 1) {
      updateParticleState(state, 'village', 0.1, false, false, false);
    }
    expect(state.rainIntensity).toBeCloseTo(AREA_PARTICLE_PROFILES.village.rainIntensity, 2);
  });

  it('boosts neon spark activity during flicker and activates generator sparks only when powered', () => {
    const state = createParticleState('radio-station');

    for (let i = 0; i < 20; i += 1) {
      updateParticleState(state, 'radio-station', 0.05, true, false, false);
    }
    expect(state.neonSparkActivity).toBeGreaterThan(0.9);
    expect(state.generatorSparkActivity).toBe(0);

    for (let i = 0; i < 20; i += 1) {
      updateParticleState(state, 'radio-station', 0.05, false, true, false);
    }
    expect(state.generatorSparkActivity).toBeGreaterThan(0.75);
  });

  it('dampens intensities when reduced motion is enabled and ignores invalid dt', () => {
    const state = createParticleState('forest');
    const initialRain = state.rainIntensity;
    updateParticleState(state, 'forest', 0, false, false, true);
    updateParticleState(state, 'forest', Number.NaN, false, false, true);
    expect(state.rainIntensity).toBe(initialRain);

    for (let i = 0; i < 40; i += 1) {
      updateParticleState(state, 'forest', 0.1, true, true, true);
    }
    expect(state.rainIntensity).toBeLessThan(initialRain);
    expect(state.neonSparkActivity).toBeLessThan(0.15);
  });
});

describe('computeDustBeamFactor', () => {
  it('illuminates dust motes inside the flashlight cone and hides them outside', () => {
    const inside = computeDustBeamFactor(4.0, Math.cos(0.05), 14.5, Math.cos(0.16), Math.cos(0.32));
    const edge = computeDustBeamFactor(4.0, Math.cos(0.24), 14.5, Math.cos(0.16), Math.cos(0.32));
    const outside = computeDustBeamFactor(4.0, Math.cos(0.6), 14.5, Math.cos(0.16), Math.cos(0.32));

    expect(inside).toBeGreaterThan(edge);
    expect(edge).toBeGreaterThan(0);
    expect(outside).toBe(0);
  });

  it('fades out at very close range and beyond the flashlight reach', () => {
    expect(computeDustBeamFactor(0.1, 1.0, 14.5, Math.cos(0.16), Math.cos(0.32))).toBe(0);
    expect(computeDustBeamFactor(16.0, 1.0, 14.5, Math.cos(0.16), Math.cos(0.32))).toBe(0);
    expect(computeDustBeamFactor(Number.NaN, 1.0, 14.5, Math.cos(0.16), Math.cos(0.32))).toBe(0);
  });
});

describe('createSeededRandom', () => {
  it('produces deterministic sequences within [0, 1)', () => {
    const a = createSeededRandom(2009);
    const b = createSeededRandom(2009);
    for (let i = 0; i < 10; i += 1) {
      const valueA = a();
      const valueB = b();
      expect(valueA).toBe(valueB);
      expect(valueA).toBeGreaterThanOrEqual(0);
      expect(valueA).toBeLessThan(1);
    }
  });
});
