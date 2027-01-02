import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { PlayerStateMachine, type PlayerState } from './PlayerStateMachine';
import type { DynamicAABBList } from '../world/DynamicAABBList';

export interface PlayerInputState {
  /** Forward/backward input in [-1, 1] (positive = forward). */
  forward: number;
  /** Strafe input in [-1, 1] (positive = right). */
  strafe: number;
  sprint: boolean;
  crouch: boolean;
  interact: boolean;
}

export const PLAYER_MOVEMENT = {
  walkSpeed: 1.7,
  runSpeed: 3.9,
  crouchSpeed: 1.6,
  acceleration: 18,
  deceleration: 24,
  gravity: -18,
  jumpSpeed: 6.2,
  radius: 0.35,
  standingHeight: 1.8,
  crouchHeight: 1.0,
  standingEyeHeight: 1.55,
  crouchEyeHeight: 0.9,
  maxStepDt: 0.1,
} as const;

const COLLISION_HEIGHT_FRACTIONS = [0.35, 0.6, 0.92] as const;
const COLLISION_SIDE_OFFSETS = [
  0,
  PLAYER_MOVEMENT.radius * 0.75,
  -PLAYER_MOVEMENT.radius * 0.75,
] as const;

export interface PlayerControllerOptions {
  position?: THREE.Vector3;
  yaw?: number;
  staticMeshes?: readonly THREE.Mesh[];
  dynamicColliders?: DynamicAABBList;
  stateMachine?: PlayerStateMachine;
}

interface StaticBVHEntry {
  readonly mesh: THREE.Mesh;
  readonly bvh: MeshBVH;
  readonly inverseMatrixWorld: THREE.Matrix4;
}

interface CollisionHit {
  readonly distance: number;
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
}

const LOCOMOTION_STATES: ReadonlySet<PlayerState> = new Set<PlayerState>([
  'IDLE',
  'WALKING',
  'RUNNING',
  'CROUCHING',
]);

const LOCKED_STATES: ReadonlySet<PlayerState> = new Set<PlayerState>([
  'INTERACTING',
  'CLIMBING',
  'STUNNED',
  'HIDING',
  'DEAD',
]);

/**
 * First-person player controller.
 * - Pure FSM ({@link PlayerStateMachine}) drives locomotion state.
 * - Static world collision uses cached `three-mesh-bvh` trees built once per
 *   geometry; dynamic doors/lockers use the separate lightweight AABB list.
 * - `object` sits at the player's feet and can be parented under the scene.
 */
export class PlayerController {
  readonly object: THREE.Group;
  readonly stateMachine: PlayerStateMachine;
  readonly velocity = new THREE.Vector3();
  yaw: number;

  private readonly staticMeshes: StaticBVHEntry[] = [];
  private readonly dynamicColliders: DynamicAABBList | undefined;
  private grounded = false;

  private readonly moveDirection = new THREE.Vector3();
  private readonly desiredVelocity = new THREE.Vector3();
  private readonly rayOrigin = new THREE.Vector3();
  private readonly rayDirection = new THREE.Vector3();
  private readonly localRay = new THREE.Ray();
  private readonly hitPoint = new THREE.Vector3();
  private readonly hitNormal = new THREE.Vector3();
  private sidestepCooldown = 0;
  private jumpCooldown = 0;

  constructor(options: PlayerControllerOptions = {}) {
    this.object = new THREE.Group();
    this.object.name = 'Player';
    this.object.position.copy(options.position ?? new THREE.Vector3());

    this.yaw = options.yaw ?? 0;
    this.object.rotation.y = this.yaw;

    this.stateMachine = options.stateMachine ?? new PlayerStateMachine();
    this.dynamicColliders = options.dynamicColliders;

    for (const mesh of options.staticMeshes ?? []) {
      this.addStaticMesh(mesh);
    }
  }

  get position(): THREE.Vector3 {
    return this.object.position;
  }

  get state(): PlayerState {
    return this.stateMachine.state;
  }

  get isGrounded(): boolean {
    return this.grounded;
  }

  get eyeHeight(): number {
    return this.stateMachine.state === 'CROUCHING'
      ? PLAYER_MOVEMENT.crouchEyeHeight
      : PLAYER_MOVEMENT.standingEyeHeight;
  }

  /** Attempt a state transition; entering a locked state kills horizontal motion. */
  setState(state: PlayerState): boolean {
    const changed = this.stateMachine.transition(state);
    if (changed && LOCKED_STATES.has(state)) {
      this.velocity.x = 0;
      this.velocity.z = 0;
    }
    return changed;
  }

  /**
   * Cache a static world mesh and build its BVH once (reused if the geometry
   * already carries a boundsTree). Never rebuilds during update.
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

  update(dt: number, input: PlayerInputState, cameraYaw: number = this.yaw): void {
    if (!Number.isFinite(dt) || dt <= 0) {
      return;
    }
    const step = Math.min(dt, PLAYER_MOVEMENT.maxStepDt);
    this.sidestepCooldown = Math.max(0, this.sidestepCooldown - step);
    this.jumpCooldown = Math.max(0, this.jumpCooldown - step);

    this.updateLocomotionState(input);

    const state = this.stateMachine.state;
    const height =
      state === 'CROUCHING' ? PLAYER_MOVEMENT.crouchHeight : PLAYER_MOVEMENT.standingHeight;

    const forwardInput = clampNumber(input.forward, -1, 1);
    const strafeInput = clampNumber(input.strafe, -1, 1);
    const lookYaw = Number.isFinite(cameraYaw) ? cameraYaw : this.yaw;
    const sinYaw = Math.sin(lookYaw);
    const cosYaw = Math.cos(lookYaw);

    this.moveDirection.set(
      -sinYaw * forwardInput + cosYaw * strafeInput,
      0,
      -cosYaw * forwardInput - sinYaw * strafeInput,
    );
    const inputMagnitude = Math.hypot(forwardInput, strafeInput);
    if (inputMagnitude > 1) {
      this.moveDirection.multiplyScalar(1 / inputMagnitude);
    }

    const isMoving = this.moveDirection.lengthSq() > 1e-6 && !LOCKED_STATES.has(state);
    if (!isMoving) {
      this.moveDirection.set(0, 0, 0);
    }

    let targetSpeed = 0;
    if (isMoving) {
      if (state === 'CROUCHING') {
        targetSpeed = PLAYER_MOVEMENT.crouchSpeed;
      } else if (state === 'RUNNING') {
        targetSpeed = PLAYER_MOVEMENT.runSpeed;
      } else {
        targetSpeed = PLAYER_MOVEMENT.walkSpeed;
      }
    }

    this.desiredVelocity.set(
      this.moveDirection.x * targetSpeed,
      0,
      this.moveDirection.z * targetSpeed,
    );

    const blendRate =
      targetSpeed > 0 ? PLAYER_MOVEMENT.acceleration : PLAYER_MOVEMENT.deceleration;
    const velocityBlend = 1 - Math.exp(-blendRate * step);
    this.velocity.x += (this.desiredVelocity.x - this.velocity.x) * velocityBlend;
    this.velocity.z += (this.desiredVelocity.z - this.velocity.z) * velocityBlend;
    if (targetSpeed === 0) {
      if (Math.abs(this.velocity.x) < 1e-4) {
        this.velocity.x = 0;
      }
      if (Math.abs(this.velocity.z) < 1e-4) {
        this.velocity.z = 0;
      }
    }

    this.yaw = lookYaw;
    this.object.rotation.y = lookYaw;

    this.resolveHorizontalMotion(step, height);
    this.resolveVerticalMotion(step);
  }

  /** World-space eye position for AI perception, audio listeners, etc. */
  getEyePosition(out: THREE.Vector3 = new THREE.Vector3()): THREE.Vector3 {
    return out.set(
      this.object.position.x,
      this.object.position.y + this.eyeHeight,
      this.object.position.z,
    );
  }

  teleport(position: THREE.Vector3, yaw: number = this.yaw): void {
    this.object.position.copy(position);
    this.yaw = yaw;
    this.object.rotation.y = yaw;
    this.velocity.set(0, 0, 0);
    this.grounded = false;
  }

  get canJump(): boolean {
    return this.grounded && this.jumpCooldown <= 0 && !LOCKED_STATES.has(this.stateMachine.state);
  }

  jump(): boolean {
    if (!this.canJump) {
      return false;
    }
    this.velocity.y = PLAYER_MOVEMENT.jumpSpeed;
    this.grounded = false;
    this.jumpCooldown = 0.2;
    return true;
  }

  get canPanicSidestep(): boolean {
    return this.sidestepCooldown <= 0 && this.stateMachine.state !== 'DEAD' &&
      this.stateMachine.state !== 'STUNNED' && this.stateMachine.state !== 'HIDING';
  }

  panicSidestep(direction: THREE.Vector3): boolean {
    if (!this.canPanicSidestep || !Number.isFinite(direction.x) || !Number.isFinite(direction.z)) {
      return false;
    }
    const length = Math.hypot(direction.x, direction.z);
    if (length <= 1e-6) return false;
    this.velocity.set(direction.x / length * 7.2, 0, direction.z / length * 7.2);
    const height = this.stateMachine.state === 'CROUCHING'
      ? PLAYER_MOVEMENT.crouchHeight
      : PLAYER_MOVEMENT.standingHeight;
    this.resolveHorizontalMotion(0.19, height);
    this.velocity.x = 0;
    this.velocity.z = 0;
    this.sidestepCooldown = 2;
    return true;
  }

  /** Release internal references only; never disposes shared world assets. */
  dispose(): void {
    this.staticMeshes.length = 0;
    this.velocity.set(0, 0, 0);
    this.grounded = false;
  }

  private updateLocomotionState(input: PlayerInputState): void {
    const current = this.stateMachine.state;

    if (current === 'INTERACTING') {
      if (!input.interact) {
        this.stateMachine.transition('IDLE');
      }
      return;
    }

    if (!LOCOMOTION_STATES.has(current)) {
      return;
    }

    if (input.interact) {
      if (!this.stateMachine.transition('INTERACTING') && this.stateMachine.transition('WALKING')) {
        this.stateMachine.transition('INTERACTING');
      }
      return;
    }

    const moving = Math.hypot(input.forward, input.strafe) > 0.01;
    let target: PlayerState;
    if (moving) {
      target = input.crouch ? 'CROUCHING' : input.sprint ? 'RUNNING' : 'WALKING';
    } else {
      target = input.crouch ? 'CROUCHING' : 'IDLE';
    }
    this.stateMachine.transition(target);
  }

  private resolveHorizontalMotion(step: number, height: number): void {
    const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    const moveLength = horizontalSpeed * step;
    if (horizontalSpeed <= 1e-6 || moveLength <= 1e-6) {
      return;
    }

    const dirX = this.velocity.x / horizontalSpeed;
    const dirZ = this.velocity.z / horizontalSpeed;
    this.moveDirection.set(dirX, 0, dirZ);
    this.rayDirection.set(dirX, 0, dirZ);

    const sideX = -dirZ;
    const sideZ = dirX;

    let allowed = moveLength;
    for (const offset of COLLISION_SIDE_OFFSETS) {
      for (const heightFraction of COLLISION_HEIGHT_FRACTIONS) {
        this.rayOrigin.set(
          this.object.position.x + sideX * offset,
          this.object.position.y + Math.min(height - 0.12, Math.max(0.3, height * heightFraction)),
          this.object.position.z + sideZ * offset,
        );
        const hit = this.raycastWorld(
          this.rayOrigin,
          this.rayDirection,
          moveLength + PLAYER_MOVEMENT.radius,
        );
        if (hit !== null) {
          const limit = Math.max(0, hit.distance - PLAYER_MOVEMENT.radius);
          if (limit < allowed) {
            allowed = limit;
          }
        }
      }
    }

    if (allowed > 0) {
      this.object.position.x += dirX * allowed;
      this.object.position.z += dirZ * allowed;
    }
    if (allowed < moveLength) {
      const scale = allowed / moveLength;
      this.velocity.x *= scale;
      this.velocity.z *= scale;
    }
  }

  private resolveVerticalMotion(step: number): void {
    this.velocity.y += PLAYER_MOVEMENT.gravity * step;
    const nextY = this.object.position.y + this.velocity.y * step;

    this.rayOrigin.set(this.object.position.x, this.object.position.y + 1.0, this.object.position.z);
    this.rayDirection.set(0, -1, 0);
    const groundHit = this.raycastStatic(this.rayOrigin, this.rayDirection, 20);

    if (
      groundHit !== null &&
      this.velocity.y <= 0 &&
      nextY <= groundHit.point.y + 1e-4
    ) {
      this.object.position.y = groundHit.point.y;
      this.velocity.y = 0;
      this.grounded = true;
      return;
    }

    this.object.position.y = nextY;
    this.grounded = false;
  }

  private raycastWorld(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number,
  ): CollisionHit | null {
    const staticHit = this.raycastStatic(origin, direction, maxDistance);
    const dynamicHit =
      this.dynamicColliders === undefined
        ? null
        : this.dynamicColliders.raycast(origin, direction, maxDistance);

    if (dynamicHit !== null && (staticHit === null || dynamicHit.distance < staticHit.distance)) {
      this.hitNormal.copy(direction).multiplyScalar(-1);
      return {
        distance: dynamicHit.distance,
        point: dynamicHit.point,
        normal: this.hitNormal.clone(),
      };
    }
    return staticHit;
  }

  private raycastStatic(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number,
  ): CollisionHit | null {
    let best: CollisionHit | null = null;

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
        const faceNormal = hit.face?.normal;
        if (faceNormal !== undefined) {
          this.hitNormal.copy(faceNormal).transformDirection(entry.mesh.matrixWorld).normalize();
        } else {
          this.hitNormal.set(0, 1, 0);
        }
        best = {
          distance,
          point: this.hitPoint.clone(),
          normal: this.hitNormal.clone(),
        };
      }
    }

    return best;
  }
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
