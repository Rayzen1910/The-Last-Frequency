import { describe, it, expect } from 'vitest';
import {
	isRenderQualityPreset,
	resolveRenderQuality,
	clampPixelRatio,
	getQualityConfig,
	QUALITY_PRESETS,
} from '../../render/quality';

describe('RenderQualityPreset', () => {
	it('isRenderQualityPreset accepts the three valid literals', () => {
		expect(isRenderQualityPreset('low')).toBe(true);
		expect(isRenderQualityPreset('medium')).toBe(true);
		expect(isRenderQualityPreset('high')).toBe(true);
	});

	it('isRenderQualityPreset rejects invalid values', () => {
		expect(isRenderQualityPreset('LOW')).toBe(false);
		expect(isRenderQualityPreset('')).toBe(false);
		expect(isRenderQualityPreset(null)).toBe(false);
		expect(isRenderQualityPreset(undefined)).toBe(false);
		expect(isRenderQualityPreset({})).toBe(false);
		expect(isRenderQualityPreset([])).toBe(false);
		expect(isRenderQualityPreset(0)).toBe(false);
	});
});

describe('resolveRenderQuality', () => {
	it('normalises valid preset strings', () => {
		expect(resolveRenderQuality('low')).toBe('low');
		expect(resolveRenderQuality('medium')).toBe('medium');
		expect(resolveRenderQuality('high')).toBe('high');
		expect(resolveRenderQuality('LOW')).toBe('low');
		expect(resolveRenderQuality('  HIGH  ')).toBe('high');
		expect(resolveRenderQuality('MiDe')).toBe('medium');
	});

	it('maps unknown/null/undefined to "medium" without throwing', () => {
		expect(resolveRenderQuality(null)).toBe('medium');
		expect(resolveRenderQuality(undefined)).toBe('medium');
		expect(resolveRenderQuality('unknown')).toBe('medium');
		expect(resolveRenderQuality('')).toBe('medium');
		expect(resolveRenderQuality('invalid')).toBe('medium');
	});
});

describe('clampPixelRatio', () => {
	it('clamps value to [1, effectiveCap] where effectiveCap is clamped to [1, 4]', () => {
		expect(clampPixelRatio(2, 4)).toBe(2);
		expect(clampPixelRatio(3, 4)).toBe(3);
		expect(clampPixelRatio(5, 4)).toBe(4); // cap ceiling 4
		expect(clampPixelRatio(1, 4)).toBe(1);
	});

	it('clamps cap to [1, 4]; NaN/negative cap -> 1', () => {
		expect(clampPixelRatio(2, NaN)).toBe(1); // NaN cap -> 1
		expect(clampPixelRatio(2, Infinity)).toBe(1); // Infinity cap -> 1
		expect(clampPixelRatio(2, 0)).toBe(1); // negative/zero cap -> 1
		expect(clampPixelRatio(2, -5)).toBe(1); // negative cap -> 1
		expect(clampPixelRatio(2, 0.5)).toBe(1); // cap < 1 -> 1
	});

	it('returns 1 for NaN/Infinity/negative value', () => {
		expect(clampPixelRatio(NaN, 4)).toBe(1);
		expect(clampPixelRatio(Infinity, 4)).toBe(1);
		expect(clampPixelRatio(-1, 4)).toBe(1);
		expect(clampPixelRatio(-0.5, 4)).toBe(1);
	});
});

describe('QUALITY_PRESETS ordering', () => {
	it('presets are frozen and ordered high >= medium >= low for pixelRatioCap', () => {
		const lowCap = QUALITY_PRESETS.low.pixelRatioCap;
		const mediumCap = QUALITY_PRESETS.medium.pixelRatioCap;
		const highCap = QUALITY_PRESETS.high.pixelRatioCap;
		expect(highCap).toBe(2);
		expect(mediumCap).toBe(1.5);
		expect(lowCap).toBe(1);
		expect(highCap >= mediumCap).toBe(true);
		expect(mediumCap >= lowCap).toBe(true);
	});

	it('presets are ordered high >= medium >= low for shadowMapSize', () => {
		expect(QUALITY_PRESETS.high.shadowMapSize).toBe(2048);
		expect(QUALITY_PRESETS.medium.shadowMapSize).toBe(1024);
		expect(QUALITY_PRESETS.low.shadowMapSize).toBe(512);
	});

	it('presets are ordered high >= medium >= low for bloomIntensity', () => {
		expect(QUALITY_PRESETS.high.bloomIntensity).toBe(0.55);
		expect(QUALITY_PRESETS.medium.bloomIntensity).toBe(0.35);
		expect(QUALITY_PRESETS.low.bloomIntensity).toBe(0);
	});

	it('presets are ordered high >= medium >= low for maxPointLights', () => {
		expect(QUALITY_PRESETS.high.maxPointLights).toBe(6);
		expect(QUALITY_PRESETS.medium.maxPointLights).toBe(4);
		expect(QUALITY_PRESETS.low.maxPointLights).toBe(2);
	});
});

describe('getQualityConfig', () => {
	it('returns the frozen preset object from QUALITY_PRESETS', () => {
		const lowConfig = getQualityConfig('low');
		const mediumConfig = getQualityConfig('medium');
		const highConfig = getQualityConfig('high');

		expect(lowConfig).toBe(QUALITY_PRESETS.low);
		expect(mediumConfig).toBe(QUALITY_PRESETS.medium);
		expect(highConfig).toBe(QUALITY_PRESETS.high);
	});

	it('returns the same object reference for same preset', () => {
		expect(getQualityConfig('low')).toBe(getQualityConfig('low'));
	});
});