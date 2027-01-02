import * as THREE from 'three';
import type { GameArea } from '../gameplay/SaveGame';
import {
  WIND_AMPLITUDE,
  createWindState,
  updateWindState,
  type MutableWindState,
} from './windSwayConfig';

export interface WindSwayUpdateParams {
  readonly dt: number;
  readonly area: GameArea;
  readonly visualDanger: number;
  readonly reducedMotion: boolean;
}

interface SharedWindUniforms {
  readonly uWindTime: { value: number };
  readonly uWindStrength: { value: number };
}

type SwayKind = 'canopy' | 'bush' | 'cable';

function patchMaterialForWind(
  material: THREE.MeshStandardMaterial,
  uniforms: SharedWindUniforms,
  kind: SwayKind,
): void {
  const amp = WIND_AMPLITUDE[kind];
  material.customProgramCacheKey = () => `wind-sway-${kind}-v1`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = uniforms.uWindTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;

    const header =
      kind === 'cable'
        ? `
          attribute float aCablePin;
          uniform float uWindTime;
          uniform float uWindStrength;
        `
        : `
          uniform float uWindTime;
          uniform float uWindStrength;
        `;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>\n${header}`,
    );

    const maskExpr =
      kind === 'cable'
        ? 'clamp(aCablePin, 0.0, 1.0)'
        : kind === 'bush'
          ? 'pow(clamp((transformed.y + 0.35) / 0.9, 0.0, 1.0), 2.0)'
          : 'smoothstep(-0.85, 1.15, transformed.y)';

    const swayBlock = /* glsl */ `
      #include <begin_vertex>
      if (uWindStrength > 0.001) {
        vec4 windOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float windPhase = windOrigin.x * 0.23 + windOrigin.z * 0.19;
        float windGust =
          sin(uWindTime * 1.15 + windPhase) * 0.68 +
          sin(uWindTime * 2.35 + windPhase * 1.7) * 0.32;
        float windMask = ${maskExpr};
        float windOffset = windGust * ${amp.toFixed(4)} * windMask * uWindStrength;
        transformed.x += windOffset;
        transformed.z += windOffset * 0.58;
      }
    `;

    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', swayBlock);
  };
  material.needsUpdate = true;
}

/**
 * Lightweight GPU vertex-sway controller sharing just 2 uniforms across all
 * outdoor trees, bushes, and utility cables (zero per-frame JS vertex loops).
 */
export class WindSwayController {
  private readonly state: MutableWindState;
  private readonly uniforms: SharedWindUniforms;

  constructor(initialArea: GameArea = 'radio-station') {
    this.state = createWindState(initialArea);
    this.uniforms = {
      uWindTime: { value: this.state.time },
      uWindStrength: { value: this.state.strength },
    };
  }

  applyCanopySway(material: THREE.MeshStandardMaterial): void {
    patchMaterialForWind(material, this.uniforms, 'canopy');
  }

  applyBushSway(material: THREE.MeshStandardMaterial): void {
    patchMaterialForWind(material, this.uniforms, 'bush');
  }

  applyCableSway(material: THREE.MeshStandardMaterial): void {
    patchMaterialForWind(material, this.uniforms, 'cable');
  }

  update(params: WindSwayUpdateParams): void {
    updateWindState(
      this.state,
      params.area,
      params.dt,
      params.visualDanger,
      params.reducedMotion,
    );
    this.uniforms.uWindTime.value = this.state.time;
    this.uniforms.uWindStrength.value = this.state.strength;
  }

  getStrength(): number {
    return this.state.strength;
  }
}
