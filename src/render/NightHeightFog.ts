import * as THREE from 'three';
import type { GameArea } from '../gameplay/SaveGame';
import { AREA_LAYOUTS } from '../world/AreaLayout';
import {
  DANGER_FOG_COLOR_HEX,
  createFogState,
  getEffectiveFogProfile,
  getFlashlightClearance,
  smoothFogState,
  type MutableFogState,
} from './heightFogConfig';

export interface HeightFogUpdateParams {
  readonly dt: number;
  readonly area: GameArea;
  readonly visualDanger: number;
  readonly flashlightOn: boolean;
  readonly clock: number;
  readonly reducedMotion: boolean;
}

interface SharedHeightFogUniforms {
  readonly uHeightFogColor: THREE.IUniform<THREE.Color>;
  readonly uHeightFogBaseY: THREE.IUniform<number>;
  readonly uHeightFogFalloff: THREE.IUniform<number>;
  readonly uHeightFogDensity: THREE.IUniform<number>;
  readonly uHeightFogDistanceScale: THREE.IUniform<number>;
  readonly uHeightFogMaxOpacity: THREE.IUniform<number>;
  readonly uHeightFogClearNear: THREE.IUniform<number>;
  readonly uHeightFogClearFar: THREE.IUniform<number>;
}

interface MistPatch {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  readonly originX: number;
  readonly originZ: number;
  readonly baseY: number;
  readonly baseOpacity: number;
  readonly driftRadius: number;
  readonly driftSpeed: number;
  readonly phase: number;
}

const HEIGHT_FOG_CACHE_KEY = 'night-height-fog-v1';

const VERTEX_PARS_INJECTION = `
varying float vHeightFogWorldY;
#include <fog_pars_vertex>
`;

const VERTEX_FOG_INJECTION = `
vec4 hfWorldPos = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  hfWorldPos = batchingMatrix * hfWorldPos;
#endif
#ifdef USE_INSTANCING
  hfWorldPos = instanceMatrix * hfWorldPos;
#endif
hfWorldPos = modelMatrix * hfWorldPos;
vHeightFogWorldY = hfWorldPos.y;
#include <fog_vertex>
`;

const FRAGMENT_PARS_INJECTION = `
varying float vHeightFogWorldY;
uniform vec3 uHeightFogColor;
uniform float uHeightFogBaseY;
uniform float uHeightFogFalloff;
uniform float uHeightFogDensity;
uniform float uHeightFogDistanceScale;
uniform float uHeightFogMaxOpacity;
uniform float uHeightFogClearNear;
uniform float uHeightFogClearFar;
#include <fog_pars_fragment>
`;

const FRAGMENT_FOG_REPLACEMENT = `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif

  float hfHeightMask = exp( - max( 0.0, vHeightFogWorldY - uHeightFogBaseY ) * uHeightFogFalloff );
  float hfScaledDist = vFogDepth * uHeightFogDistanceScale;
  float hfDistanceMask = 1.0 - exp( - hfScaledDist * hfScaledDist );
  float hfClearMask = smoothstep( uHeightFogClearNear, uHeightFogClearFar, vFogDepth );
  float hfExtra = clamp( hfHeightMask * hfDistanceMask * uHeightFogDensity * hfClearMask, 0.0, uHeightFogMaxOpacity );

  vec3 hfBaseMixed = mix( gl_FragColor.rgb, fogColor, fogFactor );
  gl_FragColor.rgb = mix( hfBaseMixed, uHeightFogColor, hfExtra );
#endif
`;

function createSoftMistTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    ctx.clearRect(0, 0, size, size);
    const half = size / 2;
    const gradient = ctx.createRadialGradient(half, half, size * 0.06, half, half, half);
    gradient.addColorStop(0, 'rgba(205, 224, 232, 0.72)');
    gradient.addColorStop(0.45, 'rgba(170, 195, 206, 0.34)');
    gradient.addColorStop(0.78, 'rgba(130, 156, 170, 0.09)');
    gradient.addColorStop(1, 'rgba(110, 136, 150, 0.0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);

    // Subtle secondary lobes so the ground mist feels organic rather than a flat disc.
    const lobes = [
      [0.36, 0.42, 0.32, 0.14],
      [0.66, 0.56, 0.34, 0.13],
      [0.48, 0.68, 0.28, 0.11],
    ] as const;
    for (const [cx, cy, r, alpha] of lobes) {
      const lobeGrad = ctx.createRadialGradient(
        cx * size,
        cy * size,
        0,
        cx * size,
        cy * size,
        r * size,
      );
      lobeGrad.addColorStop(0, `rgba(215, 232, 238, ${alpha})`);
      lobeGrad.addColorStop(1, 'rgba(180, 204, 214, 0.0)');
      ctx.fillStyle = lobeGrad;
      ctx.fillRect(0, 0, size, size);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function isPatchableMaterial(material: THREE.Material): boolean {
  if (
    material instanceof THREE.MeshStandardMaterial ||
    material instanceof THREE.MeshPhongMaterial ||
    material instanceof THREE.MeshLambertMaterial
  ) {
    return material.fog;
  }
  return false;
}

/**
 * Lightweight night + height fog controller.
 * - Zero extra post-processing passes (injects directly into existing materials via shared uniforms).
 * - Thickens near the ground and in outdoor Desa Wanasetra / Hutan Terlarang areas.
 * - Keeps the player's flashlight throw crisp via a near-camera clearance ramp.
 */
export class NightHeightFog {
  private readonly scene: THREE.Scene;
  private readonly fog: THREE.FogExp2;
  private readonly dangerColor = new THREE.Color(DANGER_FOG_COLOR_HEX);
  private readonly baseColor = new THREE.Color();
  private readonly groundColor = new THREE.Color();
  private readonly state: MutableFogState;
  private readonly uniforms: SharedHeightFogUniforms;
  private readonly patchedMaterials = new WeakSet<THREE.Material>();
  private readonly mistPatches: MistPatch[] = [];
  private readonly mistGroup = new THREE.Group();
  private readonly mistTexture: THREE.CanvasTexture;
  private fogDensityScale: number;
  private clearNearCurrent: number;
  private clearFarCurrent: number;

  constructor(
    scene: THREE.Scene,
    initialArea: GameArea,
    fogDensityScale = 1.0,
  ) {
    this.scene = scene;
    this.fogDensityScale = fogDensityScale;

    const initialProfile = getEffectiveFogProfile(initialArea, fogDensityScale);
    this.state = createFogState(initialProfile);

    this.baseColor.setHex(initialProfile.baseColorHex);
    this.groundColor.setHex(initialProfile.groundColorHex);
    this.fog = new THREE.FogExp2(this.baseColor.clone(), initialProfile.baseDensity);
    this.scene.fog = this.fog;
    this.scene.background = this.fog.color.clone();

    const clearance = getFlashlightClearance(false);
    this.clearNearCurrent = clearance.clearNear;
    this.clearFarCurrent = clearance.clearFar;

    this.uniforms = {
      uHeightFogColor: { value: this.groundColor.clone() },
      uHeightFogBaseY: { value: this.state.baseHeight },
      uHeightFogFalloff: { value: this.state.heightFalloff },
      uHeightFogDensity: { value: this.state.heightDensity },
      uHeightFogDistanceScale: { value: this.state.distanceScale },
      uHeightFogMaxOpacity: { value: this.state.maxHeightOpacity },
      uHeightFogClearNear: { value: this.clearNearCurrent },
      uHeightFogClearFar: { value: this.clearFarCurrent },
    };

    this.mistGroup.name = 'night-height-fog-mist';
    this.mistTexture = createSoftMistTexture();
    this.buildOutdoorMistPatches();
    this.scene.add(this.mistGroup);
  }

  private buildOutdoorMistPatches(): void {
    const village = AREA_LAYOUTS.find((entry) => entry.id === 'village');
    const forest = AREA_LAYOUTS.find((entry) => entry.id === 'forest');

    const definitions: Array<{
      x: number;
      z: number;
      y: number;
      sizeX: number;
      sizeZ: number;
      opacity: number;
      driftRadius: number;
      driftSpeed: number;
      phase: number;
      color: number;
    }> = [];

    if (village) {
      // Layered low-lying ground mist across Desa Wanasetra outdoor streets & yards.
      definitions.push(
        {
          x: village.centerX,
          z: village.centerZ,
          y: 0.14,
          sizeX: 34,
          sizeZ: 38,
          opacity: 0.18,
          driftRadius: 1.6,
          driftSpeed: 0.08,
          phase: 0.0,
          color: 0x263844,
        },
        {
          x: village.centerX - 8,
          z: village.centerZ - 6,
          y: 0.34,
          sizeX: 26,
          sizeZ: 28,
          opacity: 0.12,
          driftRadius: 2.1,
          driftSpeed: 0.065,
          phase: 1.7,
          color: 0x2c404c,
        },
        {
          x: village.centerX + 9,
          z: village.centerZ + 6,
          y: 0.24,
          sizeX: 24,
          sizeZ: 26,
          opacity: 0.13,
          driftRadius: 1.8,
          driftSpeed: 0.072,
          phase: 3.1,
          color: 0x23343f,
        },
      );
    }

    if (forest) {
      // Transitional ground haze creeping out from Hutan Terlarang toward the village.
      definitions.push({
        x: forest.centerX + 6,
        z: forest.centerZ + 12,
        y: 0.28,
        sizeX: 32,
        sizeZ: 34,
        opacity: 0.16,
        driftRadius: 2.4,
        driftSpeed: 0.06,
        phase: 2.4,
        color: 0x1d2e35,
      });
    }

    for (const def of definitions) {
      const geometry = new THREE.PlaneGeometry(def.sizeX, def.sizeZ);
      geometry.rotateX(-Math.PI / 2);
      const material = new THREE.MeshBasicMaterial({
        map: this.mistTexture,
        color: def.color,
        transparent: true,
        opacity: def.opacity * this.state.mistOpacity,
        depthWrite: false,
        fog: true,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(def.x, def.y, def.z);
      mesh.renderOrder = 1;
      // Never intercept gameplay or interaction raycasts.
      mesh.raycast = () => undefined;
      this.mistGroup.add(mesh);
      this.mistPatches.push({
        mesh,
        material,
        originX: def.x,
        originZ: def.z,
        baseY: def.y,
        baseOpacity: def.opacity,
        driftRadius: def.driftRadius,
        driftSpeed: def.driftSpeed,
        phase: def.phase,
      });
    }
  }

  public setQualityScale(fogDensityScale: number): void {
    this.fogDensityScale = fogDensityScale;
  }

  public patchMaterial(material: THREE.Material): void {
    if (this.patchedMaterials.has(material) || !isPatchableMaterial(material)) {
      return;
    }
    this.patchedMaterials.add(material);
    const previousCompile = material.onBeforeCompile;
    const uniforms = this.uniforms;

    material.customProgramCacheKey = () => HEIGHT_FOG_CACHE_KEY;
    material.onBeforeCompile = (shader, renderer) => {
      if (typeof previousCompile === 'function') {
        previousCompile.call(material, shader, renderer);
      }
      shader.uniforms.uHeightFogColor = uniforms.uHeightFogColor;
      shader.uniforms.uHeightFogBaseY = uniforms.uHeightFogBaseY;
      shader.uniforms.uHeightFogFalloff = uniforms.uHeightFogFalloff;
      shader.uniforms.uHeightFogDensity = uniforms.uHeightFogDensity;
      shader.uniforms.uHeightFogDistanceScale = uniforms.uHeightFogDistanceScale;
      shader.uniforms.uHeightFogMaxOpacity = uniforms.uHeightFogMaxOpacity;
      shader.uniforms.uHeightFogClearNear = uniforms.uHeightFogClearNear;
      shader.uniforms.uHeightFogClearFar = uniforms.uHeightFogClearFar;

      shader.vertexShader = shader.vertexShader
        .replace('#include <fog_pars_vertex>', VERTEX_PARS_INJECTION)
        .replace('#include <fog_vertex>', VERTEX_FOG_INJECTION);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <fog_pars_fragment>', FRAGMENT_PARS_INJECTION)
        .replace('#include <fog_fragment>', FRAGMENT_FOG_REPLACEMENT);
    };
    material.needsUpdate = true;
  }

  public applyToScene(root: THREE.Object3D = this.scene): void {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) {
        return;
      }
      const { material } = obj;
      if (Array.isArray(material)) {
        for (const entry of material) {
          this.patchMaterial(entry);
        }
      } else {
        this.patchMaterial(material);
      }
    });
  }

  public update(params: HeightFogUpdateParams): void {
    const target = getEffectiveFogProfile(params.area, this.fogDensityScale);
    smoothFogState(this.state, target, params.dt, 1.45);

    const clearance = getFlashlightClearance(params.flashlightOn);
    const clearAlpha = params.dt > 0 ? 1 - Math.exp(-4.5 * Math.min(params.dt, 0.25)) : 1;
    this.clearNearCurrent += (clearance.clearNear - this.clearNearCurrent) * clearAlpha;
    this.clearFarCurrent += (clearance.clearFar - this.clearFarCurrent) * clearAlpha;

    const dangerBlend = Math.max(0, Math.min(1, params.visualDanger)) * 0.28;
    this.baseColor.setRGB(this.state.baseR, this.state.baseG, this.state.baseB);
    this.fog.color.copy(this.baseColor).lerp(this.dangerColor, dangerBlend);
    this.fog.density = this.state.baseDensity;

    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(this.fog.color);
    }

    this.groundColor.setRGB(this.state.groundR, this.state.groundG, this.state.groundB);
    this.uniforms.uHeightFogColor.value.copy(this.groundColor).lerp(this.dangerColor, dangerBlend * 0.65);
    this.uniforms.uHeightFogBaseY.value = this.state.baseHeight;
    this.uniforms.uHeightFogFalloff.value = this.state.heightFalloff;
    this.uniforms.uHeightFogDensity.value = this.state.heightDensity;
    this.uniforms.uHeightFogDistanceScale.value = this.state.distanceScale;
    this.uniforms.uHeightFogMaxOpacity.value = this.state.maxHeightOpacity;
    this.uniforms.uHeightFogClearNear.value = this.clearNearCurrent;
    this.uniforms.uHeightFogClearFar.value = this.clearFarCurrent;

    // Gentle low-lying mist drift in Desa Wanasetra (paused when reduced motion is enabled).
    for (const patch of this.mistPatches) {
      patch.material.opacity = patch.baseOpacity * this.state.mistOpacity;
      if (!params.reducedMotion) {
        const t = params.clock * patch.driftSpeed + patch.phase;
        patch.mesh.position.x = patch.originX + Math.sin(t) * patch.driftRadius;
        patch.mesh.position.z = patch.originZ + Math.cos(t * 0.85) * patch.driftRadius * 0.7;
        patch.mesh.position.y = patch.baseY + Math.sin(t * 1.4) * 0.035;
      }
    }
  }

  public dispose(): void {
    for (const patch of this.mistPatches) {
      patch.mesh.geometry.dispose();
      patch.material.dispose();
    }
    this.mistPatches.length = 0;
    this.mistTexture.dispose();
    this.scene.remove(this.mistGroup);
  }
}
