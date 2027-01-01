import * as THREE from 'three';

export interface DynamicAABBHit {
  readonly id: string;
  readonly distance: number;
  readonly point: THREE.Vector3;
}

/** Lightweight dynamic blockers kept separate from the static world BVH. */
export class DynamicAABBList {
  private readonly boxes = new Map<string, THREE.Box3>();
  private readonly ray = new THREE.Ray();
  private readonly scratch = new THREE.Vector3();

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

  raycast(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number,
  ): DynamicAABBHit | null {
    if (maxDistance <= 0 || direction.lengthSq() === 0) return null;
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
      if (hit === null) continue;
      const distance = this.ray.origin.distanceTo(hit);
      if (distance <= 0 || distance > bestDistance) continue;
      bestId = id;
      bestDistance = distance;
      bestPoint.copy(hit);
    }
    return bestId === null ? null : { id: bestId, distance: bestDistance, point: bestPoint };
  }
}
