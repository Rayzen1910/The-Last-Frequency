import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CameraController,
  CAMERA_PITCH_MAX,
  CAMERA_PITCH_MIN,
} from '../../player/CameraController';
import { PlayerController } from '../../player/PlayerController';
import { DynamicAABBList } from '../../world/DynamicAABBList';

describe('first-person camera', () => {
  it('uses the player eye position, configurable FOV, and immediate mouse-look orientation', () => {
    const target = new THREE.Group();
    target.position.set(1, 2, -3);
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);
    const view = new CameraController({
      camera,
      target,
      yaw: 0,
      baseFov: 75,
      positionSmoothing: 1000,
    });

    view.update(1 / 60, 0, 1.55);
    expect(camera.position.toArray()).toEqual([1, 3.55, -3]);
    expect(camera.fov).toBe(75);

    view.rotateLook(Math.PI / 2, 0.2);
    view.update(1 / 60);
    const cameraDirection = camera.getWorldDirection(new THREE.Vector3());
    expect(cameraDirection.distanceTo(view.getLookDirection())).toBeLessThan(1e-6);
    expect(cameraDirection.x).toBeLessThan(-0.9);

    view.setFov(83);
    expect(camera.fov).toBe(83);
  });

  it('clamps vertical look and follows the crouched eye height', () => {
    const target = new THREE.Group();
    const camera = new THREE.PerspectiveCamera();
    const view = new CameraController({ camera, target, positionSmoothing: 1000 });
    view.rotateLook(0, 10);
    expect(view.pitch).toBe(CAMERA_PITCH_MAX);
    view.rotateLook(0, -20);
    expect(view.pitch).toBe(CAMERA_PITCH_MIN);

    view.update(1 / 60, 0, 0.9);
    expect(camera.position.y).toBeCloseTo(0.9);
  });
});

describe('first-person movement collision', () => {
  it('keeps hidden/dead states immobile and allows explicit respawn recovery', () => {
    const player = new PlayerController();
    player.setState('HIDING');
    player.update(1 / 60, { forward: 1, strafe: 0, sprint: false, crouch: false, interact: false }, 0);
    expect(player.position.z).toBe(0);
    expect(player.state).toBe('HIDING');

    player.setState('IDLE');
    player.setState('DEAD');
    expect(player.setState('IDLE')).toBe(false);
    player.teleport(new THREE.Vector3(2, 0, 3));
    player.stateMachine.reset('STUNNED');
    expect(player.setState('IDLE')).toBe(true);
    player.update(1 / 60, { forward: 1, strafe: 0, sprint: false, crouch: false, interact: false }, 0);
    expect(player.position.z).toBeLessThan(3);
    player.dispose();
  });

  it('uses dynamic blockers for camera-centered rays', () => {
    const blockers = new DynamicAABBList();
    blockers.add('door', new THREE.Box3(
      new THREE.Vector3(-0.5, 0, -2),
      new THREE.Vector3(0.5, 2, -1.5),
    ));

    const hit = blockers.raycast(new THREE.Vector3(0, 1.5, 0), new THREE.Vector3(0, 0, -1), 3);
    expect(hit?.id).toBe('door');
    expect(hit?.distance).toBeCloseTo(1.5);
  });

  it('keeps normalized diagonal sprint speed and aligns body yaw with camera yaw', () => {
    const straight = new PlayerController();
    const diagonal = new PlayerController();
    for (let frame = 0; frame < 60; frame += 1) {
      straight.update(1 / 60, { forward: 1, strafe: 0, sprint: true, crouch: false, interact: false }, 0.4);
      diagonal.update(1 / 60, { forward: 1, strafe: 1, sprint: true, crouch: false, interact: false }, 0.4);
    }

    expect(Math.hypot(diagonal.velocity.x, diagonal.velocity.z))
      .toBeCloseTo(Math.hypot(straight.velocity.x, straight.velocity.z), 5);
    expect(diagonal.yaw).toBeCloseTo(0.4);
    expect(diagonal.object.rotation.y).toBeCloseTo(0.4);
  });

  it('does not let crouching move through a full-height wall', () => {
    const floorMaterial = new THREE.MeshBasicMaterial();
    const wallMaterial = new THREE.MeshBasicMaterial();
    const floor = new THREE.Mesh(new THREE.BoxGeometry(10, 0.1, 10), floorMaterial);
    floor.position.y = -0.05;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 2, 0.1), wallMaterial);
    wall.position.set(0, 1, -1);
    const player = new PlayerController({ staticMeshes: [floor, wall] });

    for (let frame = 0; frame < 120; frame += 1) {
      player.update(1 / 60, { forward: 1, strafe: 0, sprint: false, crouch: true, interact: false }, 0);
    }

    expect(player.position.z).toBeGreaterThan(-0.75);
    expect(player.state).toBe('CROUCHING');
    player.dispose();
    floor.geometry.dispose();
    wall.geometry.dispose();
    floorMaterial.dispose();
    wallMaterial.dispose();
  });

  it('keeps grounded motion aligned to a walkable slope', () => {
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const ramp = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), material);
    ramp.rotation.x = -Math.PI / 2 + 0.2;
    const player = new PlayerController({
      position: new THREE.Vector3(0, 0, 1),
      staticMeshes: [ramp],
    });

    for (let frame = 0; frame < 120; frame += 1) {
      player.update(1 / 60, { forward: 1, strafe: 0, sprint: false, crouch: false, interact: false }, 0);
    }

    expect(player.position.z).toBeLessThan(0);
    expect(player.position.y).toBeGreaterThan(0.1);
    expect(player.isGrounded).toBe(true);
    player.dispose();
    ramp.geometry.dispose();
    material.dispose();
  });

  it('jumps upward when grounded, blocks mid-air double jump, and lands back on the floor', () => {
    const floorMaterial = new THREE.MeshBasicMaterial();
    const floor = new THREE.Mesh(new THREE.BoxGeometry(10, 0.1, 10), floorMaterial);
    floor.position.y = -0.05;
    const player = new PlayerController({ staticMeshes: [floor] });
    const idleInput = { forward: 0, strafe: 0, sprint: false, crouch: false, interact: false };

    // Settle on floor first
    for (let i = 0; i < 10; i += 1) {
      player.update(1 / 60, idleInput, 0);
    }
    expect(player.isGrounded).toBe(true);
    expect(player.jump()).toBe(true);
    expect(player.isGrounded).toBe(false);
    expect(player.jump()).toBe(false); // no double jump

    let maxHeight = player.position.y;
    for (let i = 0; i < 60; i += 1) {
      player.update(1 / 60, idleInput, 0);
      if (player.position.y > maxHeight) maxHeight = player.position.y;
    }

    expect(maxHeight).toBeGreaterThan(0.8);
    expect(player.isGrounded).toBe(true);
    expect(player.position.y).toBeCloseTo(0, 3);
    player.dispose();
    floor.geometry.dispose();
    floorMaterial.dispose();
  });
});
