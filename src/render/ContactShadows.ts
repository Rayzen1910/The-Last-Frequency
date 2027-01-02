import * as THREE from 'three';
import type { RenderQualityPreset } from './quality';
import {
  DEFAULT_FLOOR_OFFSET_Y,
  clampShadowOpacity,
  computeFootprintShadowParams,
  getContactShadowQuality,
  sampleRoundedRectShadowAlpha,
  sampleVerticalCornerAlpha,
  sampleWallCreaseAlpha,
  type ContactShadowFootprint,
  type ContactShadowQuality,
  type VerticalCornerAO,
  type WallCreaseAO,
} from './contactShadowConfig';

const BASE_FOOTPRINT_OPACITY = 0.46;
const BASE_CREASE_OPACITY = 0.36;
const BASE_CORNER_OPACITY = 0.28;
const SHADOW_COLOR = 0x050708;

function createCanvasTexture(
  width: number,
  height: number,
  pixelFn: (u: number, v: number) => number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const image = ctx.createImageData(width, height);
    const data = image.data;
    for (let y = 0; y < height; y += 1) {
      // Canvas y=0 maps to UV v=1 with default flipY=true.
      const v = 1 - y / Math.max(1, height - 1);
      for (let x = 0; x < width; x += 1) {
        const u = x / Math.max(1, width - 1);
        const alpha = Math.round(Math.max(0, Math.min(1, pixelFn(u, v))) * 255);
        const idx = (y * width + x) * 4;
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
        data[idx + 3] = alpha;
      }
    }
    ctx.putImageData(image, 0, 0);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function createShadowMaterial(
  alphaMap: THREE.CanvasTexture,
  opacity: number,
  doubleSided = false,
): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: SHADOW_COLOR,
    map: alphaMap,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    fog: true,
  });
}

/**
 * Lightweight, purely visual Ambient Occlusion & Contact Shadow layer using just
 * 3 InstancedMesh draw calls (furniture/prop footprints, floor-to-wall creases,
 * and vertical inner room corners). Never added to static collision / BVH meshes.
 */
export class ContactShadows {
  readonly group: THREE.Group;

  private readonly planeGeometry: THREE.PlaneGeometry;
  private readonly footprintTexture: THREE.CanvasTexture;
  private readonly creaseTexture: THREE.CanvasTexture;
  private readonly cornerTexture: THREE.CanvasTexture;

  private readonly footprintMaterial: THREE.MeshBasicMaterial;
  private readonly creaseMaterial: THREE.MeshBasicMaterial;
  private readonly cornerMaterial: THREE.MeshBasicMaterial;

  private readonly creaseMesh: THREE.InstancedMesh | null;
  private readonly cornerMesh: THREE.InstancedMesh | null;

  private quality: ContactShadowQuality;
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    footprints: readonly ContactShadowFootprint[],
    wallCreases: readonly WallCreaseAO[],
    verticalCorners: readonly VerticalCornerAO[],
    initialPreset: RenderQualityPreset = 'medium',
  ) {
    this.quality = getContactShadowQuality(initialPreset);
    this.group = new THREE.Group();
    this.group.name = 'ContactShadowsAO';

    this.planeGeometry = new THREE.PlaneGeometry(1, 1);

    this.footprintTexture = createCanvasTexture(64, 64, (u, v) =>
      sampleRoundedRectShadowAlpha(u * 2 - 1, v * 2 - 1),
    );
    this.creaseTexture = createCanvasTexture(8, 64, (_u, v) => sampleWallCreaseAlpha(v));
    this.cornerTexture = createCanvasTexture(32, 64, (u, v) => sampleVerticalCornerAlpha(u, v));

    this.footprintMaterial = createShadowMaterial(
      this.footprintTexture,
      clampShadowOpacity(BASE_FOOTPRINT_OPACITY * this.quality.opacityScale),
      false,
    );
    this.creaseMaterial = createShadowMaterial(
      this.creaseTexture,
      clampShadowOpacity(BASE_CREASE_OPACITY * this.quality.opacityScale),
      false,
    );
    this.cornerMaterial = createShadowMaterial(
      this.cornerTexture,
      clampShadowOpacity(BASE_CORNER_OPACITY * this.quality.opacityScale),
      true,
    );

    const dummy = new THREE.Object3D();

    if (footprints.length > 0) {
      const mesh = new THREE.InstancedMesh(this.planeGeometry, this.footprintMaterial, footprints.length);
      mesh.name = 'ContactShadowFootprints';
      mesh.renderOrder = 0;
      for (let i = 0; i < footprints.length; i += 1) {
        const entry = footprints[i]!;
        const computed = computeFootprintShadowParams(entry.width, entry.depth, entry.height);
        dummy.position.set(entry.x, (entry.y ?? 0) + DEFAULT_FLOOR_OFFSET_Y, entry.z);
        dummy.rotation.set(-Math.PI / 2, entry.rotationY, 0, 'YXZ');
        dummy.scale.set(computed.shadowWidth, computed.shadowDepth, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }

    if (wallCreases.length > 0) {
      const mesh = new THREE.InstancedMesh(this.planeGeometry, this.creaseMaterial, wallCreases.length);
      mesh.name = 'WallCreaseAO';
      mesh.renderOrder = 0;
      for (let i = 0; i < wallCreases.length; i += 1) {
        const entry = wallCreases[i]!;
        dummy.position.set(entry.x, (entry.y ?? 0) + DEFAULT_FLOOR_OFFSET_Y + 0.001, entry.z);
        // Plane local -Y (v=0, darkest edge) maps toward local -Z after -PI/2 X rotation.
        dummy.rotation.set(-Math.PI / 2, entry.rotationY, 0, 'YXZ');
        dummy.scale.set(entry.length, entry.depth, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      this.creaseMesh = mesh;
    } else {
      this.creaseMesh = null;
    }

    if (verticalCorners.length > 0) {
      const mesh = new THREE.InstancedMesh(this.planeGeometry, this.cornerMaterial, verticalCorners.length);
      mesh.name = 'VerticalCornerAO';
      mesh.renderOrder = 0;
      for (let i = 0; i < verticalCorners.length; i += 1) {
        const entry = verticalCorners[i]!;
        dummy.position.set(entry.x, (entry.baseY ?? 0) + entry.height / 2, entry.z);
        dummy.rotation.set(0, entry.rotationY, 0);
        dummy.scale.set(entry.width, entry.height, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      this.cornerMesh = mesh;
    } else {
      this.cornerMesh = null;
    }

    this.applyQuality();
    scene.add(this.group);
  }

  private applyQuality(): void {
    this.group.visible = this.quality.enabled;
    this.footprintMaterial.opacity = clampShadowOpacity(BASE_FOOTPRINT_OPACITY * this.quality.opacityScale);
    this.creaseMaterial.opacity = clampShadowOpacity(BASE_CREASE_OPACITY * this.quality.opacityScale);
    this.cornerMaterial.opacity = clampShadowOpacity(BASE_CORNER_OPACITY * this.quality.opacityScale);

    if (this.creaseMesh) {
      this.creaseMesh.visible = this.quality.includeWallCreases;
    }
    if (this.cornerMesh) {
      this.cornerMesh.visible = this.quality.includeVerticalCorners;
    }
  }

  setQuality(preset: RenderQualityPreset): void {
    if (this.disposed) return;
    this.quality = getContactShadowQuality(preset);
    this.applyQuality();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    this.group.clear();
    this.planeGeometry.dispose();
    this.footprintMaterial.dispose();
    this.creaseMaterial.dispose();
    this.cornerMaterial.dispose();
    this.footprintTexture.dispose();
    this.creaseTexture.dispose();
    this.cornerTexture.dispose();
  }
}
