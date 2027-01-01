import type { SoundEvent, SoundSource, SoundType, Vec3 } from '../core/EventBus';

export interface SoundEventInput {
  readonly type: SoundType;
  readonly position: Vec3;
  readonly radius: number;
  readonly intensity: number;
  readonly source: SoundSource;
  readonly falseEvent?: boolean;
}

export class SoundEventManager {
  private sequence = 0;
  private readonly subscribers = new Set<(event: SoundEvent) => void>();

  constructor(private readonly now: () => number = () => performance.now() / 1000) {}

  subscribe(listener: (event: SoundEvent) => void): () => void {
    this.subscribers.add(listener);
    return () => this.subscribers.delete(listener);
  }

  emit(input: SoundEventInput): SoundEvent {
    if (!Number.isFinite(input.radius) || input.radius < 0 ||
      !Number.isFinite(input.intensity) || input.intensity < 0 ||
      ![input.position.x, input.position.y, input.position.z].every(Number.isFinite)) {
      throw new RangeError('Sound events require finite positions, radius, and intensity.');
    }
    const event: SoundEvent = {
      ...input,
      id: `sound-${++this.sequence}`,
      timestamp: this.now(),
    };
    for (const listener of [...this.subscribers]) listener(event);
    return event;
  }

  clear(): void {
    this.subscribers.clear();
  }
}
