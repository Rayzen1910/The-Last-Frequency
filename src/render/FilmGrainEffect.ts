import { BlendFunction, Effect } from 'postprocessing';
import * as THREE from 'three';

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform float uTime;

  float grainHash(vec2 uv, float t) {
    vec2 shifted = uv + vec2(t * 0.13, t * 0.07);
    return fract(sin(dot(shifted, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    if (uOpacity <= 0.0005) {
      outputColor = inputColor;
      return;
    }

    float luma = dot(inputColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    // Like a 2009 digital camcorder sensor: faint grain in shadows/mid-tones, cleaner highlights.
    float sensorMask = mix(1.0, 0.35, smoothstep(0.25, 0.95, luma));
    float noise = grainHash(uv, uTime) * uOpacity * sensorMask;

    outputColor = vec4(clamp(inputColor.rgb + vec3(noise), 0.0, 1.0), inputColor.a);
  }
`;

/**
 * Ultra-lightweight single-pass monochrome film grain effect evocative of 2009
 * handheld/security cameras. Zero texture fetches and zero extra render targets.
 * Respects the Accessibility toggle and reduced-motion preference.
 */
export class FilmGrainEffect extends Effect {
  constructor(initialOpacity = 0.032) {
    super('FilmGrainEffect', FRAGMENT_SHADER, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, THREE.Uniform<unknown>>([
        ['uOpacity', new THREE.Uniform(Math.max(0, initialOpacity))],
        ['uTime', new THREE.Uniform(0)],
      ]),
    });
  }

  setOpacity(opacity: number): void {
    const safe = Number.isFinite(opacity) ? Math.max(0, opacity) : 0;
    this.uniforms.get('uOpacity')!.value = safe;
  }

  setTime(time: number): void {
    const safe = Number.isFinite(time) ? time : 0;
    this.uniforms.get('uTime')!.value = safe;
  }
}
