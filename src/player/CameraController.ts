import * as THREE from 'three';

export interface CameraControllerOptions {
  camera: THREE.PerspectiveCamera;
  target: THREE.Object3D;
  eyeHeight?: number;
  baseFov?: number;
  sprintFov?: number;
  positionSmoothing?: number;
  fovSmoothing?: number;
  yaw?: number;
  pitch?: number;
}

export const CAMERA_PITCH_MIN = -Math.PI / 2 + 0.05;
export const CAMERA_PITCH_MAX = Math.PI / 2 - 0.05;
const MAX_CAMERA_STEP = 0.1;

/**
 * First-person camera attached to the player's eye position.
 * Rotation follows mouse input directly; only vertical head position is
 * smoothed to avoid a delayed response to look controls.
 */
export class CameraController {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly target: THREE.Object3D;
  private readonly eyeHeight: number;
  private baseFov: number;
  private readonly positionSmoothing: number;
  private readonly fovSmoothing: number;

  public yaw: number;
  public pitch: number;

  private initialized = false;
  private readonly desiredPosition = new THREE.Vector3();
  private readonly smoothedPosition = new THREE.Vector3();
  private swayPhase = 0;
  private movementSwayEnabled = true;
  private readonly sprintFovOffset: number;

  constructor(options: CameraControllerOptions) {
    this.camera = options.camera;
    this.target = options.target;
    this.eyeHeight = options.eyeHeight ?? 1.55;
    this.baseFov = options.baseFov ?? 75;
    this.sprintFovOffset = options.sprintFov === undefined ? 2 : options.sprintFov - this.baseFov;
    this.positionSmoothing = options.positionSmoothing ?? 24;
    this.fovSmoothing = options.fovSmoothing ?? 6;
    this.yaw = options.yaw ?? 0;
    this.pitch = clamp(options.pitch ?? 0, CAMERA_PITCH_MIN, CAMERA_PITCH_MAX);
    this.camera.rotation.order = 'YXZ';
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  /** Apply mouse-look deltas. Pitch is clamped to avoid camera inversion. */
  rotateLook(deltaYaw: number, deltaPitch: number): void {
    if (Number.isFinite(deltaYaw)) {
      this.yaw = wrapAngle(this.yaw + deltaYaw);
    }
    if (Number.isFinite(deltaPitch)) {
      this.pitch = clamp(this.pitch + deltaPitch, CAMERA_PITCH_MIN, CAMERA_PITCH_MAX);
    }
  }

  setLook(yaw: number, pitch: number): void {
    if (Number.isFinite(yaw)) {
      this.yaw = wrapAngle(yaw);
    }
    if (Number.isFinite(pitch)) {
      this.pitch = clamp(pitch, CAMERA_PITCH_MIN, CAMERA_PITCH_MAX);
    }
    this.initialized = false;
  }

  setFov(value: number): void {
    if (!Number.isFinite(value)) {
      throw new RangeError('Camera field of view must be finite.');
    }
    this.baseFov = clamp(value, 50, 110);
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  getLookDirection(out: THREE.Vector3 = new THREE.Vector3()): THREE.Vector3 {
    const cosPitch = Math.cos(this.pitch);
    return out.set(
      -Math.sin(this.yaw) * cosPitch,
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * cosPitch,
    ).normalize();
  }

  setMovementSwayEnabled(enabled: boolean): void {
    this.movementSwayEnabled = enabled;
  }

  /**
   * Update the camera transform. `speedRatio` is the player's current speed
   * divided by sprint speed (0..1) and drives the dynamic FOV.
   */
  update(dt: number, speedRatio = 0, eyeHeight = this.eyeHeight): void {
    if (!Number.isFinite(dt) || dt <= 0) {
      return;
    }
    const step = Math.min(dt, MAX_CAMERA_STEP);
    this.target.getWorldPosition(this.desiredPosition);
    this.desiredPosition.y += eyeHeight;
    if (!this.initialized) {
      this.smoothedPosition.copy(this.desiredPosition);
      this.initialized = true;
    } else {
      this.smoothedPosition.lerp(
        this.desiredPosition,
        1 - Math.exp(-this.positionSmoothing * step),
      );
    }

    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.position.copy(this.smoothedPosition);
    if (this.movementSwayEnabled && speedRatio > 0.02) {
      this.swayPhase += step * (7 + 4 * clamp(speedRatio, 0, 1));
      const amplitude = Math.min(speedRatio, 1);
      this.camera.translateX(Math.sin(this.swayPhase) * 0.006 * amplitude);
      this.camera.position.y += (1 - Math.cos(this.swayPhase * 2)) * 0.006 * amplitude;
    } else if (!this.movementSwayEnabled) {
      this.swayPhase = 0;
    }

    const targetFov = this.baseFov + this.sprintFovOffset * clamp(speedRatio, 0, 1);
    const nextFov = damp(this.camera.fov, targetFov, this.fovSmoothing, step);
    if (Math.abs(nextFov - this.camera.fov) > 1e-4) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Release internal references only; shared world geometry remains externally owned.
   */
  dispose(): void {
    this.initialized = false;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function wrapAngle(value: number): number {
  return Math.atan2(Math.sin(value), Math.cos(value));
}
