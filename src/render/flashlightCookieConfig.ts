export interface CookieRgb01 {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export const FLASHLIGHT_COOKIE_SIZE = 256;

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
 * Deterministic vintage flashlight glass cookie generator.
 * Produces a soft halogen hot-spot, faint concentric reflector rings,
 * subtle aged-glass dust/mottling, and a clean zeroed border so SpotLight.map
 * never projects hard square edges.
 */
export function computeFlashlightCookiePixel(u: number, v: number): CookieRgb01 {
  if (!Number.isFinite(u) || !Number.isFinite(v)) {
    return { r: 0, g: 0, b: 0 };
  }

  const dx = (u - 0.5) * 2;
  const dy = (v - 0.5) * 2;
  const r = Math.hypot(dx, dy);
  if (r >= 0.98) {
    return { r: 0, g: 0, b: 0 };
  }

  const angle = Math.atan2(dy, dx);

  // Subtle concentric reflector ring pattern typical of older 2009 flashlights.
  const reflectorRing =
    1 +
    Math.sin(r * 21.0) * 0.045 * (1 - smoothstep(0.55, 0.95, r)) +
    Math.cos(r * 37.0 - 0.8) * 0.018;

  // Faint deterministic old-glass mottling/imperfections (no harsh blotches).
  const glassMottle =
    1 +
    (Math.sin(angle * 3.0 + r * 7.5) * 0.032 +
      Math.cos(angle * 5.0 - r * 11.2) * 0.02 +
      Math.sin(dx * 19.0 + dy * 17.0) * 0.016) *
      smoothstep(0.08, 0.45, r);

  // Broad bright halogen hot-spot + smooth wide spill cone so the center and mid-beam stay legible.
  const hotSpot = Math.exp(-(r * r) * 4.2) * 0.62;
  const spillFalloff = Math.pow(1 - smoothstep(0.0, 0.98, r), 1.15) * 0.78;

  // Clean zeroed outer rim so the projection edge dissolves naturally.
  const rimMask = 1 - smoothstep(0.84, 0.97, r);
  const intensity = clamp01((hotSpot + spillFalloff) * reflectorRing * glassMottle * rimMask);

  // Subtle halogen warmth at center fading to cool muted glass tint at the edge.
  const coreMix = Math.exp(-(r * r) * 6.0);
  const tintR = 0.84 + coreMix * 0.16;
  const tintG = 0.9 + coreMix * 0.08;
  const tintB = 0.88 - coreMix * 0.04;

  return {
    r: clamp01(intensity * tintR),
    g: clamp01(intensity * tintG),
    b: clamp01(intensity * tintB),
  };
}
