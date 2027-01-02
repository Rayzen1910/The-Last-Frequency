import type { GameArea } from '../gameplay/SaveGame';

export interface WindSwayProfile {
  /** Relative wind strength [0..1] for this area. */
  readonly strength: number;
  /** Gentle wind oscillation speed multiplier. */
  readonly speed: number;
}

export interface MutableWindState {
  strength: number;
  time: number;
}

/** Conservative sway amplitude caps (meters) so motion feels subtle and eerie. */
export const WIND_AMPLITUDE = Object.freeze({
  canopy: 0.14,
  bush: 0.065,
  cable: 0.09,
});

export const WIND_SWAY_PROFILES: Readonly<Record<GameArea, WindSwayProfile>> = Object.freeze({
  'radio-station': Object.freeze({ strength: 0.25, speed: 0.85 }),
  village: Object.freeze({ strength: 0.85, speed: 1.05 }),
  forest: Object.freeze({ strength: 1.0, speed: 1.15 }),
  facility: Object.freeze({ strength: 0.0, speed: 0.0 }),
});

export function getWindSwayProfile(area: GameArea): WindSwayProfile {
  return WIND_SWAY_PROFILES[area];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function createWindState(initialArea: GameArea): MutableWindState {
  return {
    strength: getWindSwayProfile(initialArea).strength,
    time: 0,
  };
}

/**
 * Advances wind phase and eases strength toward the current area & danger state.
 * Safe for dt <= 0, NaN, or large frame spikes.
 */
export function updateWindState(
  state: MutableWindState,
  area: GameArea,
  dt: number,
  visualDanger: number,
  reducedMotion: boolean,
): void {
  if (!Number.isFinite(dt) || dt <= 0) {
    return;
  }
  const clampedDt = Math.min(dt, 0.25);
  const profile = getWindSwayProfile(area);
  const danger = clamp01(visualDanger);

  const targetStrength = reducedMotion
    ? 0
    : Math.min(1.25, profile.strength * (1 + danger * 0.25));
  const alpha = 1 - Math.exp(-1.5 * clampedDt);
  state.strength = state.strength + (targetStrength - state.strength) * alpha;

  if (!reducedMotion && state.strength > 0.001) {
    state.time += clampedDt * Math.max(0.2, profile.speed);
  }
}

/**
 * Cable pin curve: 0 at both anchored endpoints (u = 0, u = 1), 1 at mid-span (u = 0.5).
 */
export function computeCableSwayMask(u: number): number {
  if (!Number.isFinite(u)) return 0;
  return Math.sin(clamp01(u) * Math.PI);
}

/**
 * Ground-anchored shrub mask: 0 at or below baseY, smoothly ramping to 1 at the top.
 */
export function computeBushSwayMask(localY: number, height: number): number {
  if (!Number.isFinite(localY) || !Number.isFinite(height) || height <= 0) {
    return 0;
  }
  const t = clamp01(localY / height);
  return t * t;
}

/**
 * Pure reference implementation matching the vertex shader sway formula.
 */
export function computeWindDisplacement(
  worldX: number,
  worldZ: number,
  time: number,
  amplitude: number,
  mask: number,
  strength: number,
): number {
  if (
    !Number.isFinite(worldX) ||
    !Number.isFinite(worldZ) ||
    !Number.isFinite(time) ||
    !Number.isFinite(amplitude) ||
    !Number.isFinite(mask) ||
    !Number.isFinite(strength)
  ) {
    return 0;
  }
  const phase = worldX * 0.23 + worldZ * 0.19;
  const gust = Math.sin(time * 1.15 + phase) * 0.68 + Math.sin(time * 2.35 + phase * 1.7) * 0.32;
  const result = gust * amplitude * clamp01(mask) * Math.max(0, strength);
  return result === 0 ? 0 : result;
}
