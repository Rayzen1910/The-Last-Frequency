import * as THREE from 'three';

export type FirstPersonAction = 'toggle' | 'interact' | 'inspect' | 'stun';

const ARM_UP = new THREE.Vector3(0, 1, 0);

export class FirstPersonHands {
  readonly root = new THREE.Group();
  readonly flashlightMount = new THREE.Group();

  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly flashlightLens: THREE.Mesh;
  private action: FirstPersonAction | null = null;
  private actionTime = 0;
  private stepPhase = 0;
  private movementSwayEnabled = true;

  constructor(camera: THREE.Camera) {
    this.root.name = 'first-person-hands';
    camera.add(this.root);

    const sleeve = new THREE.MeshStandardMaterial({ color: 0x39362e, roughness: 0.94 });
    const skin = new THREE.MeshStandardMaterial({ color: 0x9a6b4c, roughness: 0.88 });
    const flashlightBody = new THREE.MeshStandardMaterial({ color: 0x202523, metalness: 0.48, roughness: 0.58 });
    const lensMaterial = new THREE.MeshStandardMaterial({
      color: 0x252a25,
      emissive: 0x9ba47e,
      emissiveIntensity: 0,
      roughness: 0.35,
    });

    this.leftArm.name = 'first-person-left-arm';
    this.rightArm.name = 'first-person-right-arm';
    this.root.add(this.leftArm, this.rightArm);
    this.addForearm(this.leftArm, new THREE.Vector3(-0.36, -0.52, -0.12), new THREE.Vector3(-0.27, -0.31, -0.54), sleeve);
    this.addForearm(this.rightArm, new THREE.Vector3(0.36, -0.51, -0.12), new THREE.Vector3(0.23, -0.29, -0.55), sleeve);
    this.addHand(this.leftArm, new THREE.Vector3(-0.27, -0.3, -0.56), skin);
    this.addHand(this.rightArm, new THREE.Vector3(0.23, -0.28, -0.57), skin);

    this.flashlightMount.name = 'first-person-flashlight-mount';
    this.flashlightMount.position.set(0.23, -0.26, -0.59);
    this.rightArm.add(this.flashlightMount);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.048, 0.3, 10), flashlightBody);
    body.rotation.x = -Math.PI / 2;
    body.position.z = -0.12;
    body.castShadow = false;
    this.flashlightMount.add(body);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.046, 0.075, 10), flashlightBody);
    head.rotation.x = -Math.PI / 2;
    head.position.z = -0.28;
    head.castShadow = false;
    this.flashlightMount.add(head);
    this.flashlightLens = new THREE.Mesh(new THREE.CircleGeometry(0.039, 10), lensMaterial);
    this.flashlightLens.position.z = -0.321;
    this.flashlightMount.add(this.flashlightLens);
    this.root.visible = false;
  }

  setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  setFlashlightEnabled(enabled: boolean): void {
    const material = this.flashlightLens.material;
    if (material instanceof THREE.MeshStandardMaterial) {
      material.emissiveIntensity = enabled ? 0.8 : 0;
    }
  }

  setMovementSwayEnabled(enabled: boolean): void {
    this.movementSwayEnabled = enabled;
    if (!enabled) this.stepPhase = 0;
  }

  playAction(action: FirstPersonAction): void {
    this.action = action;
    this.actionTime = 0;
  }

  update(dt: number, speedRatio: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const moving = Math.max(0, Math.min(1, speedRatio));
    if (this.movementSwayEnabled && moving > 0.02) this.stepPhase += dt * (7 + moving * 4);
    const bob = this.movementSwayEnabled && moving > 0.02 ? Math.sin(this.stepPhase) * 0.012 * moving : 0;
    this.root.position.y = bob;
    this.leftArm.position.y = bob * 0.6;
    this.rightArm.position.y = bob;

    if (this.action === null) return;
    this.actionTime += dt;
    const progress = Math.min(1, this.actionTime / 0.34);
    const envelope = Math.sin(progress * Math.PI);
    const depth = this.action === 'inspect' ? -0.1 : this.action === 'stun' ? 0.09 : -0.06;
    this.rightArm.position.z = depth * envelope;
    this.rightArm.rotation.x = this.action === 'stun' ? 0.16 * envelope : -0.08 * envelope;
    if (progress >= 1) {
      this.rightArm.position.z = 0;
      this.rightArm.rotation.x = 0;
      this.action = null;
    }
  }

  private addForearm(
    arm: THREE.Group,
    start: THREE.Vector3,
    end: THREE.Vector3,
    material: THREE.Material,
  ): void {
    const direction = end.clone().sub(start);
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, direction.length(), 4, 8), material);
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(ARM_UP, direction.normalize());
    mesh.castShadow = false;
    arm.add(mesh);
  }

  private addHand(arm: THREE.Group, position: THREE.Vector3, material: THREE.Material): void {
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.066, 10, 8), material);
    palm.position.copy(position);
    palm.scale.set(0.82, 0.7, 1.15);
    palm.castShadow = false;
    arm.add(palm);
  }
}
