import { describe, expect, it } from 'vitest';
import {
  FLASHLIGHT_COOKIE_SIZE,
  computeFlashlightCookiePixel,
} from '../../render/flashlightCookieConfig';

describe('computeFlashlightCookiePixel', () => {
  it('has a bright centered hot-spot that falls off softly toward the edge', () => {
    const center = computeFlashlightCookiePixel(0.5, 0.5);
    const mid = computeFlashlightCookiePixel(0.7, 0.5);
    const nearEdge = computeFlashlightCookiePixel(0.92, 0.5);

    const luma = (p: { r: number; g: number; b: number }) =>
      p.r * 0.2126 + p.g * 0.7152 + p.b * 0.0722;

    expect(luma(center)).toBeGreaterThan(0.8);
    expect(luma(center)).toBeGreaterThan(luma(mid));
    expect(luma(mid)).toBeGreaterThan(luma(nearEdge));
    expect(luma(nearEdge)).toBeLessThan(0.15);
  });

  it('zeros the outer rim so SpotLight.map never projects square borders', () => {
    expect(computeFlashlightCookiePixel(0, 0)).toEqual({ r: 0, g: 0, b: 0 });
    expect(computeFlashlightCookiePixel(1, 0)).toEqual({ r: 0, g: 0, b: 0 });
    expect(computeFlashlightCookiePixel(0, 1)).toEqual({ r: 0, g: 0, b: 0 });
    expect(computeFlashlightCookiePixel(1, 1)).toEqual({ r: 0, g: 0, b: 0 });
    expect(computeFlashlightCookiePixel(0.5, 0.0)).toEqual({ r: 0, g: 0, b: 0 });
  });

  it('introduces subtle vintage lens variation rather than a perfectly sterile circle', () => {
    const right = computeFlashlightCookiePixel(0.74, 0.5);
    const left = computeFlashlightCookiePixel(0.26, 0.5);
    const diff = Math.abs(right.g - left.g);

    expect(diff).toBeGreaterThan(0.0001);
    expect(diff).toBeLessThan(0.08);
  });

  it('stays bounded in [0, 1] and handles NaN safely', () => {
    expect(FLASHLIGHT_COOKIE_SIZE).toBe(256);
    expect(computeFlashlightCookiePixel(Number.NaN, 0.5)).toEqual({ r: 0, g: 0, b: 0 });

    const sample = computeFlashlightCookiePixel(0.62, 0.38);
    expect(sample.r).toBeGreaterThanOrEqual(0);
    expect(sample.r).toBeLessThanOrEqual(1);
    expect(sample.g).toBeGreaterThanOrEqual(0);
    expect(sample.g).toBeLessThanOrEqual(1);
    expect(sample.b).toBeGreaterThanOrEqual(0);
    expect(sample.b).toBeLessThanOrEqual(1);
  });
});
