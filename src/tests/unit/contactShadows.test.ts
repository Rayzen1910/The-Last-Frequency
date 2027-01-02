import { describe, expect, it } from 'vitest';
import {
  CONTACT_SHADOW_QUALITY,
  MAX_CONTACT_SHADOW_OPACITY,
  clampShadowOpacity,
  computeFootprintShadowParams,
  getContactShadowQuality,
  sampleRoundedRectShadowAlpha,
  sampleVerticalCornerAlpha,
  sampleWallCreaseAlpha,
} from '../../render/contactShadowConfig';

describe('getContactShadowQuality', () => {
  it('scales AO opacity cleanly across presets and disables vertical corners on low', () => {
    const low = getContactShadowQuality('low');
    const medium = getContactShadowQuality('medium');
    const high = getContactShadowQuality('high');

    expect(low.enabled).toBe(true);
    expect(low.includeWallCreases).toBe(true);
    expect(low.includeVerticalCorners).toBe(false);
    expect(medium.includeVerticalCorners).toBe(true);
    expect(high.includeVerticalCorners).toBe(true);
    expect(low.opacityScale).toBeLessThan(medium.opacityScale);
    expect(medium.opacityScale).toBeLessThan(high.opacityScale);
    expect(CONTACT_SHADOW_QUALITY.high.opacityScale).toBeLessThanOrEqual(1.2);
  });
});

describe('clampShadowOpacity', () => {
  it('clamps invalid, negative, and excessive opacity safely', () => {
    expect(clampShadowOpacity(-0.5)).toBe(0);
    expect(clampShadowOpacity(Number.NaN)).toBe(0);
    expect(clampShadowOpacity(0.32)).toBeCloseTo(0.32);
    expect(clampShadowOpacity(5)).toBe(MAX_CONTACT_SHADOW_OPACITY);
  });
});

describe('computeFootprintShadowParams', () => {
  it('gives taller/heavier objects wider, slightly darker contact shadows than small props', () => {
    const smallProp = computeFootprintShadowParams(0.5, 0.32, 0.12);
    const locker = computeFootprintShadowParams(1.2, 0.75, 1.9);

    expect(locker.spread).toBeGreaterThan(smallProp.spread);
    expect(locker.shadowWidth).toBeGreaterThan(1.2);
    expect(locker.shadowDepth).toBeGreaterThan(0.75);
    expect(locker.opacity).toBeGreaterThan(smallProp.opacity);
    expect(locker.opacity).toBeLessThanOrEqual(MAX_CONTACT_SHADOW_OPACITY);
  });

  it('handles non-positive or NaN dimensions safely', () => {
    const params = computeFootprintShadowParams(0, -1, Number.NaN);
    expect(params.shadowWidth).toBeGreaterThan(0);
    expect(params.shadowDepth).toBeGreaterThan(0);
    expect(params.opacity).toBeGreaterThan(0);
  });
});

describe('procedural AO gradient curves', () => {
  it('feathers rounded-rect contact shadows from center to 0 at edges', () => {
    const center = sampleRoundedRectShadowAlpha(0, 0);
    const mid = sampleRoundedRectShadowAlpha(0.65, 0.65);
    const corner = sampleRoundedRectShadowAlpha(1, 1);

    expect(center).toBe(1);
    expect(center).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(corner);
    expect(corner).toBe(0);
  });

  it('fades wall crease AO smoothly from wall base (v=0) into the room (v=1)', () => {
    expect(sampleWallCreaseAlpha(0)).toBe(1);
    expect(sampleWallCreaseAlpha(0.5)).toBeGreaterThan(sampleWallCreaseAlpha(0.9));
    expect(sampleWallCreaseAlpha(1)).toBe(0);
  });

  it('peaks vertical corner AO along the seam center and deepens near floor/ceiling', () => {
    const centerFloor = sampleVerticalCornerAlpha(0.5, 0);
    const centerMid = sampleVerticalCornerAlpha(0.5, 0.5);
    const edge = sampleVerticalCornerAlpha(0, 0);

    expect(centerFloor).toBeGreaterThan(centerMid);
    expect(centerMid).toBeGreaterThan(edge);
    expect(edge).toBe(0);
  });
});
