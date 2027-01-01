import type { PlayerState } from '../player/PlayerStateMachine';

/** Shared world-space position used by sound events and similar payloads. */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type SoundType = 'footstep' | 'generator' | 'door' | 'radio' | 'mimic';
export type SoundSource = 'player' | 'environment' | 'listener_mimic';

export interface SoundEvent {
  readonly id?: string;
  readonly type: SoundType;
  readonly position: Vec3;
  readonly radius: number;
  readonly intensity: number;
  readonly source: SoundSource;
  readonly timestamp?: number;
  readonly falseEvent?: boolean;
}

export type MentalZone = 'CALM' | 'SHAKEN' | 'CRITICAL';

export type InteractableType =
  | 'door'
  | 'radio'
  | 'generator'
  | 'document'
  | 'locker'
  | 'keypad'
  | 'pickup'
  | 'cassette_player';

export interface PerformanceMetrics {
  readonly deaths: number;
  readonly failedEncounters: number;
  readonly puzzleTime: number;
  readonly resourceEfficiency: number;
  readonly explorationRatio: number;
}

/** Typed payload map for every cross-system event on the {@link EventBus}. */
export interface GameEventMap {
  SOUND_EMITTED: SoundEvent;
  PLAYER_STATE_CHANGED: { readonly from: PlayerState; readonly to: PlayerState };
  MENTAL_ZONE_CHANGED: {
    readonly from: MentalZone;
    readonly to: MentalZone;
    readonly stability: number;
  };
  INTERACTABLE_USED: {
    readonly interactableId: string;
    readonly type: InteractableType;
  };
  PUZZLE_SOLVED: { readonly puzzleId: string };
  DIFFICULTY_UPDATED: {
    readonly score: number;
    readonly mode: 'adaptive' | 'manual';
    readonly metrics: PerformanceMetrics;
  };
}

export type GameEventName = keyof GameEventMap;
export type EventHandler<K extends GameEventName> = (payload: GameEventMap[K]) => void;
export type Unsubscribe = () => void;

type ErasedHandler = (payload: never) => void;

/**
 * Typed publish/subscribe hub for decoupled cross-system communication.
 * Pure TypeScript: no rendering or engine imports.
 *
 * Emission iterates a snapshot so handlers may subscribe/unsubscribe during an
 * emit without skipping or duplicating work. A handler removed mid-emit is not
 * invoked; a handler added mid-emit is only invoked on a later emit.
 */
export class EventBus {
  private readonly listeners = new Map<GameEventName, Set<ErasedHandler>>();

  /** Subscribe to an event. Returns an idempotent unsubscribe function. */
  on<K extends GameEventName>(event: K, handler: EventHandler<K>): Unsubscribe {
    let handlers = this.listeners.get(event);
    if (handlers === undefined) {
      handlers = new Set<ErasedHandler>();
      this.listeners.set(event, handlers);
    }
    const erased = handler as ErasedHandler;
    handlers.add(erased);

    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      this.removeHandler(event, erased);
    };
  }

  /** Remove a previously registered handler. */
  off<K extends GameEventName>(event: K, handler: EventHandler<K>): void {
    this.removeHandler(event, handler as ErasedHandler);
  }

  /** Deliver a typed payload to every current listener of `event`. */
  emit<K extends GameEventName>(event: K, payload: GameEventMap[K]): void {
    const handlers = this.listeners.get(event);
    if (handlers === undefined || handlers.size === 0) {
      return;
    }

    const snapshot = [...handlers];
    for (const handler of snapshot) {
      // The set may have been cleared or the handler removed during emit.
      if (this.listeners.get(event) !== handlers || !handlers.has(handler)) {
        continue;
      }
      (handler as unknown as EventHandler<K>)(payload);
    }
  }

  /** Clear one event's listeners, or every listener when called without args. */
  clear(event?: GameEventName): void {
    if (event === undefined) {
      this.listeners.clear();
      return;
    }
    this.listeners.delete(event);
  }

  /** Number of handlers currently registered for an event (or all events). */
  listenerCount(event?: GameEventName): number {
    if (event !== undefined) {
      return this.listeners.get(event)?.size ?? 0;
    }
    let total = 0;
    for (const handlers of this.listeners.values()) {
      total += handlers.size;
    }
    return total;
  }

  private removeHandler(event: GameEventName, handler: ErasedHandler): void {
    const handlers = this.listeners.get(event);
    if (handlers === undefined) {
      return;
    }
    handlers.delete(handler);
    if (handlers.size === 0) {
      this.listeners.delete(event);
    }
  }
}
