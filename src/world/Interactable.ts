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

  interact(id: string): boolean {
    const target = this.interactables.get(id);
    return target?.canInteract() ? target.interact() : false;
  }

  clear(): void {
    this.interactables.clear();
  }
}
