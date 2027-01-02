import * as THREE from 'three';
import type { GameArea } from '../gameplay/SaveGame';
import type { RenderQualityPreset } from './quality';
import {
  FLASHLIGHT_BEAM_DIMENSIONS,
  MAX_SHAFT_OPACITY,
  createBeamState,
  getAreaBeamProfile,
  getFlashlightBeamQuality,
  smoothBeamState,
  type FlashlightBeamQuality,
  type MutableBeamState,
} from './flashlightBeamConfig';

export interface VolumetricBeamUpdateParams {
  readonly dt: number;
  readonly area: GameArea;
  readonly flashlightOn: boolean;
  readonly intensityFactor: number;
  readonly visualDanger: number;
  readonly clock: number;
  readonly reducedMotion: boolean;
}

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uNearFade;
  uniform float uAxialFalloff;
  uniform float uEdgePower;
  uniform float uTime;
  uniform float uShimmer;
  uniform float uMistDensity;
  uniform float uDanger;

  varying vec2 vUv;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
    float along = vUv.y;
    float nearFade = smoothstep(0.0, uNearFade, along);
    float farFade = pow(max(0.0, 1.0 - along), uAxialFalloff);

    float ndv = abs(dot(normalize(vWorldNormal), normalize(vViewDir)));
    float edgeFade = pow(max(0.0, ndv), uEdgePower);

    // Lightweight dual-wave mist drift (no texture fetches).
    float wispA = sin(along * 11.0 - uTime * 0.45 + vUv.x * 12.56637);
    float wispB = sin(along * 6.5 - uTime * 0.28 - vUv.x * 6.28318);
    float mistMod = 1.0 + uShimmer * uMistDensity * (0.55 * wispA + 0.45 * wispB);

    float alpha = nearFade * farFade * edgeFade * uOpacity * max(0.35, mistMod);
    alpha = clamp(alpha, 0.0, ${MAX_SHAFT_OPACITY.toFixed(3)});
    if (alpha < 0.001) discard;

    // Subtle desaturated rust-red tint under extreme danger without becoming bright or garish.
    vec3 dangerTint = vec3(0.55, 0.22, 0.20);
    vec3 color = mix(uColor, dangerTint, clamp(uDanger, 0.0, 1.0) * 0.16);

    gl_FragColor = vec4(color * alpha, alpha);
  }
`;

function createShaftMaterial(
  colorHex: number,
  opacity: number,
  nearFade: number,
  axialFalloff: number,
  edgePower: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uNearFade: { value: nearFade },
      uAxialFalloff: { value: axialFalloff },
      uEdgePower: { value: edgePower },
      uTime: { value: 0 },
      uShimmer: { value: 0 },
      uMistDensity: { value: 0.5 },
      uDanger: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
}

function buildConeGeometry(
  nearRadius: number,
  farRadius: number,
  length: number,
  radialSegments: number,
): THREE.CylinderGeometry {
  // CylinderGeometry +Y maps to -Z after rotating X by -PI/2, so radiusTop is the far end.
  const geometry = new THREE.CylinderGeometry(
    farRadius,
    nearRadius,
    length,
    radialSegments,
    1,
    true,
  );
  return geometry;
}

/**
 * Lightweight GPU volumetric flashlight cone ("light shaft") attached to the player's
 * flashlight mount. Uses a single-pass custom ShaderMaterial with soft Fresnel edges,
 * near-lens fade, axial exponential decay, and subtle animated night mist wisps.
 */
export class VolumetricFlashlightBeam {
  readonly group: THREE.Group;

  private readonly state: MutableBeamState;
  private quality: FlashlightBeamQuality;
  private outerMesh: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  private coreMesh: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  private disposed = false;

  constructor(initialArea: GameArea, preset: RenderQualityPreset = 'medium') {
    const profile = getAreaBeamProfile(initialArea);
    this.state = createBeamState(profile);
    this.quality = getFlashlightBeamQuality(preset);

    this.group = new THREE.Group();
    this.group.name = 'VolumetricFlashlightBeam';
    this.group.visible = false;

    const dims = FLASHLIGHT_BEAM_DIMENSIONS;
    const outerMaterial = createShaftMaterial(
      profile.beamColorHex,
      profile.outerOpacity,
      0.12,
      1.85,
      2.35,
    );
    const coreMaterial = createShaftMaterial(
      profile.coreColorHex,
      profile.coreOpacity,
      0.1,
      2.2,
      3.1,
    );

    this.outerMesh = new THREE.Mesh(
      buildConeGeometry(dims.outerNearRadius, dims.outerFarRadius, dims.outerLength, this.quality.radialSegments),
      outerMaterial,
    );
    this.outerMesh.name = 'FlashlightOuterShaft';
    this.outerMesh.rotation.x = -Math.PI / 2;
    this.outerMesh.position.set(0, 0, dims.mountOffsetZ - dims.outerLength / 2);
    this.outerMesh.renderOrder = 1;
    this.outerMesh.frustumCulled = false;

    this.coreMesh = new THREE.Mesh(
      buildConeGeometry(dims.coreNearRadius, dims.coreFarRadius, dims.coreLength, Math.max(12, this.quality.radialSegments - 4)),
      coreMaterial,
    );
    this.coreMesh.name = 'FlashlightCoreShaft';
    this.coreMesh.rotation.x = -Math.PI / 2;
    this.coreMesh.position.set(0, 0, dims.mountOffsetZ - dims.coreLength / 2);
    this.coreMesh.renderOrder = 2;
    this.coreMesh.frustumCulled = false;
    this.coreMesh.visible = this.quality.includeCore;

    this.group.add(this.outerMesh, this.coreMesh);
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  setQuality(preset: RenderQualityPreset): void {
    if (this.disposed) return;
    const nextQuality = getFlashlightBeamQuality(preset);
    if (nextQuality.radialSegments !== this.quality.radialSegments) {
      const dims = FLASHLIGHT_BEAM_DIMENSIONS;
      this.outerMesh.geometry.dispose();
      this.outerMesh.geometry = buildConeGeometry(
        dims.outerNearRadius,
        dims.outerFarRadius,
        dims.outerLength,
        nextQuality.radialSegments,
      );
      this.coreMesh.geometry.dispose();
      this.coreMesh.geometry = buildConeGeometry(
        dims.coreNearRadius,
        dims.coreFarRadius,
        dims.coreLength,
        Math.max(12, nextQuality.radialSegments - 4),
      );
    }
    this.quality = nextQuality;
    this.coreMesh.visible = nextQuality.includeCore;
  }

  update(params: VolumetricBeamUpdateParams): void {
    if (this.disposed) return;

    this.group.visible = params.flashlightOn;
    if (!params.flashlightOn) {
      return;
    }

    const target = getAreaBeamProfile(params.area);
    smoothBeamState(this.state, target, params.dt, 2.0);

    const safeIntensity = Number.isFinite(params.intensityFactor)
      ? Math.max(0, Math.min(1.2, params.intensityFactor))
      : 1;
    const shimmer = params.reducedMotion ? 0 : this.quality.shimmerStrength;
    const danger = Number.isFinite(params.visualDanger)
      ? Math.max(0, Math.min(1, params.visualDanger))
      : 0;

    const outerOpacity = Math.min(
      MAX_SHAFT_OPACITY,
      this.state.outerOpacity * this.quality.opacityScale * safeIntensity,
    );
    const outerUniforms = this.outerMesh.material.uniforms;
    outerUniforms.uColor.value.setRGB(this.state.outerR, this.state.outerG, this.state.outerB);
    outerUniforms.uOpacity.value = outerOpacity;
    outerUniforms.uTime.value = params.clock;
    outerUniforms.uShimmer.value = shimmer;
    outerUniforms.uMistDensity.value = this.state.mistDensity;
    outerUniforms.uDanger.value = danger;

    if (this.coreMesh.visible) {
      const coreOpacity = Math.min(
        MAX_SHAFT_OPACITY * 0.65,
        this.state.coreOpacity * this.quality.opacityScale * safeIntensity,
      );
      const coreUniforms = this.coreMesh.material.uniforms;
      coreUniforms.uColor.value.setRGB(this.state.coreR, this.state.coreG, this.state.coreB);
      coreUniforms.uOpacity.value = coreOpacity;
      coreUniforms.uTime.value = params.clock;
      coreUniforms.uShimmer.value = shimmer * 0.6;
      coreUniforms.uMistDensity.value = this.state.mistDensity;
      coreUniforms.uDanger.value = danger;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.outerMesh.geometry.dispose();
    this.outerMesh.material.dispose();
    this.coreMesh.geometry.dispose();
    this.coreMesh.material.dispose();
    this.group.clear();
  }
}
