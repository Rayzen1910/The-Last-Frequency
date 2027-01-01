import type { Vec3 } from '../core/EventBus';

export interface Interactable {
  readonly id: string;
  readonly position: Vec3;
  readonly radius: number;
  canInteract(): boolean;
  interact(): boolean;
  getPrompt(): string;
}

export class InteractionSystem {
  private readonly interactables = new Map<string, Interactable>();

  register(interactable: Interactable): () => void {
    if (this.interactables.has(interactable.id)) {
      throw new Error(`Interactable id is already registered: ${interactable.id}`);
    }
    this.interactables.set(interactable.id, interactable);
    return () => this.interactables.delete(interactable.id);
  }

  nearest(position: Vec3): Interactable | null {
    let nearest: Interactable | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const interactable of this.interactables.values()) {
      if (!interactable.canInteract()) continue;
      const gap = Math.hypot(
        position.x - interactable.position.x,
        position.y - interactable.position.y,
        position.z - interactable.position.z,
      );
      if (gap <= interactable.radius && gap < nearestDistance) {
        nearest = interactable;
        nearestDistance = gap;
      }
    }
    return nearest;
  }

  nearestInView(
    origin: Vec3,
    direction: Vec3,
    maxDistance: number,
    aimRadius: number,
    isOccluded: (interactable: Interactable, distance: number) => boolean = () => false,
  ): Interactable | null {
    const directionLength = Math.hypot(direction.x, direction.y, direction.z);
    if (directionLength <= 1e-8 || maxDistance <= 0 || aimRadius < 0) return null;
    const forward = {
      x: direction.x / directionLength,
      y: direction.y / directionLength,
      z: direction.z / directionLength,
    };
    let nearest: Interactable | null = null;
    let nearestDepth = maxDistance;
    for (const interactable of this.interactables.values()) {
      if (!interactable.canInteract()) continue;
      const dx = interactable.position.x - origin.x;
      const dy = interactable.position.y - origin.y;
      const dz = interactable.position.z - origin.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance > interactable.radius) continue;
      const depth = dx * forward.x + dy * forward.y + dz * forward.z;
      if (depth <= 0 || depth > nearestDepth) continue;
      const lateralSquared = Math.max(0, distance * distance - depth * depth);
      if (lateralSquared > aimRadius * aimRadius || isOccluded(interactable, depth)) continue;
      nearest = interactable;
      nearestDepth = depth;
    }
    return nearest;
  }

  interact(id: string): boolean {
    const target = this.interactables.get(id);
    return target?.canInteract() ? target.interact() : false;
  }

  clear(): void {
    this.interactables.clear();
  }
}
