export type RenderQualityPreset = 'low' | 'medium' | 'high';

export interface RenderQualityConfig {
	readonly pixelRatioCap: number;
	readonly msaaSamples: number;
	readonly shadowsEnabled: boolean;
	readonly shadowMapSize: number;
	readonly bloomEnabled: boolean;
	readonly bloomIntensity: number;
	readonly vignetteDarkness: number;
	readonly noiseOpacity: number;
	readonly chromaticAberrationEnabled: boolean;
	readonly anisotropy: number;
	readonly maxPointLights: number;
	readonly fogDensityScale: number;
}

const lowConfig: RenderQualityConfig = {
	pixelRatioCap: 1.0,
	msaaSamples: 0,
	shadowsEnabled: false,
	shadowMapSize: 512,
	bloomEnabled: false,
	bloomIntensity: 0,
	vignetteDarkness: 0.16,
	noiseOpacity: 0.006,
	chromaticAberrationEnabled: false,
	anisotropy: 1,
	maxPointLights: 2,
	fogDensityScale: 1.25,
};

const mediumConfig: RenderQualityConfig = {
	pixelRatioCap: 1.5,
	msaaSamples: 0,
	shadowsEnabled: true,
	shadowMapSize: 1024,
	bloomEnabled: true,
	bloomIntensity: 0.35,
	vignetteDarkness: 0.21,
	noiseOpacity: 0.01,
	chromaticAberrationEnabled: false,
	anisotropy: 2,
	maxPointLights: 4,
	fogDensityScale: 1.1,
};

const highConfig: RenderQualityConfig = {
	pixelRatioCap: 2.0,
	msaaSamples: 4,
	shadowsEnabled: true,
	shadowMapSize: 2048,
	bloomEnabled: true,
	bloomIntensity: 0.55,
	vignetteDarkness: 0.24,
	noiseOpacity: 0.013,
	chromaticAberrationEnabled: true,
	anisotropy: 4,
	maxPointLights: 6,
	fogDensityScale: 1.0,
};

const frozenLow = Object.freeze({ ...lowConfig });
const frozenMedium = Object.freeze({ ...mediumConfig });
const frozenHigh = Object.freeze({ ...highConfig });

export const QUALITY_PRESETS: Readonly<Record<RenderQualityPreset, RenderQualityConfig>> = Object.freeze({
	low: frozenLow,
	medium: frozenMedium,
	high: frozenHigh,
});

export function isRenderQualityPreset(value: unknown): value is RenderQualityPreset {
	return value === 'low' || value === 'medium' || value === 'high';
}

export function resolveRenderQuality(preset: string | null | undefined): RenderQualityPreset {
	if (preset === undefined || preset === null) {
		return 'medium';
	}
	const normalized = preset.trim().toLowerCase();
	if (normalized === 'low' || normalized === 'medium' || normalized === 'high') {
		return normalized;
	}
	return 'medium';
}

export function clampPixelRatio(value: number, cap: number): number {
	// Clamp cap to [1, 4]; NaN/Infinity cap -> 1
	let effectiveCap: number;
	if (Number.isNaN(cap) || !Number.isFinite(cap)) {
		effectiveCap = 1;
	} else {
		effectiveCap = Math.max(1, Math.min(4, cap));
	}

	// Clamp value to [1, effectiveCap]; NaN/Infinity/negative -> 1
	if (Number.isNaN(value) || !Number.isFinite(value) || value < 1) {
		return 1;
	}

	return Math.min(value, effectiveCap);
}

export function getQualityConfig(preset: RenderQualityPreset): RenderQualityConfig {
	return QUALITY_PRESETS[preset];
}