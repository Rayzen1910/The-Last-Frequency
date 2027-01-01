import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

/** Result of a ray cast against the lightweight dynamic AABB list. */
export interface DynamicAABBHit {
  readonly id: string;
  readonly distance: number;
  readonly point: THREE.Vector3;
}

/**
 * Lightweight list of axis-aligned boxes for dynamic occluders (doors, lockers,
 * temporary blockers). Kept separate from the static world BVH so toggling a
 * door never triggers a BVH rebuild.
 */
export class DynamicAABBList {
  private readonly boxes = new Map<string, THREE.Box3>();
  private readonly ray = new THREE.Ray();
  private readonly scratch = new THREE.Vector3();

  /** Add or replace a box. The stored box is a defensive clone. */
  add(id: string, box: THREE.Box3): void {
    this.boxes.set(id, box.clone());
  }

  remove(id: string): boolean {
    return this.boxes.delete(id);
  }

  get(id: string): THREE.Box3 | undefined {
    return this.boxes.get(id);
  }

  clear(): void {
    this.boxes.clear();
  }

  get size(): number {
    return this.boxes.size;
  }

  /**
   * Nearest intersection along `direction` within `maxDistance`, or `null`.
   * Does not mutate the caller's vectors. An origin inside a box counts as a
   * hit at distance `0` so the camera never clips through a closed locker.
   */
  raycast(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number,
  ): DynamicAABBHit | null {
    if (maxDistance <= 0 || direction.lengthSq() === 0) {
      return null;
    }

    this.ray.origin.copy(origin);
    this.ray.direction.copy(direction).normalize();

    let bestId: string | null = null;
    let bestDistance = maxDistance;
    const bestPoint = new THREE.Vector3();

    for (const [id, box] of this.boxes) {
      if (box.containsPoint(this.ray.origin)) {
        return { id, distance: 0, point: origin.clone() };
      }

      const hit = this.ray.intersectBox(box, this.scratch);
      if (hit === null) {
        continue;
      }

      const distance = this.ray.origin.distanceTo(hit);
      if (distance <= 0 || distance > bestDistance) {
        continue;
      }
      if (bestId === null || distance < bestDistance) {
        bestId = id;
        bestDistance = distance;
        bestPoint.copy(hit);
      }
    }

    if (bestId === null) {
      return null;
    }
    return { id: bestId, distance: bestDistance, point: bestPoint };
  }
}

export interface CameraControllerOptions {
  camera: THREE.PerspectiveCamera;
  target: THREE.Object3D;
  distance?: number;
  pivotHeight?: number;
  shoulderOffset?: number;
  lookAhead?: number;
  baseFov?: number;
  sprintFov?: number;
  minDistance?: number;
  collisionMargin?: number;
  positionSmoothing?: number;
  rotationSmoothing?: number;
  fovSmoothing?: number;
  staticMeshes?: readonly THREE.Mesh[];
  yaw?: number;
  pitch?: number;
}

export const CAMERA_PITCH_MIN = -1.1;
export const CAMERA_PITCH_MAX = 0.6;

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const MAX_CAMERA_STEP = 0.1;

interface StaticBVHEntry {
  readonly mesh: THREE.Mesh;
  readonly bvh: MeshBVH;
  readonly inverseMatrixWorld: THREE.Matrix4;
}

interface WorldRayHit {
  readonly distance: number;
  readonly point: THREE.Vector3;
}

/**
 * Third-person over-the-shoulder camera.
 * - Exponential smoothing of position, look target and rotation.
 * - Dynamic FOV driven by sprint speed ratio.
 * - Collision raycast against static BVH meshes plus the dynamic AABB list.
 */
export class CameraController {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly target: THREE.Object3D;
  private readonly distance: number;
  private readonly pivotHeight: number;
  private readonly shoulderOffset: number;
  private readonly lookAhead: number;
  private readonly baseFov: number;
  private readonly sprintFov: number;
  private readonly minDistance: number;
  private readonly collisionMargin: number;
  private readonly positionSmoothing: number;
  private readonly rotationSmoothing: number;
  private readonly fovSmoothing: number;

  public yaw: number;
  public pitch: number;

  readonly dynamicColliders = new DynamicAABBList();

  private readonly staticMeshes: StaticBVHEntry[] = [];
  private initialized = false;

  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly pivot = new THREE.Vector3();
  private readonly desiredPosition = new THREE.Vector3();
  private readonly clampedPosition = new THREE.Vector3();
  private readonly smoothedPosition = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly smoothedLookTarget = new THREE.Vector3();
  private readonly rayDirection = new THREE.Vector3();
  private readonly localRay = new THREE.Ray();
  private readonly hitPoint = new THREE.Vector3();
  private readonly targetQuaternion = new THREE.Quaternion();
  private readonly lookMatrix = new THREE.Matrix4();
  private swayPhase = 0;
  private movementSwayEnabled = true;

  constructor(options: CameraControllerOptions) {
    this.camera = options.camera;
    this.target = options.target;
    this.distance = options.distance ?? 3.2;
    this.pivotHeight = options.pivotHeight ?? 1.45;
    this.shoulderOffset = options.shoulderOffset ?? 0.55;
    this.lookAhead = options.lookAhead ?? 8;
    this.baseFov = options.baseFov ?? 60;
    this.sprintFov = options.sprintFov ?? 72;
    this.minDistance = options.minDistance ?? 0.4;
    this.collisionMargin = options.collisionMargin ?? 0.2;
    this.positionSmoothing = options.positionSmoothing ?? 12;
    this.rotationSmoothing = options.rotationSmoothing ?? 16;
    this.fovSmoothing = options.fovSmoothing ?? 6;
    this.yaw = options.yaw ?? 0;
    this.pitch = clamp(options.pitch ?? -0.18, CAMERA_PITCH_MIN, CAMERA_PITCH_MAX);

    for (const mesh of options.staticMeshes ?? []) {
      this.addStaticMesh(mesh);
    }
  }

  /** Add yaw/pitch deltas (caller applies mouse sensitivity). Pitch is clamped. */
  rotateLook(deltaYaw: number, deltaPitch: number): void {
    if (Number.isFinite(deltaYaw)) {
      this.yaw += deltaYaw;
    }
    if (Number.isFinite(deltaPitch)) {
      this.pitch = clamp(this.pitch + deltaPitch, CAMERA_PITCH_MIN, CAMERA_PITCH_MAX);
    }
  }

  setLook(yaw: number, pitch: number): void {
    if (Number.isFinite(yaw)) {
      this.yaw = yaw;
    }
    if (Number.isFinite(pitch)) {
      this.pitch = clamp(pitch, CAMERA_PITCH_MIN, CAMERA_PITCH_MAX);
    }
  }

  setMovementSwayEnabled(enabled: boolean): void {
    this.movementSwayEnabled = enabled;
  }

  /**
   * Cache a static mesh for camera collision. The BVH is built once per
   * geometry and reused across controllers/levels that share the geometry.
   */
  addStaticMesh(mesh: THREE.Mesh): void {
    if (this.staticMeshes.some((entry) => entry.mesh === mesh)) {
      return;
    }

    const geometry = mesh.geometry;
    const existing = geometry.boundsTree;
    const bvh: MeshBVH = existing instanceof MeshBVH ? existing : new MeshBVH(geometry);
    if (existing === undefined) {
      geometry.boundsTree = bvh;
    }

    mesh.updateWorldMatrix(true, false);
    this.staticMeshes.push({
      mesh,
      bvh,
      inverseMatrixWorld: mesh.matrixWorld.clone().invert(),
    });
  }

  /**
   * Update the camera transform. `speedRatio` is the player's current speed
   * divided by sprint speed (0..1) and drives the dynamic FOV.
   */
  update(dt: number, speedRatio = 0): void {
    if (!Number.isFinite(dt) || dt <= 0) {
      return;
    }
    const step = Math.min(dt, MAX_CAMERA_STEP);
    this.updateOrientation();

    this.target.getWorldPosition(this.pivot);
    this.pivot.y += this.pivotHeight;

    this.desiredPosition
      .copy(this.pivot)
      .addScaledVector(this.forward, -this.distance)
      .addScaledVector(this.right, this.shoulderOffset);

    this.rayDirection.copy(this.desiredPosition).sub(this.pivot);
    const desiredDistance = this.rayDirection.length();
    if (desiredDistance > 1e-6) {
      this.rayDirection.multiplyScalar(1 / desiredDistance);
      const hit = this.raycastWorld(this.pivot, this.rayDirection, desiredDistance);
      const allowedDistance =
        hit === null
          ? desiredDistance
          : clamp(hit.distance - this.collisionMargin, this.minDistance, desiredDistance);
      this.clampedPosition.copy(this.pivot).addScaledVector(this.rayDirection, allowedDistance);
    } else {
      this.clampedPosition.copy(this.desiredPosition);
    }

    this.lookTarget
      .copy(this.pivot)
      .addScaledVector(this.forward, this.lookAhead)
      .addScaledVector(this.right, this.shoulderOffset);

    const isFirstUpdate = !this.initialized;
    const positionAlpha = isFirstUpdate ? 1 : 1 - Math.exp(-this.positionSmoothing * step);
    const rotationAlpha = isFirstUpdate ? 1 : 1 - Math.exp(-this.rotationSmoothing * step);

    if (isFirstUpdate) {
      this.smoothedPosition.copy(this.clampedPosition);
      this.smoothedLookTarget.copy(this.lookTarget);
      this.initialized = true;
    } else {
      this.smoothedPosition.lerp(this.clampedPosition, positionAlpha);
      this.smoothedLookTarget.lerp(this.lookTarget, rotationAlpha);
    }

    this.camera.position.copy(this.smoothedPosition);
    if (this.movementSwayEnabled && speedRatio > 0.02) {
      this.swayPhase += step * (7 + 4 * clamp(speedRatio, 0, 1));
      const amplitude = Math.min(speedRatio, 1);
      this.camera.position.addScaledVector(this.right, Math.sin(this.swayPhase) * 0.012 * amplitude);
      this.camera.position.y += (1 - Math.cos(this.swayPhase * 2)) * 0.008 * amplitude;
    } else if (!this.movementSwayEnabled) {
      this.swayPhase = 0;
    }
    this.lookMatrix.lookAt(this.smoothedPosition, this.smoothedLookTarget, WORLD_UP);
    this.targetQuaternion.setFromRotationMatrix(this.lookMatrix);
    this.camera.quaternion.slerp(this.targetQuaternion, rotationAlpha);

    const targetFov = this.baseFov + (this.sprintFov - this.baseFov) * clamp(speedRatio, 0, 1);
    const nextFov = isFirstUpdate ? this.baseFov : damp(this.camera.fov, targetFov, this.fovSmoothing, step);
    if (Math.abs(nextFov - this.camera.fov) > 1e-4) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Release internal references only. Static geometry/material/texture remain
   * owned by the ResourceRegistry; this controller never disposes shared assets.
   */
  dispose(): void {
    this.staticMeshes.length = 0;
    this.dynamicColliders.clear();
    this.initialized = false;
  }

  private updateOrientation(): void {
    const cosPitch = Math.cos(this.pitch);
    this.forward.set(
      -Math.sin(this.yaw) * cosPitch,
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * cosPitch,
    );
    this.right.crossVectors(this.forward, WORLD_UP).normalize();
  }

  private raycastWorld(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number,
  ): WorldRayHit | null {
    const staticHit = this.raycastStatic(origin, direction, maxDistance);
    const dynamicHit = this.dynamicColliders.raycast(origin, direction, maxDistance);

    if (dynamicHit !== null && (staticHit === null || dynamicHit.distance < staticHit.distance)) {
      return { distance: dynamicHit.distance, point: dynamicHit.point };
    }
    return staticHit;
  }

  private raycastStatic(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number,
  ): WorldRayHit | null {
    let best: WorldRayHit | null = null;

    for (const entry of this.staticMeshes) {
      this.localRay.origin.copy(origin).applyMatrix4(entry.inverseMatrixWorld);
      this.localRay.direction.copy(direction).transformDirection(entry.inverseMatrixWorld);

      const hit = entry.bvh.raycastFirst(this.localRay, THREE.DoubleSide, 0, maxDistance);
      if (hit === null) {
        continue;
      }

      this.hitPoint.copy(hit.point).applyMatrix4(entry.mesh.matrixWorld);
      const distance = origin.distanceTo(this.hitPoint);
      if (distance > maxDistance) {
        continue;
      }
      if (best === null || distance < best.distance) {
        best = { distance, point: this.hitPoint.clone() };
      }
    }

    return best;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}
