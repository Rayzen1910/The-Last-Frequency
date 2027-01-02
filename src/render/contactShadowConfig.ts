import type { RenderQualityPreset } from './quality';

export interface ContactShadowQuality {
  readonly enabled: boolean;
  /** Multiplier for contact shadow & AO opacity per graphics preset. */
  readonly opacityScale: number;
  /** Whether floor-to-wall crease AO strips are rendered. */
  readonly includeWallCreases: boolean;
  /** Whether vertical inner-corner AO bands are rendered. */
  readonly includeVerticalCorners: boolean;
}

export interface ContactShadowFootprint {
  /** World X center of the static object. */
  readonly x: number;
  /** World Z center of the static object. */
  readonly z: number;
  /** Floor Y elevation where the object rests (default 0). */
  readonly y?: number;
  /** Object footprint width (local X) in meters. */
  readonly width: number;
  /** Object footprint depth (local Z) in meters. */
  readonly depth: number;
  /** Object height in meters (drives spread and grounding depth). */
  readonly height: number;
  /** World Y rotation in radians. */
  readonly rotationY: number;
  /** Optional opacity override (clamped safely to MAX_CONTACT_SHADOW_OPACITY). */
  readonly opacity?: number;
}

export interface WallCreaseAO {
  /** World X center of the crease strip. */
  readonly x: number;
  /** World Z center of the crease strip. */
  readonly z: number;
  /** Floor Y elevation (default 0). */
  readonly y?: number;
  /** Length of the crease along the wall in meters. */
  readonly length: number;
  /** Inward fade width away from the wall into the room in meters. */
  readonly depth: number;
  /** World Y rotation in radians so the strip's dark edge faces the wall. */
  readonly rotationY: number;
  /** Optional opacity override (clamped safely). */
  readonly opacity?: number;
}

export interface VerticalCornerAO {
  /** World X position slightly inset from the corner seam. */
  readonly x: number;
  /** World Z position slightly inset from the corner seam. */
  readonly z: number;
  /** Base Y elevation (default 0). */
  readonly baseY?: number;
  /** Width of the diagonal corner AO band in meters. */
  readonly width: number;
  /** Height of the vertical corner seam in meters. */
  readonly height: number;
  /** World Y rotation facing inward toward the room center. */
  readonly rotationY: number;
  /** Optional opacity override (clamped safely). */
  readonly opacity?: number;
}

export interface ComputedFootprintParams {
  readonly shadowWidth: number;
  readonly shadowDepth: number;
  readonly spread: number;
  readonly opacity: number;
}

/** Upper opacity guard so AO never turns dark corners into pure black silhouettes. */
export const MAX_CONTACT_SHADOW_OPACITY = 0.62;
export const DEFAULT_FLOOR_OFFSET_Y = 0.007;
export const DEFAULT_WALL_CREASE_DEPTH = 0.72;
export const DEFAULT_CORNER_WIDTH = 0.78;
export const DEFAULT_CORNER_HEIGHT = 3.0;

export const CONTACT_SHADOW_QUALITY: Readonly<Record<RenderQualityPreset, ContactShadowQuality>> =
  Object.freeze({
    low: Object.freeze({
      enabled: true,
      opacityScale: 0.72,
      includeWallCreases: true,
      includeVerticalCorners: false,
    }),
    medium: Object.freeze({
      enabled: true,
      opacityScale: 1.0,
      includeWallCreases: true,
      includeVerticalCorners: true,
    }),
    high: Object.freeze({
      enabled: true,
      opacityScale: 1.12,
      includeWallCreases: true,
      includeVerticalCorners: true,
    }),
  });

export function getContactShadowQuality(preset: RenderQualityPreset): ContactShadowQuality {
  return CONTACT_SHADOW_QUALITY[preset];
}

export function clampShadowOpacity(value: number, maxOpacity = MAX_CONTACT_SHADOW_OPACITY): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const safeMax = Number.isFinite(maxOpacity) && maxOpacity > 0 ? maxOpacity : MAX_CONTACT_SHADOW_OPACITY;
  return Math.min(safeMax, value);
}

/**
 * Computes soft contact shadow dimensions and opacity from an object's bounding size.
 * Taller/heavier objects (lockers, generators, concrete partitions) produce wider,
 * slightly deeper grounding shadows than small floor props.
 */
export function computeFootprintShadowParams(
  width: number,
  depth: number,
  height: number,
  baseOpacity = 0.44,
): ComputedFootprintParams {
  const safeW = Number.isFinite(width) && width > 0 ? width : 0.4;
  const safeD = Number.isFinite(depth) && depth > 0 ? depth : 0.4;
  const safeH = Number.isFinite(height) && height > 0 ? height : 0.4;

  // Spread grows gently with height (clamped so huge walls never sprawl across the room).
  const spread = Math.max(0.14, Math.min(0.62, 0.14 + safeH * 0.18));
  const heightFactor = Math.min(1.22, 0.78 + safeH * 0.18);
  const opacity = clampShadowOpacity(baseOpacity * heightFactor);

  return {
    shadowWidth: safeW + spread * 2,
    shadowDepth: safeD + spread * 2,
    spread,
    opacity,
  };
}

/**
 * Computes the soft radial falloff value [0..1] for a contact shadow texture pixel.
 * `nx` and `ny` are normalized coordinates in [-1, 1].
 */
export function sampleRoundedRectShadowAlpha(nx: number, ny: number): number {
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
    return 0;
  }
  const ax = Math.min(1, Math.abs(nx));
  const ay = Math.min(1, Math.abs(ny));
  // Rounded-box distance keeps furniture corners grounded while feathering smoothly to 0.
  const cornerDist = Math.hypot(Math.max(0, ax - 0.35) / 0.65, Math.max(0, ay - 0.35) / 0.65);
  const t = Math.max(0, Math.min(1, cornerDist));
  const smooth = 1 - t * t * (3 - 2 * t);
  return smooth * smooth;
}

/**
 * Computes the linear floor-to-wall crease falloff [0..1].
 * `v = 0` touches the wall base (darkest), `v = 1` fades smoothly into the room floor.
 */
export function sampleWallCreaseAlpha(v: number): number {
  if (!Number.isFinite(v)) {
    return 0;
  }
  const t = Math.max(0, Math.min(1, v));
  const inv = 1 - t;
  return inv * inv * (0.45 + 0.55 * inv);
}

/**
 * Computes vertical corner AO falloff [0..1].
 * Peaks softly along the center seam (`u = 0.5`) and deepens near floor (`v = 0`) and ceiling (`v = 1`).
 */
export function sampleVerticalCornerAlpha(u: number, v: number): number {
  if (!Number.isFinite(u) || !Number.isFinite(v)) {
    return 0;
  }
  const across = Math.max(0, Math.min(1, 1 - Math.abs(u - 0.5) * 2));
  const horiz = across * across * (3 - 2 * across);

  const vt = Math.max(0, Math.min(1, v));
  // Slight darkening toward floor (vt=0) and ceiling (vt=1) while keeping mid-wall subtle.
  const endWeight = 0.45 + 0.55 * Math.pow(Math.abs(vt - 0.5) * 2, 1.4);
  return Math.max(0, Math.min(1, horiz * endWeight));
}
