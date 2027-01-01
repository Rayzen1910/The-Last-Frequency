import * as THREE from 'three';

export interface ListenerModel {
  readonly root: THREE.Group;
  setDanger(intensity: number): void;
}

export function createListenerModel(): ListenerModel {
  const listener = new THREE.Group();
  listener.name = 'The Listener';
  const skin = new THREE.MeshStandardMaterial({
    color: 0x29312d,
    emissive: 0x0b0e0c,
    roughness: 0.96,
  });
  const eyes = new THREE.MeshStandardMaterial({
    color: 0x8b1e1e,
    emissive: 0x8b1e1e,
    emissiveIntensity: 1.4,
    roughness: 0.5,
  });

  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, position: THREE.Vector3, scale?: THREE.Vector3) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    if (scale) mesh.scale.copy(scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    listener.add(mesh);
    return mesh;
  };
  const segment = (start: THREE.Vector3, end: THREE.Vector3, radius: number) => {
    const direction = end.clone().sub(start);
    const mesh = add(new THREE.CylinderGeometry(radius * 0.72, radius, direction.length(), 6), skin, start.clone().add(end).multiplyScalar(0.5));
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  };

  add(new THREE.CylinderGeometry(0.17, 0.35, 1.28, 6, 2), skin, new THREE.Vector3(0, 1.2, 0), new THREE.Vector3(1, 1, 0.72));
  add(new THREE.CylinderGeometry(0.27, 0.18, 0.36, 6), skin, new THREE.Vector3(0, 0.67, 0));
  add(new THREE.ConeGeometry(0.23, 0.52, 6), skin, new THREE.Vector3(0, 2.12, -0.02));
  add(new THREE.DodecahedronGeometry(0.21, 0), skin, new THREE.Vector3(0, 2.42, -0.03), new THREE.Vector3(0.88, 1.15, 0.82));
  for (const side of [-1, 1]) {
    add(new THREE.SphereGeometry(0.035, 6, 4), eyes, new THREE.Vector3(side * 0.075, 2.46, -0.205));
    segment(new THREE.Vector3(side * 0.28, 1.86, 0), new THREE.Vector3(side * 0.43, 1.02, -0.02), 0.13);
    segment(new THREE.Vector3(side * 0.43, 1.02, -0.02), new THREE.Vector3(side * 0.52, 0.24, -0.12), 0.09);
    add(new THREE.SphereGeometry(0.12, 6, 4), skin, new THREE.Vector3(side * 0.52, 0.2, -0.12), new THREE.Vector3(0.72, 0.55, 1.5));
    segment(new THREE.Vector3(side * 0.2, 0.62, 0), new THREE.Vector3(side * 0.24, 0.08, 0.08), 0.15);
    add(new THREE.ConeGeometry(0.13, 0.45, 5), skin, new THREE.Vector3(side * 0.2, 1.62, 0.28));
  }
  for (const z of [-0.08, 0.18, 0.38]) {
    add(new THREE.ConeGeometry(0.14, 0.48, 5), skin, new THREE.Vector3(0, 1.35, z));
  }
  return {
    root: listener,
    setDanger(intensity) {
      eyes.emissiveIntensity = 0.35 + Math.max(0, Math.min(1, intensity)) * 1.4;
    },
  };
}
