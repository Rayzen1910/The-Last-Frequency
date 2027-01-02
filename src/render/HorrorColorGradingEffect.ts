import { BlendFunction, Effect } from 'postprocessing';
import * as THREE from 'three';
import {
  getColorGradingConfig,
  hexToRgb01,
  type ColorGradingConfig,
} from './colorGradingConfig';
import type { RenderQualityPreset } from './quality';

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uExposure;
  uniform float uContrast;
  uniform float uSaturation;
  uniform vec3 uShadowTint;
  uniform float uShadowStrength;
  uniform vec3 uHighlightTint;
  uniform float uHighlightStrength;
  uniform vec3 uDangerTint;
  uniform float uDangerStrength;

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec3 color = max(inputColor.rgb, vec3(0.0)) * uExposure;

    // Gentle filmic contrast around dark mid-tones.
    const float pivot = 0.22;
    color = max((color - pivot) * uContrast + pivot, vec3(0.0));

    // Slight desaturation matching 2009 Indonesian psychological horror tone.
    float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = mix(vec3(luma), color, uSaturation);

    // Split-tone: cool night slate-blue shadows, warm aged-yellow (#C8A858) highlights.
    float shadowMask = 1.0 - smoothstep(0.0, 0.5, luma);
    float highlightMask = smoothstep(0.28, 1.0, luma);

    float sAmt = shadowMask * uShadowStrength;
    float hAmt = highlightMask * uHighlightStrength;

    color.r = color.r * (1.0 - sAmt * 0.45) + uShadowTint.r * sAmt * 0.14;
    color.g = color.g * (1.0 - sAmt * 0.35) + uShadowTint.g * sAmt * 0.14;
    color.b = color.b * (1.0 - sAmt * 0.15) + uShadowTint.b * sAmt * 0.18;

    color += (uHighlightTint * max(0.2, luma) - color * 0.25) * hAmt * 0.55;

    if (uDangerStrength > 0.001) {
      color = mix(color, uDangerTint * max(0.18, luma), uDangerStrength);
    }

    outputColor = vec4(max(color, vec3(0.0)), inputColor.a);
  }
`;

function toUniformColor(hex: number): THREE.Vector3 {
  const rgb = hexToRgb01(hex);
  return new THREE.Vector3(rgb.r, rgb.g, rgb.b);
}

/**
 * Subtle single-pass cinematic color grading effect placed right before
 * ToneMappingEffect (ACES Filmic) inside the EffectComposer pass.
 * Zero extra render targets; HTML/CSS HUD and text remain untouched.
 */
export class HorrorColorGradingEffect extends Effect {
  private maxDangerStrength: number;

  constructor(initialPreset: RenderQualityPreset = 'medium') {
    const config = getColorGradingConfig(initialPreset);
    super('HorrorColorGradingEffect', FRAGMENT_SHADER, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, THREE.Uniform<unknown>>([
        // Exposure is handled by renderer.toneMappingExposure to avoid double multiplication.
        ['uExposure', new THREE.Uniform(1.0)],
        ['uContrast', new THREE.Uniform(config.contrast)],
        ['uSaturation', new THREE.Uniform(config.saturation)],
        ['uShadowTint', new THREE.Uniform(toUniformColor(config.shadowTintHex))],
        ['uShadowStrength', new THREE.Uniform(config.shadowStrength)],
        ['uHighlightTint', new THREE.Uniform(toUniformColor(config.highlightTintHex))],
        ['uHighlightStrength', new THREE.Uniform(config.highlightStrength)],
        ['uDangerTint', new THREE.Uniform(toUniformColor(config.dangerTintHex))],
        ['uDangerStrength', new THREE.Uniform(0)],
      ]),
    });
    this.maxDangerStrength = config.maxDangerStrength;
  }

  setConfig(config: ColorGradingConfig): void {
    this.maxDangerStrength = config.maxDangerStrength;
    // Keep shader exposure neutral; renderer.toneMappingExposure owns the active exposure value.
    this.uniforms.get('uExposure')!.value = 1.0;
    this.uniforms.get('uContrast')!.value = config.contrast;
    this.uniforms.get('uSaturation')!.value = config.saturation;
    (this.uniforms.get('uShadowTint')!.value as THREE.Vector3).copy(
      toUniformColor(config.shadowTintHex),
    );
    this.uniforms.get('uShadowStrength')!.value = config.shadowStrength;
    (this.uniforms.get('uHighlightTint')!.value as THREE.Vector3).copy(
      toUniformColor(config.highlightTintHex),
    );
    this.uniforms.get('uHighlightStrength')!.value = config.highlightStrength;
    (this.uniforms.get('uDangerTint')!.value as THREE.Vector3).copy(
      toUniformColor(config.dangerTintHex),
    );
  }

  setPreset(preset: RenderQualityPreset): void {
    this.setConfig(getColorGradingConfig(preset));
  }

  setDanger(visualDanger: number): void {
    const safeDanger = Number.isFinite(visualDanger)
      ? Math.max(0, Math.min(1, visualDanger))
      : 0;
    this.uniforms.get('uDangerStrength')!.value = safeDanger * this.maxDangerStrength;
  }
}
